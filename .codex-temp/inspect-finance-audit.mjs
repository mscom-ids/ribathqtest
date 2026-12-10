import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dotenv = require('D:/NewRQP/backend/node_modules/dotenv');
const { Pool } = require('D:/NewRQP/backend/node_modules/pg');
dotenv.config({ path: 'D:/NewRQP/backend/.env' });
const pool = new Pool({ connectionString: process.env.DATABASE_URL.replace(':5432/', ':6543/'), ssl: { rejectUnauthorized: false }, max: 1 });
try {
  const cols = await pool.query(`SELECT column_name, data_type, udt_name, is_nullable FROM information_schema.columns WHERE table_name = 'finance_audit_events' ORDER BY ordinal_position`);
  const recent = await pool.query(`SELECT * FROM finance_audit_events ORDER BY created_at DESC LIMIT 5`);
  console.log(JSON.stringify({ columns: cols.rows, recent: recent.rows }, null, 2));
} finally {
  await pool.end();
}
