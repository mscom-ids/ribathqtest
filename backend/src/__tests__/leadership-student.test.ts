import assert from 'node:assert/strict';
import { db } from '../config/db';
import {
    getLeadershipStudentOverview,
    resolveLeadershipMonthPeriod,
    summarizeLeadershipMonthlyHifz,
} from '../controllers/leadership_student.controller';

function mockRes() {
    let statusCode = 200;
    let payload: any = null;
    const res: any = {
        status(code: number) {
            statusCode = code;
            return res;
        },
        json(body: any) {
            payload = body;
            return res;
        },
    };
    return {
        res,
        getStatus: () => statusCode,
        getPayload: () => payload,
    };
}

async function runTests() {
    const period = resolveLeadershipMonthPeriod('2026-02');
    assert.equal(period.month, '2026-02');
    assert.equal(period.startDate, '2026-02-01');
    assert.equal(period.endDate, '2026-02-28');

    const fallback = resolveLeadershipMonthPeriod('bad-month');
    assert.match(fallback.month, /^\d{4}-\d{2}$/);
    assert.match(fallback.startDate, /^\d{4}-\d{2}-01$/);

    const hifzMonthly = summarizeLeadershipMonthlyHifz([
        { mode: 'New Verses', surah_name: 'Al-Fatihah', start_v: 1, end_v: 7, entry_date: '2026-12-02' },
        { mode: 'Recent Revision', entry_date: '2026-12-03' },
        { mode: 'Recent Revision', entry_date: '2026-12-04' },
        { mode: 'Juz Revision', juz_number: 1, juz_portion: 'Full', entry_date: '2026-12-04' },
        { mode: 'Juz Revision (New)', juz_number: 2, juz_portion: '1st Half', entry_date: '2026-12-05' },
        { mode: 'Juz Revision (Old)', juz_number: 3, juz_portion: 'Q1', entry_date: '2026-12-06' },
    ]);
    assert.equal(hifzMonthly.recent_days, 2);
    assert.equal(hifzMonthly.juz_revision, 1.75);
    assert.equal(hifzMonthly.entries_count, 6);

    const originalQuery = db.query;
    try {
        // Test 1: Student found (memorizing with leaves, attendance, finance, discipline)
        db.query = (async (sql: string, params: any[] = []) => {
            if (sql.includes('FROM students s') && sql.includes('WHERE s.adm_no = $1')) {
                if (params[0] === 'MISSING') return { rows: [], rowCount: 0 } as any;
                return {
                    rows: [{
                        adm_no: params[0],
                        name: params[0] === 'HAFIZ01' ? 'HAFIZ STUDENT' : 'AADIL ABDUL AZEEZ',
                        standard: '10th',
                        division: 'A',
                        hifz_stage: params[0] === 'HAFIZ01' ? 'HAFIZ_REVISION' : 'MEMORIZING',
                        hifz_mentor_name: 'Usthad Test',
                    }],
                    rowCount: 1,
                } as any;
            }
            if (sql.includes('FROM academic_years') && sql.includes('is_current')) {
                return { rows: [{ id: '11111111-1111-4111-8111-111111111111', name: '2026-27' }], rowCount: 1 } as any;
            }
            if (sql.includes("mode = 'New Verses'") && sql.includes('SELECT surah_name, start_v, end_v')) {
                return {
                    rows: [
                        { surah_name: 'Al-Fatihah', start_v: 1, end_v: 7 },
                        { surah_name: 'Al-Baqarah', start_v: 1, end_v: 141 },
                    ],
                    rowCount: 2,
                } as any;
            }
            if (sql.includes('FROM hifz_logs') && sql.includes('LIMIT 8')) {
                return {
                    rows: [{ id: 'l1', entry_date: '2026-12-08', mode: 'New Verses', surah_name: 'Al-Baqarah', start_v: 1, end_v: 20 }],
                    rowCount: 1,
                } as any;
            }
            if (sql.includes('FROM hifz_logs')) {
                return {
                    rows: [{ id: 'l1', entry_date: '2026-12-08', mode: 'Recent Revision' }],
                    rowCount: 1,
                } as any;
            }
            if (sql.includes('outside_days') && sql.includes('on_campus_days')) {
                return { rows: [{ outside_days: 3, on_campus_days: 1, institutional_days: 2 }], rowCount: 1 } as any;
            }
            if (sql.includes('FROM student_leaves sl') && sql.includes('LIMIT 25')) {
                return {
                    rows: [{ id: 'lv1', leave_type: 'leave', status: 'returned', start_datetime: '2026-12-01T08:00:00Z', end_datetime: '2026-12-03T16:00:00Z', reason_category: 'Family' }],
                    rowCount: 1,
                } as any;
            }
            if (sql.includes("sl.status = 'outside'")) {
                return { rows: [], rowCount: 0 } as any;
            }
            if (sql.includes('FROM student_attendance_marks')) {
                return { rows: [{ present: 18, absent: 2, on_leave: 1, late: 1, total: 22 }], rowCount: 1 } as any;
            }
            if (sql.includes('FROM finance_obligations')) {
                return { rows: [{ pending_balance: '8000.00', overdue_balance: '0.00' }], rowCount: 1 } as any;
            }
            if (sql.includes('FROM discipline_incidents')) {
                return { rows: [{ active_count: 0, total_count: 1 }], rowCount: 1 } as any;
            }
            return { rows: [], rowCount: 0 } as any;
        }) as any;

        const m = mockRes();
        await getLeadershipStudentOverview({ params: { studentId: 'R263' }, query: { month: '2026-12' } } as any, m.res);
        assert.equal(m.getStatus(), 200);
        const body = m.getPayload();
        assert.equal(body.success, true);
        assert.equal(body.hifz.completed_juz, 1);
        assert.equal(body.leaves.personal_days, 4);
        assert.equal(body.leaves.outside_days, 3);
        assert.equal(body.leaves.on_campus_days, 1);
        assert.equal(body.leaves.institutional_days, 2);
        assert.equal(body.attendance.percentage, 86);
        assert.equal(body.finance.pending_balance, 8000);
        assert.equal(body.discipline.total_count, 1);

        const mHafiz = mockRes();
        await getLeadershipStudentOverview({ params: { studentId: 'HAFIZ01' }, query: { month: '2026-12' } } as any, mHafiz.res);
        assert.equal(mHafiz.getPayload().hifz.completed_juz, 30);

        const mMissing = mockRes();
        await getLeadershipStudentOverview({ params: { studentId: 'MISSING' }, query: { month: '2026-12' } } as any, mMissing.res);
        assert.equal(mMissing.getStatus(), 404);
    } finally {
        db.query = originalQuery;
    }

    console.log('Leadership student summary tests passed.');
}

runTests().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
