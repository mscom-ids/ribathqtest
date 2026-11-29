const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
require('../backend/node_modules/dotenv').config({path:'.env.local',quiet:true});
const {Pool}=require('../backend/node_modules/pg');
const pool=new Pool({connectionString:process.env.POSTGRES_URL||process.env.DATABASE_URL,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:15000});
const examId='0d268d5b-29ea-43e1-9ddb-6334f4750df1';
(async()=>{const c=await pool.connect();try{await c.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
const exam=(await c.query('SELECT id,title,portal_slug FROM exams WHERE id=$1',[examId])).rows[0];assert.equal(exam.portal_slug,'half-yearly-hifz-nov26');
const rows=(await c.query(`SELECT a.student_id,a.student_name,a.standard,c.code AS center,a.serial_no,s.id AS subject_id,s.name AS subject,s.max_marks,s.result_group,s.result_group_min_marks,s.result_component_min_marks,v.total,v.status,r.marks_obtained AS published_total
 FROM exam_portal_allocations a JOIN exam_portal_centers c ON c.id=a.center_id
 JOIN exam_subjects s ON s.exam_id=a.exam_id AND s.standard=a.standard AND s.question_count IS NOT NULL
 LEFT JOIN exam_portal_valuations v ON v.exam_id=a.exam_id AND v.student_id=a.student_id AND v.subject_id=s.id
 LEFT JOIN exam_results r ON r.exam_id=a.exam_id AND r.student_id=a.student_id AND r.subject_id=s.id
 WHERE a.exam_id=$1 ORDER BY c.code,a.serial_no,s.created_at`,[examId])).rows;
const students=new Map();for(const row of rows){const normalized=row.subject.toLowerCase().replace(/[^a-z]/g,'');const key=normalized==='hifzvaluation'?'evaluation':normalized==='hifzportion'?'portion':['hfzmurajaa','hifzmurajaa'].includes(normalized)?'murajaa':null;if(!key)continue;
if(!students.has(row.student_id))students.set(row.student_id,{id:row.student_id,name:row.student_name,standard:row.standard,center:row.center,marks:{},statuses:{}});
const student=students.get(row.student_id);assert(!(key in student.marks),'Duplicate subject');const value=row.status==='submitted'&&row.total!=null?Number(row.total):null;assert(value===null||(value>=0&&value<=Number(row.max_marks)));
if(value!==null)assert.equal(Number(row.published_total),value,'Published total mismatch');student.marks[key]=value;student.statuses[key]=row.status||'pending';
if(key==='evaluation')assert.equal(Number(row.result_component_min_marks),24);assert.equal(Number(row.result_group_min_marks),35);
}
await c.query('COMMIT');const output={exam,exportedAt:new Date().toISOString(),source:'https://ribathulquran.in/admin/hifz/exams/'+examId+'/portal',students:[...students.values()]};
for(const s of output.students)assert.deepEqual(Object.keys(s.marks).sort(),['evaluation','murajaa','portion']);
const dir=path.resolve('tmp/hifz-workbook-20261127');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'source.json'),JSON.stringify(output,null,2));console.log(JSON.stringify({students:output.students.length,incomplete:output.students.filter(s=>Object.values(s.marks).some(v=>v===null)).map(s=>s.id),rows:rows.length,path:path.join(dir,'source.json')}));
}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>pool.end());
