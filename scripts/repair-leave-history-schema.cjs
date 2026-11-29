// Apply the missing optional column only. No student or movement data is written.
// Inspect by default; --apply runs the idempotent schema repair in a transaction.
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('../backend/node_modules/dotenv').config({path:'.env.local',quiet:true});
const {Pool}=require('../backend/node_modules/pg');
const url=process.env.POSTGRES_URL||process.env.DATABASE_URL;
const pool=new Pool({connectionString:url,ssl:['localhost','127.0.0.1','::1'].includes(new URL(url).hostname)?false:{rejectUnauthorized:false},connectionTimeoutMillis:15000});
(async()=>{const client=await pool.connect();try{
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SET LOCAL statement_timeout='15s'");
    const column=(await client.query("SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='student_leaves' AND column_name='actual_exit_datetime'")).rows[0];
    if(column)assert.equal(column.data_type,'timestamp with time zone');
    const counts=async()=> (await client.query('SELECT (SELECT COUNT(*)::int FROM student_leaves) AS leaves,(SELECT COUNT(*)::int FROM student_movements) AS movements')).rows[0];
    const before=await counts();console.log(JSON.stringify({column_present:!!column,...before}));
    if(!process.argv.includes('--apply')){await client.query('ROLLBACK');return;}
    await client.query(fs.readFileSync('supabase/migrations/20261129000000_restore_leave_actual_exit_datetime.sql','utf8'));
    assert.deepEqual(await counts(),before,'Record counts must remain unchanged');
    assert.equal((await client.query("SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='student_leaves' AND column_name='actual_exit_datetime'")).rows[0].data_type,'timestamp with time zone');
    await client.query('COMMIT');console.log('Verified and committed missing-column repair. All leaves and movements preserved.');
}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}})().catch(error=>{console.error({code:error.code,message:error.message});process.exitCode=1;}).finally(()=>pool.end());
