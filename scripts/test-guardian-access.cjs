const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const dependencies = path.resolve('backend/node_modules');
const express = require(path.join(dependencies, 'express'));
const cookieParser = require(path.join(dependencies, 'cookie-parser'));
const jwt = require(path.join(dependencies, 'jsonwebtoken'));
const { Client } = require(path.join(dependencies, 'pg'));
const postgres = process.env.GUARDIAN_TEST_PG_BIN || (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/16/bin' : '');
const pgCommand = name => path.join(postgres, process.platform === 'win32' ? `${name}.exe` : name);
const schema = fs.readFileSync('supabase/migrations/20261129010000_parent_guardian_accounts.sql', 'utf8');
const adminId = '9fc7b109-3af3-4973-ac83-673b19bd8ebf';
const password = 'example-secret-passphrase';
const resetPassword = 'a-different-password';

function replaceModule(file, exports) {
    const filename = require.resolve(file);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

async function run(origin, client) {
    const staffToken = jwt.sign({ id: adminId, role: 'admin' }, process.env.JWT_SECRET);
    const staff = `auth_token=${staffToken}`;
    const legacyTestToken = jwt.sign({ role: 'parent', studentId: 'R1' }, process.env.JWT_SECRET);
    const call = async (url, { method = 'GET', body, cookie } = {}) => {
        const response = await fetch(`${origin}/api${url}`, {
            method, headers: { ...(cookie ? { cookie } : {}), 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const raw = await response.text();
        assert.match(response.headers.get('content-type') || '', /application\/json/, raw);
        return { status: response.status, body: JSON.parse(raw), cookie: response.headers.get('set-cookie')?.split(';')[0] };
    };
    const post = (url, body, cookie) => call(url, { method: 'POST', body, cookie });
    assert.equal((await call('/guardian-access', { cookie: `auth_token=${legacyTestToken}` })).status, 403);
    assert.equal((await call('/guardian-access', { cookie: staff })).status, 200);
    assert.equal((await post('/guardian-access', { name: 'Sample Guardian', username: 'sample.guardian', student_ids: ['R1', 'R4'] }, staff)).status, 400);
    const created = await post('/guardian-access', { name: 'Sample Guardian', username: 'Sample.Guardian', student_ids: ['R1', 'R2'] }, staff);
    assert.equal(created.status, 201);
    const { id, invitation } = created.body;
    assert.equal(invitation.username, 'sample.guardian');
    const stored = await client.query('SELECT invite_digest FROM parent_guardians WHERE id = $1', [id]);
    assert.equal(stored.rows[0].invite_digest.length, 64);
    assert.notEqual(stored.rows[0].invite_digest, invitation.token);

    const attempts = await Promise.all([1, 2].map(() => post('/parent/guardian/activate', { token: invitation.token, password })));
    assert.deepEqual(attempts.map(result => result.status).sort(), [200, 400], JSON.stringify(attempts.map(result => result.body)));
    const cookie = attempts.find(result => result.status === 200).cookie;
    const children = await call('/parent/children', { cookie });
    assert.deepEqual(children.body.students.map(child => child.adm_no), ['R1', 'R2']);
    assert.equal(children.body.students[1].photo_url, '/example-photo.png');
    assert.equal(children.body.students[1].is_hafiz, true);
    assert.deepEqual(children.body.students.map(child => child.completed_juz), [1, 30]);
    assert(!('memorized_verses' in children.body.students[0]));
    assert(!JSON.stringify(children.body).includes('Date of birth'));
    assert.equal((await call('/parent/dashboard?student_id=R3', { cookie })).status, 403);
    const sibling = await call('/parent/dashboard?student_id=R2&month=2026-10&view=overview', { cookie });
    assert.equal(sibling.status, 200, JSON.stringify(sibling.body));
    assert.equal(sibling.body.student.adm_no, 'R2');
    assert.deepEqual(sibling.body.leave_days, { institutional: 2, outside: 2, on_campus: 1 });

    const leave = { student_id: 'R2', leave_type: 'out-campus', start_datetime: '2026-12-01T08:00:00+05:30', end_datetime: '2026-12-01T10:00:00+05:30' };
    assert.equal((await post('/parent/leaves', { ...leave, leave_type: 'on-campus' }, cookie)).status, 400);
    assert.equal((await post('/parent/leaves', { ...leave, end_datetime: leave.start_datetime }, cookie)).status, 400);
    assert.equal((await post('/parent/leaves', { ...leave, student_id: 'R3' }, cookie)).status, 403);
    assert.equal((await post('/parent/leaves', leave, cookie)).status, 200);
    assert.equal((await call(`/guardian-access/${id}/students`, { method: 'PUT', body: { student_ids: ['R1'] }, cookie: staff })).status, 200);
    assert.equal((await call('/parent/dashboard?student_id=R2', { cookie })).status, 403);
    assert.equal((await post('/parent/leaves', leave, cookie)).status, 403);
    assert.deepEqual((await call('/parent/children', { cookie })).body.students.map(child => child.adm_no), ['R1']);

    assert.equal((await post('/parent/guardian/login', { username: 'sample.guardian', password })).status, 200);
    const earlierReset = await post(`/guardian-access/${id}/invitation`, {}, staff);
    const reset = await post(`/guardian-access/${id}/invitation`, {}, staff);
    assert.equal((await post('/parent/guardian/activate', { token: earlierReset.body.invitation.token, password: resetPassword })).status, 400);
    assert.equal((await post('/parent/guardian/activate', { token: reset.body.invitation.token, password: resetPassword })).status, 200);
    assert.equal((await call('/parent/children', { cookie })).status, 401);
    assert.equal((await post('/parent/guardian/login', { username: 'sample.guardian', password })).status, 401);
    assert.equal((await post('/parent/guardian/login', { username: 'sample.guardian', password: resetPassword })).status, 200);
    const expired = await post(`/guardian-access/${id}/invitation`, {}, staff);
    await client.query("UPDATE parent_guardians SET invite_expires_at = now() - interval '1 second' WHERE id = $1", [id]);
    assert.equal((await post('/parent/guardian/activate', { token: expired.body.invitation.token, password: resetPassword })).status, 400);

    const legacy = await post('/parent/login', { admission_no: 'R1', dob: '2013-05-01' });
    assert.equal(legacy.status, 200, JSON.stringify(legacy.body));
    assert.deepEqual((await call('/parent/children', { cookie: legacy.cookie })).body.students.map(child => child.adm_no), ['R1']);
    assert.equal((await call('/parent/dashboard?student_id=R2', { cookie: legacy.cookie })).status, 403);
    assert.equal((await post('/parent/leaves', leave, legacy.cookie)).status, 403);
    console.log('Passed against PostgreSQL: office authorization, active-child validation, one-use activation, sibling selection, scoped leave, link revocation, reset/expiry, and legacy login.');
}

(async () => {
    const data = fs.mkdtempSync(path.resolve('tmp/guardian-db-'));
    const postgresUrl = 'postgres://guardian_test@127.0.0.1:55481/postgres';
    let serverProcess;
    let client;
    let server;
    let closeDatabasePool;
    try {
        const init = spawnSync(pgCommand('initdb'), ['-D', data, '-U', 'guardian_test', '-A', 'trust', '--encoding=UTF8'], { windowsHide: true, encoding: 'utf8' });
        assert.equal(init.status, 0, `${init.error || ''}\n${init.stdout}\n${init.stderr}`);
        serverProcess = spawn(pgCommand('postgres'), ['-D', data, '-h', '127.0.0.1', '-p', '55481'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        serverProcess.stderr.on('data', data => process.stderr.write(data));
        for (let attempt = 0; ; attempt++) {
            client = new Client({ connectionString: postgresUrl });
            try { await client.connect(); break; }
            catch (error) { await client.end(); if (attempt >= 60 || serverProcess.exitCode !== null) throw error; await delay(250); }
        }
        await client.query(`CREATE ROLE anon; CREATE ROLE authenticated;
            CREATE TABLE students (adm_no text PRIMARY KEY, name text NOT NULL, status text NOT NULL, standard text, hifz_standard text, school_standard text, madrassa_standard text, photo_url text, batch_year text, dob date);
            INSERT INTO students (adm_no, name, status, standard, dob) VALUES
                ('R1', 'Child One', 'active', '7th', '2013-05-01'), ('R2', 'Child Two', 'active', '8th', '2012-02-02'),
                ('R3', 'Other Child', 'active', '5th', '2016-05-01'), ('R4', 'Inactive Child', 'inactive', '5th', '2015-01-01');
            UPDATE students SET photo_url = '/example-photo.png' WHERE adm_no = 'R2';
            CREATE TABLE staff (id uuid PRIMARY KEY, role text, is_active boolean);
            CREATE TABLE student_hifz_profiles (student_id text PRIMARY KEY, hifz_stage text, completed_hifz boolean);
            INSERT INTO student_hifz_profiles VALUES ('R2', 'HAFIZ_REVISION', true);
            CREATE TABLE hifz_logs (student_id text, mode text, surah_name text, start_v int, end_v int, deleted_at timestamptz);
            INSERT INTO hifz_logs
                SELECT 'R1', 'New Verses', (77 + ordinal)::text, 1, verses, NULL
                FROM unnest(ARRAY[40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6])
                    WITH ORDINALITY AS juz30(verses, ordinal);
            CREATE TABLE student_leaves (id bigint GENERATED ALWAYS AS IDENTITY, student_id text REFERENCES students, leave_type text, start_datetime timestamptz, end_datetime timestamptz, reason text, status text, actual_return_datetime timestamptz, institutional_leave_id int);
            INSERT INTO student_leaves (student_id,leave_type,start_datetime,end_datetime,status,actual_return_datetime) VALUES
                ('R2','out-campus','2026-10-03T17:00:00+05:30','2026-10-07T00:00:00+05:30','returned','2026-10-05T00:00:00+05:30'),
                ('R2','out-campus','2026-10-04T11:00:00+05:30','2026-10-04T12:00:00+05:30','approved',NULL),
                ('R2','out-campus','2026-10-06T11:00:00+05:30','2026-10-06T12:00:00+05:30','pending',NULL),
                ('R2','on-campus','2026-10-01T11:00:00+05:30','2026-10-01T12:00:00+05:30','completed',NULL);
            CREATE TABLE institutional_leaves (id int PRIMARY KEY, start_datetime timestamptz, end_datetime timestamptz, target_classes jsonb, target_student_ids jsonb, is_entire_institution boolean);
            INSERT INTO institutional_leaves VALUES
                (1,'2026-10-01T10:00:00+05:30','2026-10-03T00:00:00+05:30','["8th"]','[]',false),
                (2,'2026-10-06T10:00:00+05:30','2026-10-07T00:00:00+05:30','[]','[]',true),
                (3,'2026-10-07T10:00:00+05:30','2026-10-08T00:00:00+05:30','["8th"]','["R1"]',false);
            CREATE TABLE leave_exceptions (institutional_leave_id int, student_id text);
            INSERT INTO leave_exceptions VALUES (2,'R2');`);
        await client.query('INSERT INTO staff VALUES ($1, $2, true)', [adminId, 'admin']);
        await client.query(schema);
        process.env.POSTGRES_URL = postgresUrl;
        process.env.DB_SSL = 'false';
        process.env.JWT_SECRET = 'disposable-test-secret';
        require(path.join(dependencies, 'ts-node')).register({ project: path.resolve('backend/tsconfig.json'), transpileOnly: true });
        const config = require('../backend/src/config/db');
        closeDatabasePool = config.closeDatabasePool;
        // Exercise account, roster, authorization, and leave SQL for real. Existing report data uses its own regression tests.
        const query = config.db.query.bind(config.db);
        config.db.query = async (sql, params) => {
            if (sql.includes('FROM students s') && sql.includes('s.dob')) {
                return query("SELECT adm_no, name, standard FROM students WHERE adm_no = $1 AND status = 'active'", [params[0]]);
            }
            if (!sql.includes('AS memorized_verses') && /FROM (hifz_logs|monthly_reports|exam_results)/.test(sql)) return { rows: [] };
            return query(sql, params);
        };
        replaceModule('../backend/src/utils/academic-year', { getAcademicYearContext: async () => ({ academicYearId: null }) });
        replaceModule('../backend/src/controllers/hifz.controller', { getCalculatedMonthlyReports: async () => ({ reports: [] }) });
        replaceModule('../backend/src/utils/attendance-report', { getParentAttendanceSummaries: async () => ({}) });
        const app = express();
        app.use(express.json(), cookieParser());
        app.use('/api/parent', require('../backend/src/routes/parent.routes').default);
        app.use('/api/guardian-access', require('../backend/src/routes/guardian-access.routes').default);
        server = app.listen(0, '127.0.0.1');
        await once(server, 'listening');
        await run(`http://127.0.0.1:${server.address().port}`, client);
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        if (closeDatabasePool) await closeDatabasePool();
        if (client) await client.end();
        if (serverProcess?.exitCode === null) {
            const exited = once(serverProcess, 'exit');
            const stop = spawnSync(pgCommand('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { windowsHide: true, encoding: 'utf8' });
            if (stop.status !== 0) serverProcess.kill();
            await exited;
        }
        assert.equal(path.dirname(fs.realpathSync(data)), fs.realpathSync('tmp'));
        fs.rmSync(data, { recursive: true, force: true, maxRetries: 4 });
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
