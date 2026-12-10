import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dotenv = require('D:/NewRQP/backend/node_modules/dotenv');
const { Pool } = require('D:/NewRQP/backend/node_modules/pg');
dotenv.config({ path: 'D:/NewRQP/backend/.env' });
const pool = new Pool({ connectionString: process.env.DATABASE_URL.replace(':5432/', ':6543/'), ssl: { rejectUnauthorized: false }, max: 1 });
try {
  const categories = await pool.query(`SELECT id, name, allocation_priority, is_active FROM charge_categories ORDER BY name`);
  const existing = await pool.query(
    `SELECT o.id, o.student_id, c.name AS category, o.description, o.amount, o.service_month::text, o.due_date::text,
            o.legacy_source, o.idempotency_key, o.created_by::text
       FROM finance_obligations o LEFT JOIN charge_categories c ON c.id = o.category_id
      WHERE o.obligation_type = 'charge' AND o.student_id = ANY($1::text[])
      ORDER BY o.student_id, o.created_at`,
    [['R119', 'R273', 'R437']],
  );
  const sample = await pool.query(
    `SELECT o.id, o.student_id, c.name AS category, o.description, o.amount, o.service_month::text, o.due_date::text,
            o.legacy_source, o.idempotency_key, o.created_by::text, o.approval_status
       FROM finance_obligations o LEFT JOIN charge_categories c ON c.id = o.category_id
      WHERE o.legacy_source = 'alumni-exit-charges-workbook-2026-12-10' LIMIT 5`,
  );
  console.log(JSON.stringify({ categories: categories.rows, existing: existing.rows, sample: sample.rows }, null, 2));
} finally {
  await pool.end();
}
