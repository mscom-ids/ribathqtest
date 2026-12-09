import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import { db } from '../config/db';
import { supabaseAdmin } from '../config/supabase';
import { updateStaffPassword, updateStaffProfile } from '../controllers/staff.controller';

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
    const originalGetClient = db.getClient;
    const originalUpdateUser = supabaseAdmin.auth.admin.updateUserById;

    const queries: Array<{ sql: string; params?: any[] }> = [];
    let currentStaffRow: any = {
        id: 'db25ee71-37b0-463e-9070-e4d1e60a00bf',
        name: "Usthad Basheer Sa'adi",
        email: 'usthadp@rquran.in',
        role: 'principal',
        profile_id: 'prof-111',
        staff_id: 'PR001',
    };
    let supabaseCalls: Array<{ id: string; attrs: any }> = [];
    let supabaseMockError: any = null;

    const mockRouter = async (sql: string, params?: any[]) => {
        queries.push({ sql, params });
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
            return { rows: [], rowCount: 0 } as any;
        }
        if (sql.includes('SELECT id, name, email, role, profile_id FROM staff')) {
            return { rows: currentStaffRow && params?.[0] === currentStaffRow.id ? [currentStaffRow] : [], rowCount: currentStaffRow && params?.[0] === currentStaffRow.id ? 1 : 0 } as any;
        }
        if (sql.includes('UPDATE staff SET password_hash')) {
            if (!currentStaffRow || params?.[params.length - 1] !== currentStaffRow.id) {
                return { rows: [], rowCount: 0 } as any;
            }
            return { rows: [], rowCount: 1 } as any;
        }
        if (sql.includes('UPDATE staff SET') && sql.includes('RETURNING')) {
            if (!currentStaffRow || params?.[params.length - 1] !== currentStaffRow.id) {
                return { rows: [], rowCount: 0 } as any;
            }
            return { rows: [{ ...currentStaffRow, name: params?.[0] ?? currentStaffRow.name }], rowCount: 1 } as any;
        }
        return { rows: [], rowCount: 0 } as any;
    };

    try {
        db.getClient = (async () => ({ query: mockRouter, release() {} })) as any;
        (supabaseAdmin.auth.admin as any).updateUserById = async (id: string, attrs: any) => {
            supabaseCalls.push({ id, attrs });
            if (supabaseMockError) return { data: { user: null }, error: supabaseMockError };
            return { data: { user: { id } }, error: null };
        };

        // 1. Reject short password (< 8 chars)
        {
            queries.length = 0;
            const m = mockRes();
            await updateStaffPassword({ params: { id: currentStaffRow.id }, body: { password: 'short' } } as any, m.res);
            assert.equal(m.getStatus(), 400);
            assert.match(m.getPayload().error, /at least 8 characters/i);
        }

        // 2. Reject missing staff (404)
        {
            queries.length = 0;
            const m = mockRes();
            await updateStaffPassword({ params: { id: 'missing-id' }, body: { password: 'ValidPassword123' } } as any, m.res);
            assert.equal(m.getStatus(), 404);
            assert.match(m.getPayload().error, /not found/i);
        }

        // 3. Valid password update syncs bcrypt hash AND Supabase profile_id
        {
            queries.length = 0;
            supabaseCalls = [];
            supabaseMockError = null;
            const m = mockRes();
            await updateStaffPassword({ params: { id: currentStaffRow.id }, body: { password: 'NewSecret@2026' } } as any, m.res);
            assert.equal(m.getStatus(), 200);
            assert.equal(m.getPayload().success, true);

            const hashUpdate = queries.find(q => q.sql.includes('UPDATE staff SET password_hash = $1 WHERE'));
            assert.ok(hashUpdate, 'Expected password_hash update query');
            assert.equal(await bcrypt.compare('NewSecret@2026', hashUpdate!.params![0]), true);
            assert.equal(supabaseCalls.length, 1);
            assert.equal(supabaseCalls[0].id, 'prof-111');
            assert.equal(supabaseCalls[0].attrs.password, 'NewSecret@2026');
            assert.equal(supabaseCalls[0].attrs.email, 'usthadp@rquran.in');
        }

        // 4. Stale profile_id (404 from Supabase) clears profile_id while saving password_hash
        {
            queries.length = 0;
            supabaseCalls = [];
            supabaseMockError = { status: 404, message: 'User not found' };
            const m = mockRes();
            await updateStaffPassword({ params: { id: currentStaffRow.id }, body: { password: 'LocalOnly@2026' } } as any, m.res);
            assert.equal(m.getStatus(), 200);
            const clearUpdate = queries.find(q => q.sql.includes('profile_id = NULL'));
            assert.ok(clearUpdate, 'Expected stale profile_id cleanup');
            assert.equal(await bcrypt.compare('LocalOnly@2026', clearUpdate!.params![0]), true);
        }

        // 5. Real Supabase provider error rolls back cleanly
        {
            queries.length = 0;
            supabaseMockError = { status: 500, message: 'Auth upstream unavailable' };
            const m = mockRes();
            await updateStaffPassword({ params: { id: currentStaffRow.id }, body: { password: 'ValidPass@2026' } } as any, m.res);
            assert.equal(m.getStatus(), 400);
            assert.ok(queries.some(q => q.sql === 'ROLLBACK'));
            assert.ok(!queries.some(q => q.sql.includes('UPDATE staff SET password_hash')));
        }

        // 6. updateStaffProfile updates both profile fields & optional password in one request
        {
            queries.length = 0;
            supabaseCalls = [];
            supabaseMockError = null;
            const m = mockRes();
            await updateStaffProfile({
                params: { id: currentStaffRow.id },
                body: {
                    name: "Usthad Basheer Sa'adi",
                    email: 'usthadp@rquran.in',
                    password: 'CombinedUpdate@2026',
                },
            } as any, m.res);
            assert.equal(m.getStatus(), 200);
            assert.equal(m.getPayload().success, true);
            assert.equal(m.getPayload().password_updated, true);
            const hashUpdate = queries.find(q => q.sql.includes('UPDATE staff SET password_hash = $1'));
            assert.ok(hashUpdate);
            assert.equal(await bcrypt.compare('CombinedUpdate@2026', hashUpdate!.params![0]), true);
            assert.equal(supabaseCalls[0].attrs.password, 'CombinedUpdate@2026');
        }

        // 7. updateStaffProfile without password does not modify password
        {
            queries.length = 0;
            supabaseCalls = [];
            const m = mockRes();
            await updateStaffProfile({
                params: { id: currentStaffRow.id },
                body: { name: "Usthad Basheer Sa'adi Updated" },
            } as any, m.res);
            assert.equal(m.getStatus(), 200);
            assert.equal(m.getPayload().password_updated, false);
            assert.equal(supabaseCalls.length, 0);
            assert.ok(!queries.some(q => q.sql.includes('password_hash')));
        }

        console.log('Staff password management tests passed.');
    } finally {
        db.getClient = originalGetClient;
        (supabaseAdmin.auth.admin as any).updateUserById = originalUpdateUser;
    }
}

runTests().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
