import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dotenv = require('D:/NewRQP/backend/node_modules/dotenv');
const { Pool } = require('D:/NewRQP/backend/node_modules/pg');
dotenv.config({ path: 'D:/NewRQP/backend/.env' });
const pool = new Pool({ connectionString: process.env.DATABASE_URL.replace(':5432/', ':6543/'), ssl: { rejectUnauthorized: false }, max: 1 });
const latest = ['R343','R344','R348','R353','R378','R394'];
const noExitCharges = ['R119','R273','R437'];
try {
  const all = await pool.query(
    `SELECT COUNT(*)::int AS rows, COALESCE(SUM(o.balance),0)::numeric AS pending
       FROM finance_obligations o JOIN students s ON s.adm_no = o.student_id
      WHERE s.status IN ('completed','dropout') AND o.status IN ('open','partial') AND o.voided_at IS NULL`,
  );
  const sources = await pool.query(
    `SELECT legacy_source, obligation_type, COUNT(*)::int AS rows,
            COALESCE(SUM(balance),0)::numeric AS pending
       FROM finance_obligations
      WHERE legacy_source IS NOT NULL
      GROUP BY legacy_source, obligation_type ORDER BY legacy_source, obligation_type`,
  );
  const latestRows = await pool.query(
    `SELECT student_id AS adm_no, obligation_type, COUNT(*)::int AS rows,
            COALESCE(SUM(balance),0)::numeric AS pending
       FROM finance_obligations
      WHERE student_id = ANY($1::text[]) AND voided_at IS NULL
      GROUP BY student_id, obligation_type ORDER BY student_id, obligation_type`,
    [latest],
  );
  const noExitRows = await pool.query(
    `SELECT student_id AS adm_no, COUNT(*)::int AS rows,
            COALESCE(SUM(balance),0)::numeric AS pending,
            array_agg(DISTINCT legacy_source) FILTER (WHERE legacy_source IS NOT NULL) AS sources
       FROM finance_obligations
      WHERE student_id = ANY($1::text[]) AND voided_at IS NULL
      GROUP BY student_id ORDER BY student_id`,
    [noExitCharges],
  );
  console.log(JSON.stringify({ all: all.rows[0], sources: sources.rows, latestRows: latestRows.rows, noExitRows: noExitRows.rows }, null, 2));
} finally { await pool.end(); }
