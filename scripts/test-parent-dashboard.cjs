const assert = require('node:assert/strict');
const path = require('node:path');
const { mock } = require('node:test');

require('../backend/node_modules/ts-node').register({
    project: path.join(__dirname, '../backend/tsconfig.json'),
    transpileOnly: true,
});

const roster = [
    { adm_no: 'PARENT-Z', name: 'Zaid', standard: '7th', attendance_standard: '7th' },
    { adm_no: 'PARENT-A', name: 'Alpha', standard: '7th', attendance_standard: '7th' },
    { adm_no: 'PARENT-B', name: 'Beta', standard: '7th', attendance_standard: '7th' },
];
let mentorId = 'mentor-snapshot';
const academicYearId = 'parent-test-year';
const queries = [];
let examRows = [];

function mockModule(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

mockModule('../backend/src/config/db', {
    db: {
        async query(sql, params = []) {
            queries.push({ sql, params });
            if (sql.includes('FROM attendance_schedules a')) {
                assert.match(sql, /AND a\.academic_year_id = \$\d+/);
                assert.equal(params.at(-1), academicYearId);
                const sessions = [
                    { id: 'recitation', name: 'Hifz Class 1', class_type: 'Hifz', standards: [] },
                    { id: 'revision', name: 'Hifz Class 2', class_type: 'Hifz', standards: ['Hifz'] },
                    { id: 'school', name: 'School', class_type: 'school', standards: ['7th'] },
                ];
                return { rows: sessions.filter(session => !Array.isArray(params[2]) || params[2].includes(session.class_type.toLowerCase()))
                    .map(session => ({ ...session, day_of_week: 0, group_ids: [] })) };
            }
            if (sql.includes('FROM attendance_group_students')) {
                assert.equal(params[1], academicYearId);
                return { rows: [] };
            }
            if (sql.includes('FROM student_attendance_marks')) {
                const [startDate, endDate, studentIds] = params;
                const dates = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29'];
                return { rows: studentIds.flatMap(studentId => dates
                    .filter(date => date >= startDate && date <= endDate && (studentId === 'PARENT-B' || date === dates[0]))
                    .map(date => ({ student_id: studentId, schedule_id: 'recitation', date, status: 'Present' }))) };
            }
            if (sql.includes('FROM exam_results er')) return { rows: examRows };
            if (sql.includes('FROM hifz_logs')) return { rows: [] };
            if (sql.includes('FROM students s')) {
                if (params.length === 1 && params[0] === 'PARENT-Z') return { rows: [{ ...roster[0], hifz_standard: 'Hifz' }] };
                if (sql.includes('s.dob')) {
                    assert(sql.includes('COALESCE(sys.hifz_mentor_id, s.hifz_mentor_id)'));
                    assert.deepEqual(params, ['PARENT-Z', academicYearId]);
                    return { rows: [{ ...roster[0], hifz_standard: 'Hifz', hifz_mentor_id: mentorId, hifz_mentor: 'Snapshot Mentor' }] };
                }
                if (mentorId) assert.deepEqual(params, [academicYearId, mentorId]);
                return { rows: roster };
            }
            if (sql.includes('FROM monthly_reports') && sql.includes('WHERE student_id')) {
                return { rows: ['2026-10-01', '2026-11-01', '2026-12-01'].map(report_month => ({ report_month })) };
            }
            return { rows: [] };
        },
    },
});
mockModule('../backend/src/utils/academic-year', {
    getAcademicYearContext: async () => ({ academicYearId }),
});
process.env.JWT_SECRET = 'parent-dashboard-regression-only';
const { getParentDashboard } = require('../backend/src/controllers/parent.controller');
const { calculateBulkMonthlyReport } = require('../backend/src/controllers/hifz.controller');
const { invalidateCacheByPrefix } = require('../backend/src/utils/server-cache');

async function call(handler, query, user, expectedStatus = 200) {
    let response;
    let status = 200;
    const res = {
        status(code) { status = code; return res; },
        json(value) { response = value; return res; },
    };
    await handler({ query, user }, res);
    assert.equal(status, expectedStatus, JSON.stringify(response));
    assert.equal(response.success, expectedStatus === 200);
    return response;
}

async function dashboard(month = '2026-11') {
    return call(getParentDashboard, { month }, { studentId: 'PARENT-Z' });
}

async function main() {
    mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-15T23:59:59+05:30') });
    try {
        const hidden = await dashboard();
        const scheduleReads = queries.filter(({ sql }) => sql.includes('FROM attendance_schedules a'));
        assert.deepEqual(scheduleReads.map(({ params }) => params[1]).sort(), ['2026-11-15', '2026-11-30']);
        assert.deepEqual(hidden.attendance.sessions.map(({ session }) => session).sort(), ['Hifz Class 1', 'School']);
        assert.deepEqual(hidden.hifz_attendance.sessions.map(({ session }) => session).sort(), ['Hifz Class 1', 'Hifz Class 2']);
        assert.equal(hidden.hifz_attendance.totalClasses, 6, 'Displayed attendance only counts elapsed classes');
        assert.equal(hidden.hifz_report.summary.points.totalClassDays, 3.75, 'Hifz points use the full-month target');
        assert.equal(hidden.hifz_report.grade_visible, false);
        assert.equal(hidden.hifz_report.grade_available_on, '2026-11-16');
        assert.equal(hidden.hifz_report.summary.grade, null);
        assert.equal(hidden.hifz_report.summary.points.grade, null);
        assert(hidden.reports.every(report => report.grade === null), 'Historical rows cannot leak the selected grade');

        const mentor = await call(calculateBulkMonthlyReport, { month: '2026-11', mentor_id: mentorId });
        const ranked = [...mentor.reports].sort((a, b) => b.totalPoints - a.totalPoints || a.name.localeCompare(b.name));
        const own = ranked.find(report => report.adm_no === 'PARENT-Z');
        assert.equal(hidden.class_rank, null, 'Class rank stays hidden outside checkpoint dates');
        assert.equal(hidden.hifz_report.summary.points.totalPoints, own.totalPoints);
        assert(own.grade, 'The parent release gate leaves the cached mentor grade available');
        assert.equal(hidden.students, undefined, 'Peer records stay out of the parent response');

        mock.timers.setTime(Date.parse('2026-11-16T00:00:00+05:30'));
        const revealed = await dashboard();
        assert.equal(revealed.hifz_report.grade_visible, true);
        assert.equal(revealed.hifz_report.summary.grade, own.grade, 'Grade appears at midnight in India on the 16th');
        assert.equal(revealed.hifz_report.summary.points.grade, own.grade);
        assert.equal(revealed.reports.find(report => report.report_month === '2026-11-01').grade, own.grade);
        assert.equal(revealed.reports.find(report => report.report_month === '2026-10-01').grade, null);

        assert.equal((await dashboard('2026-10')).hifz_report.grade_visible, true, 'Past months remain released');
        assert.equal((await dashboard('2026-06')).period.month, '2026-06', 'June 2026 is the first available month');
        for (const unavailable of ['2026-05', '2026-12', '2026-13']) {
            await call(getParentDashboard, { month: unavailable }, { studentId: 'PARENT-Z' }, 400);
        }
        mock.timers.setTime(Date.parse('2026-11-30T18:30:00Z'));
        const december = await call(getParentDashboard, {}, { studentId: 'PARENT-Z' });
        assert.equal(december.period.month, '2026-12', 'The current month rolls over at midnight in India');
        assert.equal(december.hifz_report.summary.grade, null);

        for (const [month, days] of [
            ['2026-11', [10, 20, 29, 30]],
            ['2026-12', [10, 20, 30, 31]],
            ['2027-02', [10, 20, 27, 28]],
            ['2028-02', [10, 20, 28, 29]],
        ]) {
            for (const day of [...days, days[2] - 1]) {
                const date = `${month}-${day}`;
                mock.timers.setTime(Date.parse(`${date}T12:00:00+05:30`));
                const assessment = await call(getParentDashboard, { month, view: 'assessment' }, { studentId: 'PARENT-Z' });
                if (days.includes(day)) {
                    assert.deepEqual(assessment.class_rank, { rank: 3, total_students: 3, points: assessment.points.totalPoints }, date);
                } else {
                    assert.equal(assessment.class_rank, null, date);
                }
                assert.equal(assessment.attendance, undefined, 'Assessment leaves attendance for the overview request');
            }
        }
        const overview = await call(getParentDashboard, { month: '2028-02', view: 'overview' }, { studentId: 'PARENT-Z' });
        assert.equal(overview.hifz_report.summary.points, null);
        assert(overview.attendance, 'Overview can return attendance independently of assessment');
        for (const [view, field, allowedReads] of [
            ['home', 'leave_days', /applicable_leaves|exam_results/],
            ['attendance', 'attendance', /attendance|institutional_leaves/],
            ['hifz', 'hifz_report', /hifz_logs|monthly_reports/],
            ['exams', 'exams', /exam_results/],
            ['profile', 'student', /FROM students s/],
        ]) {
            const from = queries.length;
            const section = await call(getParentDashboard, { month: '2028-02', view }, { studentId: 'PARENT-Z' });
            assert.equal(section.student_id, 'PARENT-Z');
            assert(field in section, view);
            assert(queries.slice(from).every(({ sql }) => allowedReads.test(sql) || sql.includes('FROM students s')), view);
            assert(!queries.slice(from).some(({ sql }) => sql.includes("mode = 'New Verses'")), 'Section requests skip lifetime logs');
            assert.equal(section.hifz_report?.summary.points ?? null, null);
        }
        mock.timers.setTime(Date.parse('2026-11-16T00:00:00+05:30'));

        mentorId = null;
        invalidateCacheByPrefix('hifz:monthly-calculate');
        assert.equal((await dashboard()).class_rank, null, 'Unassigned students have no invented class rank');
        assert(queries.length > 0);
        const configured = [
            { id: 'valuation', name: 'Hifz Valuation', standard: '7th', max_marks: 80, min_marks: 32, question_count: 10, result_group: 'Combined', result_group_min_marks: 35, result_component_min_marks: 24 },
            { id: 'portion', name: 'Hifz Portion', standard: '7th', max_marks: 20, min_marks: 7, question_count: 1, result_group: 'Combined', result_group_min_marks: 35 },
            { id: 'recitation', name: 'Hfz Murajaa', standard: '7th', max_marks: 100, min_marks: 35, question_count: 1, result_group: 'Recitation', result_group_min_marks: 35 },
        ];
        for (const [marks, grade] of [[[80,20,90],'A++'], [[70,20,90],'A+'], [[24,11,35],'D+'], [[26,9,35],'D+'], [[23,12,35],'F'], [[30,5,35],'D+'], [[32,3,35],'D+'], [[29,6,35],'D+'], [[80,20,30],'F'], [[70,20],'Pending']]) {
            examRows = marks.map((mark, index) => ({ exam_id: 'test-exam', exam_title: 'Hifz Exam', subject_id: configured[index].id, subject: configured[index].name,
                max_marks: configured[index].max_marks, min_marks: configured[index].min_marks, marks_obtained: mark,
                student_id: 'PARENT-Z', subject_standard: '7th', configured_subjects: configured }));
            assert.equal((await dashboard()).exams[0].grade, grade, 'Parent exam grade uses the same bands and group requirements');
        }
        examRows = [{ exam_id: 'ordinary', subject_id: 'ordinary', marks_obtained: 96, max_marks: 100 }];
        assert.equal((await dashboard()).exams[0].grade, 'A++', 'Other exams retain their existing grading');
        examRows = [];
        console.log('Parent dashboard passed: mentor points, tie ordering, India midnight release, nested grade masking, past/future months, and unassigned students.');
    } finally {
        mock.timers.reset();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
