import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';

const YEAR_ID = '11111111-1111-4111-8111-111111111111';
const STAFF_CONTROLLER_ID = '22222222-2222-4222-8222-222222222222';
const STAFF_ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const MENTOR_ID = '44444444-4444-4444-8444-444444444444';
const SCHOOL_EXAM_ID = '55555555-5555-4555-8555-555555555555';
const HIFZ_EXAM_ID = '66666666-6666-4666-8666-666666666666';
const SCHOOL_GROUP_ID = '77777777-7777-4777-8777-777777777777';
const HIFZ_GROUP_ID = '88888888-8888-4888-8888-888888888888';
const SCHOOL_SCHED_ID = '99999999-9999-4999-8999-999999999999';
const SHARED_SCHOOL_SCHED_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SCHOOL_10TH_GROUP_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const HIFZ_SCHED_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

async function main() {
    process.env.JWT_SECRET = 'controller-rbac-test-secret';
    process.env.POSTGRES_URL = 'postgresql://test:test@127.0.0.1:1/test';

    const { db, closeDatabasePool } = await import('../config/db');
    const savedQuery = db.query;
    const savedGetClient = db.getClient;

    let lastGroupLookupSql = '';
    let lastConfiguredArgs: { groupIds: string[]; stds: string[] } | null = null;
    const handleSql = async (sql: string, params: any[] = []) => {
        const lower = sql.toLowerCase();

        // Academic year resolution
        if (lower.includes('from academic_years')) {
            return { rows: [{ id: YEAR_ID, name: '2026-2027', start_date: '2026-06-01', end_date: '2027-04-30', is_current: true }] };
        }

        // Staff lookups (verifyToken / verifyRole / getStaffId / mentors)
        if (lower.includes('insert into staff')) {
            return { rows: [{ id: STAFF_CONTROLLER_ID, name: 'Unais Adany Pathapiriyam', role: 'controller', staff_id: 'SC0012026', is_active: true }] };
        }
        if (lower.includes('from staff') && lower.includes('select id, name, role')) {
            return { rows: [{ id: MENTOR_ID, name: 'Mentor One', role: 'mentor' }] };
        }
        if (lower.includes('from staff') && lower.includes('select id')) {
            const uid = String(params[0] || '');
            return { rows: [{ id: uid === STAFF_ADMIN_ID ? STAFF_ADMIN_ID : STAFF_CONTROLLER_ID }] };
        }
        if (lower.includes('from staff')) {
            const uid = String(params[0] || '');
            const isAdmin = uid === STAFF_ADMIN_ID;
            return {
                rows: [{
                    id: uid,
                    name: isAdmin ? 'Admin User' : 'Controller User',
                    email: isAdmin ? 'admin@test.local' : 'controller@test.local',
                    role: isAdmin ? 'admin' : 'controller',
                    is_active: true,
                }],
            };
        }

        // Students queries
        if (lower.includes('from students') && lower.includes('adm_no = $1')) {
            // Confirm controller query does NOT select sensitive columns
            return {
                rows: [{
                    adm_no: 'R399',
                    name: 'Muhammed Sabeeh',
                    standard: '8th',
                    batch_year: '2026',
                    photo_url: '/photo.jpg',
                    status: 'active',
                    gender: 'Male',
                    school_mentor_id: MENTOR_ID,
                    admission_date: '2026-06-03',
                    date_of_join: '2026-06-03',
                    // Extra fields if SELECT * / admin runs:
                    ...(lower.includes('select *') || lower.includes('phone')
                        ? { phone: '9876543210', email: 'parent@test.local', dob: '2015-03-06', father_name: 'Moeenudheen', address: 'House 1', aadhar: '1234' }
                        : {}),
                }],
            };
        }
        if (lower.includes('from students')) {
            if (lower.includes('count(*)::integer as total')) {
                return { rows: [{ total: 1 }] };
            }
            return {
                rows: [{
                    adm_no: 'R399',
                    name: 'Muhammed Sabeeh',
                    standard: '8th',
                    batch_year: '2026',
                    photo_url: '/photo.jpg',
                    status: 'active',
                    gender: 'Male',
                    school_mentor_id: MENTOR_ID,
                    admission_date: '2026-06-03',
                    date_of_join: '2026-06-03',
                    ...(lower.includes('phone') ? { phone: '9876543210', father_name: 'Moeenudheen', dob: '2015-03-06' } : {}),
                }],
            };
        }
        if (lower.includes('from student_year_snapshots')) {
            return { rows: [] };
        }
        if (lower.includes('from student_leaves')) {
            return { rows: [] };
        }
        if (lower.includes('to_regclass')) {
            return { rows: [{ table_name: null }] };
        }

        // Exams queries
        if (lower.includes('from exams where id = $1')) {
            const eid = String(params[0] || '');
            if (eid === HIFZ_EXAM_ID) {
                return { rows: [{ id: HIFZ_EXAM_ID, title: 'Hifz Exam', department: 'Hifz', start_date: '2026-08-01', is_active: true }] };
            }
            if (eid === SCHOOL_EXAM_ID) {
                return { rows: [{ id: SCHOOL_EXAM_ID, title: 'First Term School', department: 'School', start_date: '2026-08-13', is_active: true }] };
            }
            return { rows: [] };
        }
        if (lower.includes('from exams')) {
            if (lower.includes("lower(department::text) = $1")) {
                return { rows: [{ id: SCHOOL_EXAM_ID, title: 'First Term School', department: 'School', start_date: '2026-08-13', is_active: true }] };
            }
            return {
                rows: [
                    { id: SCHOOL_EXAM_ID, title: 'First Term School', department: 'School', start_date: '2026-08-13', is_active: true },
                    { id: HIFZ_EXAM_ID, title: 'Hifz Exam', department: 'Hifz', start_date: '2026-08-01', is_active: true },
                ],
            };
        }
        if (lower.includes('from exam_subjects')) {
            return { rows: [{ id: 'sub-1', exam_id: SCHOOL_EXAM_ID, name: 'English', max_marks: 100, min_marks: 40, standard: '8th' }] };
        }

        // Attendance Groups (Rosters)
        if (lower.includes('with configured as')) {
            lastConfiguredArgs = {
                groupIds: Array.isArray(params[0]) ? params[0].map(String) : [],
                stds: Array.isArray(params[2]) ? params[2].map(String) : [],
            };
            const allRows = [
                { adm_no: 'R399', name: 'Muhammed Sabeeh', standard: '8th', photo_url: '/photo.jpg' },
                { adm_no: 'R263', name: 'Aadil Abdul Azeez', standard: '10th', photo_url: null },
            ];
            return {
                rows: [{
                    configured: true,
                    students: allRows.filter(r => lastConfiguredArgs!.stds.includes(r.standard)),
                }],
            };
        }
        if (lower.includes('from attendance_groups') && lower.includes('where g.academic_year_id = $1')) {
            return {
                rows: [
                    { id: SCHOOL_GROUP_ID, academic_year_id: YEAR_ID, department: 'school', standard: '8th', division: 'A', mentor_id: MENTOR_ID, mentor_name: 'Mentor One', student_count: 1, student_ids: ['R399'] },
                    { id: HIFZ_GROUP_ID, academic_year_id: YEAR_ID, department: 'hifz', standard: '5th', division: '__none', mentor_id: MENTOR_ID, mentor_name: 'Mentor One', student_count: 1, student_ids: ['R399'] },
                ],
            };
        }
        if (lower.includes('from attendance_groups')) {
            const gid = String(params[0] || '');
            if (gid === HIFZ_GROUP_ID) {
                return { rows: [{ id: HIFZ_GROUP_ID, academic_year_id: YEAR_ID, department: 'hifz', standard: '5th', division: '__none', mentor_id: MENTOR_ID, mentor_name: 'Mentor One' }] };
            }
            return { rows: [{ id: SCHOOL_GROUP_ID, academic_year_id: YEAR_ID, department: 'school', standard: '8th', division: 'A', mentor_id: MENTOR_ID, mentor_name: 'Mentor One' }] };
        }

        // Attendance Schedules
        if (lower.includes('from attendance_schedules') && lower.includes('asg.group_id = $1')) {
            lastGroupLookupSql = sql;
            return { rows: [] };
        }
        if (lower.includes('insert into attendance_schedules')) {
            return {
                rows: [{
                    id: SCHOOL_SCHED_ID,
                    academic_year_id: YEAR_ID,
                    class_type: 'school',
                    name: 'School Roster: 8th - A',
                    standards: ['8th'],
                    day_of_week: 6,
                    start_time: '09:30',
                    end_time: '15:30',
                    mentor_id: MENTOR_ID,
                }],
            };
        }
        if (lower.includes('from attendance_schedules') && lower.includes('where a.id = $1')) {
            const sid = String(params[0] || '');
            if (sid === SHARED_SCHOOL_SCHED_ID) {
                return {
                    rows: [{
                        id: SHARED_SCHOOL_SCHED_ID,
                        academic_year_id: YEAR_ID,
                        class_type: 'school',
                        name: 'School AN',
                        standards: ['10th'],
                        day_of_week: 1,
                        start_time: '13:30:00',
                        end_time: '15:30:00',
                        effective_from: '2026-12-01',
                        effective_until: null,
                        is_deleted: false,
                        mentor_id: MENTOR_ID,
                        attendance_groups: [
                            { id: SCHOOL_10TH_GROUP_ID, department: 'school', standard: '10th', division: 'Combined', mentor_id: MENTOR_ID },
                            { id: SCHOOL_GROUP_ID, department: 'school', standard: '8th', division: 'A', mentor_id: MENTOR_ID },
                        ],
                        saved_marks: [],
                        attendance_cancellation: null,
                    }],
                };
            }
            if (sid === SCHOOL_SCHED_ID) {
                return {
                    rows: [{
                        id: SCHOOL_SCHED_ID,
                        academic_year_id: YEAR_ID,
                        class_type: 'school',
                        name: 'School Roster: 8th - A',
                        standards: ['8th'],
                        day_of_week: 6,
                        start_time: '09:30:00',
                        end_time: '15:30:00',
                        effective_from: '2026-12-01',
                        effective_until: null,
                        is_deleted: false,
                        mentor_id: MENTOR_ID,
                        attendance_groups: [{ id: SCHOOL_GROUP_ID, department: 'school', standard: '8th', division: 'A', mentor_id: MENTOR_ID }],
                        saved_marks: [],
                        attendance_cancellation: null,
                    }],
                };
            }
            return {
                rows: [{
                    id: HIFZ_SCHED_ID,
                    academic_year_id: YEAR_ID,
                    class_type: 'hifz',
                    name: 'Hifz Class 1',
                    standards: ['5th'],
                    day_of_week: 6,
                    start_time: '06:30:00',
                    end_time: '08:00:00',
                    mentor_id: MENTOR_ID,
                    attendance_groups: [],
                    saved_marks: [],
                    attendance_cancellation: null,
                }],
            };
        }
        if (lower.includes('from attendance_schedules')) {
            const sid = String(params[0] || '');
            if (sid === HIFZ_SCHED_ID) {
                return { rows: [{ id: HIFZ_SCHED_ID, standards: ['5th'], class_type: 'hifz' }] };
            }
            return { rows: [{ id: SCHOOL_SCHED_ID, standards: ['8th'], class_type: 'school' }] };
        }
        if (lower.includes('from attendance_group_students gs')) {
            return { rows: [{ student_id: 'R399' }] };
        }
        if (lower.includes('with saved_student_marks as')) {
            return { rows: [{ schedule_id: SCHOOL_SCHED_ID, date: '2026-12-05', student_mark_count: 1 }] };
        }
        if (lower.includes('from attendance_cancellations') || lower.includes('from student_attendance_marks') || lower.includes('from attendance_marks') || lower.includes('from institutional_leaves')) {
            return { rows: [] };
        }

        return { rows: [] };
    };

    (db as any).query = handleSql;
    (db as any).getClient = async () => ({
        query: async (sql: string, params: any[] = []) => {
            const trimmed = sql.trim().toUpperCase();
            if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') return { rows: [] };
            return handleSql(sql, params);
        },
        release: () => {},
    });

    const app = express();
    app.use(express.json());
    app.use('/api/guardian-access', (await import('../routes/guardian-access.routes')).default);
    app.use('/api/staff', (await import('../routes/staff.routes')).default);
    app.use('/api/students', (await import('../routes/students.routes')).default);
    app.use('/api/exams', (await import('../routes/exams.routes')).default);
    app.use('/api/attendance', (await import('../routes/attendance_dashboard.routes')).default);
    app.use('/api/academic-placements', (await import('../routes/academic-placement.routes')).default);
    app.use('/api/leaves', (await import('../routes/leaves.routes')).default);
    app.use('/api/events', (await import('../routes/events.routes')).default);
    app.use('/api/academic-history', (await import('../routes/academic_history.routes')).default);
    app.use('/api/access-control', (await import('../routes/access_control.routes')).default);
    app.use('/api/reports', (await import('../routes/reports.routes')).default);
    app.use('/api/yearly-report', (await import('../routes/yearly_report.routes')).default);
    app.use('/api/chat', (await import('../routes/chat.routes')).default);
    app.use('/api/delegations', (await import('../routes/delegations.routes')).default);
    app.use('/api/dashboard', (await import('../routes/dashboard.routes')).default);
    app.use('/api/academics', (await import('../routes/academics.routes')).default);
    app.use('/api/classes', (await import('../routes/classes.routes')).default);

    const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const { port } = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${port}/api`;

    const controllerToken = jwt.sign({ id: STAFF_CONTROLLER_ID, role: 'controller', email: 'controller@test.local' }, process.env.JWT_SECRET!, { expiresIn: '1h' });
    const adminToken = jwt.sign({ id: STAFF_ADMIN_ID, role: 'admin', email: 'admin@test.local' }, process.env.JWT_SECRET!, { expiresIn: '1h' });
    const cHeaders = { Authorization: `Bearer ${controllerToken}`, 'Content-Type': 'application/json' };
    const aHeaders = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };

    try {
        // 1. Assert School Controller is 403-blocked from ALL admin / non-school endpoints
        const blockedChecks: Array<[string, RequestInit?]> = [
            ['/guardian-access/search', { method: 'GET', headers: cHeaders }],
            ['/staff', { method: 'GET', headers: cHeaders }],
            ['/staff', { method: 'POST', headers: cHeaders, body: '{}' }],
            [`/staff/${MENTOR_ID}/login`, { method: 'POST', headers: cHeaders, body: '{}' }],
            ['/students', { method: 'POST', headers: cHeaders, body: '{}' }],
            ['/students/R399', { method: 'PUT', headers: cHeaders, body: '{}' }],
            ['/students/export', { method: 'GET', headers: cHeaders }],
            ['/students/download-excel', { method: 'GET', headers: cHeaders }],
            ['/students/counts', { method: 'GET', headers: cHeaders }],
            ['/students/staff', { method: 'GET', headers: cHeaders }],
            ['/students/inside-outside-summary', { method: 'GET', headers: cHeaders }],
            ['/leaves', { method: 'GET', headers: cHeaders }],
            ['/events', { method: 'GET', headers: cHeaders }],
            ['/academic-history/years', { method: 'GET', headers: cHeaders }],
            ['/access-control/mentor-policies', { method: 'GET', headers: cHeaders }],
            ['/reports/students', { method: 'GET', headers: cHeaders }],
            ['/yearly-report/classes', { method: 'GET', headers: cHeaders }],
            ['/chat/conversations', { method: 'GET', headers: cHeaders }],
            ['/delegations/assignable-mentors', { method: 'GET', headers: cHeaders }],
            ['/dashboard/admin', { method: 'GET', headers: cHeaders }],
            ['/dashboard/staff', { method: 'GET', headers: cHeaders }],
            ['/academics/sessions', { method: 'GET', headers: cHeaders }],
            ['/classes/schedule', { method: 'GET', headers: cHeaders }],
            ['/exams?department=Hifz', { method: 'GET', headers: cHeaders }],
            ['/exams', { method: 'POST', headers: cHeaders, body: JSON.stringify({ title: 'Hifz X', department: 'Hifz', start_date: '2026-12-05' }) }],
            [`/exams/${HIFZ_EXAM_ID}`, { method: 'GET', headers: cHeaders }],
            [`/exams/${HIFZ_EXAM_ID}/portal`, { method: 'GET', headers: cHeaders }],
            ['/academic-placements/bulk', { method: 'POST', headers: cHeaders, body: '{}' }],
            ['/academic-placements/divisions', { method: 'POST', headers: cHeaders, body: '{}' }],
            ['/academic-placements/attendance-groups', { method: 'POST', headers: cHeaders, body: JSON.stringify({ academic_year_id: YEAR_ID, department: 'hifz', standard: '5th', division: '__none' }) }],
            [`/attendance/students?schedule_id=${HIFZ_SCHED_ID}&date=2026-12-05`, { method: 'GET', headers: cHeaders }],
            ['/attendance/mark', { method: 'POST', headers: cHeaders, body: JSON.stringify({ schedule_id: HIFZ_SCHED_ID, date: '2026-12-05', student_marks: [] }) }],
            ['/attendance/cancel', { method: 'POST', headers: cHeaders, body: JSON.stringify({ schedule_id: HIFZ_SCHED_ID, date: '2026-12-05', reason: 'test' }) }],
            ['/attendance/restore', { method: 'POST', headers: cHeaders, body: JSON.stringify({ schedule_id: HIFZ_SCHED_ID, date: '2026-12-05' }) }],
            ['/attendance/school-roster-session', { method: 'POST', headers: cHeaders, body: JSON.stringify({ group_id: HIFZ_GROUP_ID, date: '2026-12-05' }) }],
        ];

        for (const [path, init] of blockedChecks) {
            const res = await fetch(`${baseUrl}${path}`, init);
            assert.equal(res.status, 403, `Expected 403 for controller on ${init?.method || 'GET'} ${path}, got ${res.status}`);
        }

        // 2. Assert Student Basic Details Sanitization (ZERO contact details)
        const cStudentsRes = await fetch(`${baseUrl}/students?light=true&limit=20&offset=0&count=true`, { headers: cHeaders });
        assert.equal(cStudentsRes.status, 200);
        const cStudentsBody = await cStudentsRes.json();
        assert.equal(cStudentsBody.students.length, 1);
        const sRow = cStudentsBody.students[0];
        assert.equal(sRow.adm_no, 'R399');
        assert.equal(sRow.name, 'Muhammed Sabeeh');
        for (const forbidden of ['phone', 'phone_number', 'email', 'father_name', 'dob', 'address', 'place', 'post', 'district', 'state', 'pincode', 'aadhar', 'id_mark', 'comprehensive_details', 'hifz_mentor_id', 'madrasa_mentor_id']) {
            assert.equal(forbidden in sRow, false, `Controller student list leaked forbidden field: ${forbidden}`);
        }

        const cOneStudentRes = await fetch(`${baseUrl}/students/R399`, { headers: cHeaders });
        assert.equal(cOneStudentRes.status, 200);
        const cOneStudent = (await cOneStudentRes.json()).student;
        for (const forbidden of ['phone', 'phone_number', 'email', 'father_name', 'dob', 'address', 'aadhar', 'is_outside']) {
            assert.equal(forbidden in cOneStudent, false, `Controller single student leaked forbidden field: ${forbidden}`);
        }

        // 3. Assert School Exams & School Attendance & School Rosters work 200 OK
        const cExamsRes = await fetch(`${baseUrl}/exams`, { headers: cHeaders });
        assert.equal(cExamsRes.status, 200);
        const cExams = (await cExamsRes.json()).exams;
        assert.equal(cExams.length, 1);
        assert.equal(cExams[0].department, 'School');

        const cSchoolExamRes = await fetch(`${baseUrl}/exams/${SCHOOL_EXAM_ID}`, { headers: cHeaders });
        assert.equal(cSchoolExamRes.status, 200);

        const cRostersRes = await fetch(`${baseUrl}/academic-placements/attendance-groups?academic_year_id=${YEAR_ID}`, { headers: cHeaders });
        assert.equal(cRostersRes.status, 200);
        const cRostersBody = await cRostersRes.json();
        assert.deepEqual(cRostersBody.departments, ['school']);
        assert.equal(cRostersBody.data.length, 1);
        assert.equal(cRostersBody.data[0].department, 'school');

        const cMentorsRes = await fetch(`${baseUrl}/attendance/school-mentors`, { headers: cHeaders });
        assert.equal(cMentorsRes.status, 200);

        const cYearsRes = await fetch(`${baseUrl}/classes/academic-years`, { headers: cHeaders });
        assert.equal(cYearsRes.status, 200);

        const cSessionRes = await fetch(`${baseUrl}/attendance/school-roster-session`, {
            method: 'POST',
            headers: cHeaders,
            body: JSON.stringify({ group_id: SCHOOL_GROUP_ID, date: '2026-12-05', academic_year_id: YEAR_ID }),
        });
        assert.equal(cSessionRes.status, 201);
        assert.equal((await cSessionRes.json()).schedule.class_type, 'school');
        assert.ok(lastGroupLookupSql.includes('COUNT(*)::int FROM attendance_schedule_groups'), 'Single roster lookup must ignore multi-roster shared schedules');

        const cScopedRes = await fetch(`${baseUrl}/attendance/students?schedule_id=${SHARED_SCHOOL_SCHED_ID}&group_id=${SCHOOL_GROUP_ID}&date=2026-12-07&academic_year_id=${YEAR_ID}`, { headers: cHeaders });
        assert.equal(cScopedRes.status, 200);
        const cScopedBody = await cScopedRes.json();
        const scopedArgs = lastConfiguredArgs as { groupIds: string[]; stds: string[] } | null;
        assert.deepEqual(scopedArgs?.groupIds, [SCHOOL_GROUP_ID]);
        assert.deepEqual(scopedArgs?.stds, ['8th']);
        assert.deepEqual(cScopedBody.students.map((s: any) => s.standard), ['8th']);

        const cSharedRes = await fetch(`${baseUrl}/attendance/students?schedule_id=${SHARED_SCHOOL_SCHED_ID}&date=2026-12-07&academic_year_id=${YEAR_ID}`, { headers: cHeaders });
        assert.equal(cSharedRes.status, 200);
        const cSharedBody = await cSharedRes.json();
        const sharedArgs = lastConfiguredArgs as { groupIds: string[]; stds: string[] } | null;
        assert.deepEqual(sharedArgs?.stds, ['10th', '8th']);
        assert.equal(cSharedBody.students.length, 2);

        const cRosterStudentsRes = await fetch(`${baseUrl}/attendance/students?schedule_id=${SCHOOL_SCHED_ID}&date=2026-12-05&academic_year_id=${YEAR_ID}`, { headers: cHeaders });
        assert.equal(cRosterStudentsRes.status, 200);

        const cMarkRes = await fetch(`${baseUrl}/attendance/mark`, {
            method: 'POST',
            headers: cHeaders,
            body: JSON.stringify({
                schedule_id: SCHOOL_SCHED_ID,
                date: '2026-12-05',
                student_marks: [{ student_id: 'R399', status: 'present' }],
            }),
        });
        assert.equal(cMarkRes.status, 200);

        // 4. Assert Admin still has full unrestricted access (no regression) & can create a controller staff account
        const aCreateControllerRes = await fetch(`${baseUrl}/staff`, {
            method: 'POST',
            headers: aHeaders,
            body: JSON.stringify({ name: 'Unais Adany Pathapiriyam', role: 'controller', staff_id: 'SC0012026' }),
        });
        assert.equal(aCreateControllerRes.status, 200, 'Admin creating role=controller must succeed');
        const createdController = await aCreateControllerRes.json();
        assert.equal(createdController.staff?.role, 'controller');
        const aExamRes = await fetch(`${baseUrl}/exams/${HIFZ_EXAM_ID}`, { headers: aHeaders });
        assert.equal(aExamRes.status, 200);
        const aStudentRes = await fetch(`${baseUrl}/students/R399`, { headers: aHeaders });
        assert.equal(aStudentRes.status, 200);
        assert.equal((await aStudentRes.json()).student.phone, '9876543210');

        console.log('All School Controller RBAC, privacy sanitization, and School workflow checks passed!');
    } finally {
        await new Promise<void>((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
        db.query = savedQuery;
        db.getClient = savedGetClient;
        await closeDatabasePool();
    }
}

main().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
