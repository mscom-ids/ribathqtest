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
const source = 'alumni-exit-charges-workbook-2026-12-10';
const batchId = 'alumni-exit-charges-workbook-resolved-2026-12-10';
const entries = [
  ['R119', '2026-03-01', 'Laundry', 70],
  ['R119', '2026-03-01', 'Store', 44],
  ['R273', '2026-05-31', 'Laundry', 1015],
  ['R273', '2026-05-31', 'Medical Charges', 8272],
  ['R273', '2026-05-31', 'Store', 1067],
  ['R273', '2026-05-31', 'School Text Part 1 / Hifz Exam Fee', 122],
  ['R273', '2026-05-31', 'School Items / Hifz Exam Fee', 68],
  ['R273', '2026-05-31', 'Meelad Rally', 300],
  ['R273', '2026-05-31', 'Madrasa Books', 340],
  ['R437', '2026-07-22', 'Medical Charges', 370],
  ['R437', '2026-07-22', 'Store', 31],
];
const total = entries.reduce((sum, [, , , amount]) => sum + amount, 0);

const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('finance-alumni-exit-charges-resolved'))`);

  const admissions = [...new Set(entries.map(([studentId]) => studentId))];
  const students = await client.query(
    `SELECT adm_no, status FROM students WHERE adm_no = ANY($1::text[]) FOR UPDATE`,
    [admissions],
  );
  if (students.rows.length !== admissions.length) {
    throw new Error(`Student validation failed: expected ${admissions.length}, found ${students.rows.length}.`);
  }

  const categoryNames = [...new Set(entries.map(([, , category]) => category))];
  const categories = await client.query(
    `SELECT id, name, allocation_priority
       FROM charge_categories
      WHERE name = ANY($1::text[]) AND is_active = true`,
    [categoryNames],
  );
  if (categories.rows.length !== categoryNames.length) {
    throw new Error('One or more requested charge categories are missing or inactive.');
  }
  const categoryMap = new Map(categories.rows.map(row => [row.name, row]));

  const keys = entries.map(([studentId, , category]) => `alumni-exit-charge-v1:${studentId}:${category}`);
  const existing = await client.query(
    `SELECT id, idempotency_key FROM finance_obligations WHERE idempotency_key = ANY($1::text[]) FOR UPDATE`,
    [keys],
  );
  if (existing.rows.length) {
    throw new Error(`Refusing to duplicate ${existing.rows.length} existing charge record(s).`);
  }

  const inserted = [];
  for (const [studentId, chargeDate, categoryName, amount] of entries) {
    const category = categoryMap.get(categoryName);
    const idempotencyKey = `alumni-exit-charge-v1:${studentId}:${categoryName}`;
    const result = await client.query(
      `INSERT INTO finance_obligations
          (student_id, obligation_type, category_id, description, amount, paid_amount, balance,
           service_month, due_date, status, allocation_priority, legacy_source, idempotency_key,
           created_by, requires_approval, approval_status, approved_at, approved_by)
       VALUES ($1, 'charge', $2, $3, $4, 0, $4,
               date_trunc('month', $5::date)::date, $5::date, 'open', $6, $7, $8,
               $9, false, 'approved', NOW(), $9)
       RETURNING id, student_id, amount, service_month::text, due_date::text`,
      [
        studentId,
        category.id,
        `Alumni charge - ${categoryName}`,
        amount,
        chargeDate,
        Number(category.allocation_priority ?? 100),
        source,
        idempotencyKey,
        actorId,
      ],
    );
    inserted.push({ ...result.rows[0], category: categoryName });
  }

  await client.query(
    `INSERT INTO finance_audit_events
        (actor_id, action, entity_type, entity_id, student_id, metadata)
     VALUES ($1, 'alumni_exit_charges_imported', 'batch', $2, NULL, $3::jsonb)`,
    [actorId, batchId, JSON.stringify({
      source,
      admissions,
      inserted_count: inserted.length,
      total_amount: total,
      dates: { R119: '2026-03-01', R273: '2026-05-31', R437: '2026-07-22' },
      resolved_no_exit_date: admissions,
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
