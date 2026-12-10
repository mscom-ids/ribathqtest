import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dotenv = require('D:/NewRQP/backend/node_modules/dotenv');
const { Pool } = require('D:/NewRQP/backend/node_modules/pg');

dotenv.config({ path: 'D:/NewRQP/backend/.env' });
const pool = new Pool({
  connectionString: process.env.DATABASE_URL.replace(':5432/', ':6543/'),
  ssl: { rejectUnauthorized: false },
  max: 1,
});

const actorId = 'cf91ce19-d4b2-4bed-83b3-b1b991a6c14f';
const source = 'alumni-ledger-image-import-batch5';
const batchId = 'alumni-ledger-image-import-batch5-v1-2026-12-10';
const entries = [
  ['R343', '2026-01-01', 7000],
  ['R343', '2026-02-01', 7000],
  ['R343', '2026-03-01', 7000],
  ['R344', '2025-02-01', 7000],
  ['R344', '2025-03-01', 7000],
  ['R348', '2025-12-01', 7000],
  ['R353', '2026-05-01', 5000],
  ['R378', '2026-06-01', 8000],
  ['R378', '2026-07-01', 8000],
  ['R394', '2025-07-01', 2000],
  ['R394', '2025-08-01', 7000],
  ['R394', '2025-09-01', 7000],
  ['R394', '2025-10-01', 7000],
  ['R394', '2025-11-01', 7000],
  ['R394', '2025-12-01', 7000],
  ['R394', '2026-01-01', 7000],
  ['R394', '2026-02-01', 7000],
  ['R394', '2026-03-01', 7000],
];

const total = entries.reduce((sum, [, , amount]) => sum + amount, 0);
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('finance-alumni-ledger-batch5'))`);

  const admissionNumbers = [...new Set(entries.map(([admNo]) => admNo))];
  const students = await client.query(
    `SELECT adm_no, status FROM students WHERE adm_no = ANY($1::text[]) FOR UPDATE`,
    [admissionNumbers],
  );
  if (students.rows.length !== admissionNumbers.length) {
    throw new Error(`Student validation failed: expected ${admissionNumbers.length}, found ${students.rows.length}.`);
  }

  const requestedMonths = entries.map(([, month]) => month);
  const existing = await client.query(
    `SELECT student_id, service_month::text, idempotency_key
       FROM finance_obligations
      WHERE obligation_type = 'monthly_fee'
        AND student_id = ANY($1::text[])
        AND service_month = ANY($2::date[])
        AND status <> 'void'
      FOR UPDATE`,
    [entries.map(([admNo]) => admNo), requestedMonths],
  );
  if (existing.rows.length) {
    throw new Error(`Refusing to duplicate ${existing.rows.length} existing monthly-fee record(s).`);
  }

  const inserted = [];
  for (const [studentId, serviceMonth, amount] of entries) {
    const monthLabel = serviceMonth.slice(0, 7);
    const idempotencyKey = `alumni-ledger-batch5-monthly-fee-v1:${studentId}:${monthLabel}`;
    const result = await client.query(
      `INSERT INTO finance_obligations
          (student_id, obligation_type, description, amount, paid_amount, balance,
           service_month, due_date, status, allocation_priority, legacy_source,
           idempotency_key, created_by, requires_approval, approval_status,
           approved_at, approved_by)
       VALUES ($1, 'monthly_fee', $2, $3, 0, $3, $4::date,
               (date_trunc('month', $4::date) + interval '1 month - 1 day')::date,
               'open', 10, $5, $6, $7, false, 'approved', NOW(), $7)
       RETURNING id, student_id, amount, service_month::text, due_date::text`,
      [studentId, `Monthly fee - ${monthLabel}`, amount, serviceMonth, source, idempotencyKey, actorId],
    );
    inserted.push(result.rows[0]);
  }

  await client.query(
    `INSERT INTO finance_audit_events
        (actor_id, action, entity_type, entity_id, student_id, metadata)
     VALUES ($1, 'alumni_monthly_fee_imported', 'batch', $2, NULL, $3::jsonb)`,
    [actorId, batchId, JSON.stringify({
      source,
      admissions: admissionNumbers,
      inserted_count: inserted.length,
      total_amount: total,
      entries: entries.map(([studentId, serviceMonth, amount]) => ({ student_id: studentId, service_month: serviceMonth, amount })),
    })],
  );

  await client.query('COMMIT');
  console.log(JSON.stringify({ inserted_count: inserted.length, total_amount: total, inserted }, null, 2));
} catch (error) {
  await client.query('ROLLBACK').catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
