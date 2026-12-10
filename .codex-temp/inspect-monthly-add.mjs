import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dotenv = require('D:/NewRQP/backend/node_modules/dotenv');
const { Pool } = require('D:/NewRQP/backend/node_modules/pg');
dotenv.config({ path: 'D:/NewRQP/backend/.env' });
const pool = new Pool({ connectionString: process.env.DATABASE_URL.replace(':5432/', ':6543/'), ssl: { rejectUnauthorized: false }, max: 1 });
const entries = [
  ['R343','2026-01-01'], ['R343','2026-02-01'], ['R343','2026-03-01'],
  ['R344','2025-02-01'], ['R344','2025-03-01'], ['R348','2025-12-01'], ['R353','2026-05-01'],
  ['R378','2026-06-01'], ['R378','2026-07-01'],
  ['R394','2025-07-01'], ['R394','2025-08-01'], ['R394','2025-09-01'], ['R394','2025-10-01'],
  ['R394','2025-11-01'], ['R394','2025-12-01'], ['R394','2026-01-01'], ['R394','2026-02-01'], ['R394','2026-03-01'],
];
try {
  const existing = await pool.query(
    `SELECT student_id AS adm_no, service_month::text AS service_month, amount, status, idempotency_key, legacy_source, created_by
       FROM finance_obligations
      WHERE obligation_type = 'monthly_fee'
        AND student_id = ANY($1::text[])
        AND service_month = ANY($2::date[])
      ORDER BY student_id, service_month`,
    [entries.map(x => x[0]), entries.map(x => x[1])],
  );
  const staff = await pool.query(
    `SELECT created_by::text AS staff_id, count(*)::int AS rows
       FROM finance_obligations
      WHERE created_by IS NOT NULL
      GROUP BY created_by ORDER BY rows DESC LIMIT 10`,
  );
  const students = await pool.query(
    `SELECT adm_no, status FROM students WHERE adm_no = ANY($1::text[]) ORDER BY adm_no`,
    [[...new Set(entries.map(x => x[0]))]],
  );
  console.log(JSON.stringify({ entries, existing: existing.rows, staff: staff.rows, students: students.rows }, null, 2));
} finally {
  await pool.end();
}
