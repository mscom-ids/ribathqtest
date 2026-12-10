import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dotenv = require('D:/NewRQP/backend/node_modules/dotenv');
const { Pool } = require('D:/NewRQP/backend/node_modules/pg');
dotenv.config({ path: 'D:/NewRQP/backend/.env' });
const pool = new Pool({ connectionString: process.env.DATABASE_URL.replace(':5432/', ':6543/'), ssl: { rejectUnauthorized: false }, max: 1 });
try {
  const obligations = await pool.query(
    `SELECT o.id, o.obligation_type, c.name AS category, o.description, o.amount, o.paid_amount, o.balance,
            o.service_month::text, o.due_date::text, o.status, o.legacy_source
       FROM finance_obligations o LEFT JOIN charge_categories c ON c.id = o.category_id
      WHERE o.student_id = 'R394' AND o.voided_at IS NULL
      ORDER BY o.service_month, o.obligation_type, o.created_at`,
  );
  const payments = await pool.query(
    `SELECT p.id, p.amount, p.allocated_amount, p.unapplied_amount, p.date::text, p.receipt_number,
            p.written_receipt_number, p.fee_receipt_number, p.notes, p.status
       FROM finance_payments p
      WHERE p.student_id = 'R394'
      ORDER BY p.date, p.created_at`,
  );
  const allocations = await pool.query(
    `SELECT a.payment_id, a.obligation_id, a.amount
       FROM finance_payment_allocations a
       JOIN finance_payments p ON p.id = a.payment_id
      WHERE p.student_id = 'R394'
      ORDER BY a.payment_id`,
  );
  console.log(JSON.stringify({ obligations: obligations.rows, payments: payments.rows, allocations: allocations.rows }, null, 2));
} finally {
  await pool.end();
}
