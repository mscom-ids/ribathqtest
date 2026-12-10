import assert from 'node:assert/strict';
import { db } from '../config/db';
import {
    getAdminHifzStageStudents,
    getAdminSummary,
    resolveHifzProgressStage,
} from '../controllers/admin_dashboard.controller';
import { invalidateCacheByPrefix } from '../utils/server-cache';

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
    assert.equal(resolveHifzProgressStage(0), 'foundation');
    assert.equal(resolveHifzProgressStage(14), 'foundation');
    assert.equal(resolveHifzProgressStage(15), 'advanced');
    assert.equal(resolveHifzProgressStage(29), 'advanced');
    assert.equal(resolveHifzProgressStage(30), 'completed');

    const originalQuery = db.query;
    try {
        invalidateCacheByPrefix('admin_dashboard:');
        db.query = (async (sql: string) => {
            if (sql.includes('FROM staff')) {
                return { rows: [{ active: 18, inactive: 1, total: 19 }] } as any;
            }
            if (sql.includes('FROM events')) {
                return { rows: [] } as any;
            }
            if (sql.includes('FROM mentor_delegations')) {
                return { rows: [{ count: 0 }] } as any;
            }
            if (sql.includes('FROM students s') && sql.includes('LEFT JOIN hifz_logs h')) {
                return {
                    rows: [
                        // S1: 0 Juz (foundation)
                        { student_id: 'R101', student_name: 'Foundation Student', standard: '6th', hifz_standard: 'Hifz', photo_url: null, hifz_mentor_name: 'Usthad A', surah_name: null, start_v: null, end_v: null },
                        // S2: 15 Juz (advanced) -> build full Surah range covering Juz 1..15 is overkill here,
                        // instead mock Al-Fatihah + Al-Baqarah -> 1 Juz (still foundation!), verify S1+S2 in foundation
                        { student_id: 'R102', student_name: 'One Juz Student', standard: '7th', hifz_standard: 'Hifz', photo_url: null, hifz_mentor_name: 'Usthad B', surah_name: 'Al-Fatihah', start_v: 1, end_v: 7 },
                        { student_id: 'R102', student_name: 'One Juz Student', standard: '7th', hifz_standard: 'Hifz', photo_url: null, hifz_mentor_name: 'Usthad B', surah_name: 'Al-Baqarah', start_v: 1, end_v: 141 },
                    ],
                } as any;
            }
            if (sql.includes('FROM students')) {
                return { rows: [{ active: 2, completed: 0, dropout: 0, total: 2 }] } as any;
            }
            if (sql.includes('to_regclass')) {
                return { rows: [{ table_name: null }] } as any;
            }
            if (sql.includes('FROM student_leaves')) {
                return { rows: [{ out_campus: 0 }] } as any;
            }
            return { rows: [] } as any;
        }) as any;

        const sumRes = mockRes();
        await getAdminSummary({} as any, sumRes.res);
        assert.equal(sumRes.getStatus(), 200);
        const milestoneZero = sumRes.getPayload().summary.hifz_milestones.find((m: any) => m.milestone === 0);
        assert.equal(milestoneZero.count, 2);

        const foundationRes = mockRes();
        await getAdminHifzStageStudents({ query: { stage: 'foundation' } } as any, foundationRes.res);
        assert.equal(foundationRes.getStatus(), 200);
        assert.equal(foundationRes.getPayload().total, 2);
        assert.equal(foundationRes.getPayload().students[0].adm_no, 'R102');
        assert.equal(foundationRes.getPayload().students[0].completed_juz, 1);
        assert.equal(foundationRes.getPayload().students[1].adm_no, 'R101');
        assert.equal(foundationRes.getPayload().students[1].completed_juz, 0);

        const advancedRes = mockRes();
        await getAdminHifzStageStudents({ query: { stage: 'advanced' } } as any, advancedRes.res);
        assert.equal(advancedRes.getStatus(), 200);
        assert.equal(advancedRes.getPayload().total, 0);

        const badRes = mockRes();
        await getAdminHifzStageStudents({ query: { stage: 'unknown' } } as any, badRes.res);
        assert.equal(badRes.getStatus(), 400);
    } finally {
        invalidateCacheByPrefix('admin_dashboard:');
        db.query = originalQuery;
    }

    console.log('Admin Hifz stage breakdown tests passed.');
}

runTests().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
