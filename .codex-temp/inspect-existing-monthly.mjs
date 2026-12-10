import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dotenv = require('D:/NewRQP/backend/node_modules/dotenv');
const { Pool } = require('D:/NewRQP/backend/node_modules/pg');
dotenv.config({ path: 'D:/NewRQP/backend/.env' });
const pool = new Pool({ connectionString: process.env.DATABASE_URL.replace(':5432/', ':6543/'), ssl: { rejectUnauthorized: false }, max: 1 });
try {
  const result = await pool.query(
    `SELECT id, student_id, obligation_type, description, amount, paid_amount, balance,
            service_month::text, due_date::text, status, allocation_priority, fee_schedule_id,
            fee_agreement_id, legacy_source, idempotency_key, created_by::text,
            requires_approval, approval_status, approved_at, approved_by::text
       FROM finance_obligations
      WHERE legacy_source LIKE 'alumni-ledger-image-import%'
      ORDER BY created_at DESC LIMIT 3`,
  );
  console.log(JSON.stringify(result.rows, null, 2));
} finally {
  await pool.end();
}
