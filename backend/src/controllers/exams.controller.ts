import { Request, Response } from 'express';
import { db } from '../config/db';
import { getAcademicYearContext } from '../utils/academic-year';
import { randomUUID } from 'crypto';
import { parseResultGroupInput, PortalError, portalSlug } from '../services/exam-portal.service';

const VALID_DEPARTMENTS: Record<string, 'Hifz' | 'School' | 'Madrassa'> = {
    hifz: 'Hifz',
    school: 'School',
    madrassa: 'Madrassa',
    madrasa: 'Madrassa',
};

const isControllerRole = (req: Request) =>
    String((req as any).user?.role || '').trim().toLowerCase() === 'controller';

async function assertExamAllowedForRole(
    req: Request,
    examId: unknown,
    queryable: { query: (sql: string, params?: any[]) => Promise<any> } = db
) {
    const examResult = await queryable.query('SELECT * FROM exams WHERE id = $1', [examId]);
    if (!examResult.rows.length) {
        throw new PortalError('Exam not found', 404);
    }
    const exam = examResult.rows[0];
    if (isControllerRole(req) && String(exam.department || '').trim().toLowerCase() !== 'school') {
        throw new PortalError('School Controller can only access School exams.', 403);
    }
    return exam;
}

// --- Global Exams ---

export const getExams = async (req: Request, res: Response) => {
    try {
        const { department } = req.query;
        const controllerOnly = isControllerRole(req);
        if (controllerOnly && department && String(department).trim().toLowerCase() !== 'school') {
            return res.status(403).json({ success: false, error: 'School Controller can only view School exams.' });
        }

        let query = 'SELECT * FROM exams';
        const params: any[] = [];
        
        if (controllerOnly) {
            query += ' WHERE LOWER(department::text) = $1';
            params.push('school');
        } else if (department) {
            query += ' WHERE department = $1';
            params.push(department);
        }
        
        query += ' ORDER BY start_date DESC';

        const result = await db.query(query, params);
        res.json({ success: true, exams: result.rows });
    } catch (err) {
        console.error('Error fetching exams:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch exams' });
    }
};

export const createExam = async (req: Request, res: Response) => {
    try {
        const { title, department, type, start_date, end_date, is_active } = req.body;
        const normalizedDept = VALID_DEPARTMENTS[String(department || '').trim().toLowerCase()];
        const normalizedType = type ? VALID_DEPARTMENTS[String(type).trim().toLowerCase()] : normalizedDept;
        if (!String(title || '').trim() || !start_date || (end_date && end_date < start_date)) {
            return res.status(400).json({ success: false, error: 'Provide an exam name and valid dates.' });
        }
        if (!normalizedDept || !normalizedType) {
            return res.status(400).json({ success: false, error: 'Choose a valid department (Hifz, School, or Madrassa).' });
        }
        if (isControllerRole(req) && (normalizedDept !== 'School' || normalizedType !== 'School')) {
            return res.status(403).json({ success: false, error: 'School Controller can only create School exams.' });
        }
        const examId = randomUUID();
        const slug = normalizedDept === 'Hifz' ? portalSlug(title, examId) : null;
        const hasAcademicYearCol = (await db.query(
            `SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'exams' AND column_name = 'academic_year_id'`
        )).rows.length > 0;
        let academicYearId: string | null = null;
        if (hasAcademicYearCol) {
            try {
                academicYearId = (await getAcademicYearContext(db, req.body?.academic_year_id)).academicYearId;
            } catch {
                academicYearId = null;
            }
        }
        const result = hasAcademicYearCol
            ? await db.query(
                `INSERT INTO exams (id, title, department, type, start_date, end_date, is_active, portal_slug, academic_year_id)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
                [examId, title.trim(), normalizedDept, normalizedType, start_date, end_date || null, is_active ?? true, slug, academicYearId]
            )
            : await db.query(
                `INSERT INTO exams (id, title, department, type, start_date, end_date, is_active, portal_slug)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
                [examId, title.trim(), normalizedDept, normalizedType, start_date, end_date || null, is_active ?? true, slug]
            );
        
        res.status(201).json({ success: true, exam: result.rows[0] });
    } catch (err) {
        console.error('Error creating exam:', err);
        res.status(500).json({ success: false, error: 'Failed to create exam' });
    }
};

// --- Single Exam Details ---

export const getExamDetails = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const exam = await assertExamAllowedForRole(req, id);

        const subjectsResult = await db.query('SELECT * FROM exam_subjects WHERE exam_id = $1 ORDER BY created_at', [id]);

        res.json({
            success: true,
            exam,
            subjects: subjectsResult.rows
        });
    } catch (err) {
        if (err instanceof PortalError) {
            return res.status(err.status).json({ success: false, error: err.message });
        }
        console.error('Error fetching exam details:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch exam details' });
    }
};

export const updateExamStatus = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { is_active } = req.body;
        if (typeof is_active !== 'boolean') {
            return res.status(400).json({ success: false, error: 'is_active must be a boolean' });
        }
        await assertExamAllowedForRole(req, id);
        
        const result = await db.query(
            'UPDATE exams SET is_active = $1 WHERE id = $2 RETURNING *',
            [is_active, id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Exam not found' });
        }
        
        res.json({ success: true, exam: result.rows[0] });
    } catch (err) {
        if (err instanceof PortalError) {
            return res.status(err.status).json({ success: false, error: err.message });
        }
        console.error('Error updating exam status:', err);
        res.status(500).json({ success: false, error: 'Failed to update exam status' });
    }
};

export const deleteExam = async (req: Request, res: Response) => {
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const examResult = await client.query('SELECT id, title, department FROM exams WHERE id = $1 FOR UPDATE', [req.params.id]);
        if (examResult.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: 'Exam not found' });
        }
        if (isControllerRole(req) && String(examResult.rows[0].department || '').trim().toLowerCase() !== 'school') {
            await client.query('ROLLBACK');
            return res.status(403).json({ success: false, error: 'School Controller can only delete School exams.' });
        }
        const counts = await client.query(
            `SELECT (SELECT COUNT(*)::int FROM exam_subjects WHERE exam_id = $1) AS subjects,
                    (SELECT COUNT(*)::int FROM exam_results WHERE exam_id = $1) AS results`,
            [req.params.id]
        );
        await client.query('DELETE FROM exams WHERE id = $1', [req.params.id]);
        await client.query('COMMIT');
        res.json({ success: true, deleted: { exam: examResult.rows[0], ...counts.rows[0] } });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error deleting exam:', err);
        res.status(500).json({ success: false, error: 'Failed to permanently delete exam' });
    } finally {
        client.release();
    }
};

// --- Subjects ---

export const addSubject = async (req: Request, res: Response) => {
    try {
        const { id } = req.params; // exam_id
        const { name, max_marks, min_marks, standard } = req.body;
        
        const cleanName = String(name || '').trim();
        const max = Number(max_marks);
        const min = Number(min_marks);
        const cleanStandard = String(standard || '').trim();
        if (!cleanName || !cleanStandard || !Number.isInteger(max) || max <= 0 || !Number.isInteger(min) || min < 0 || min > max) {
            return res.status(400).json({ success: false, error: 'Subject, standard, whole-number maximum marks, and a valid pass mark are required' });
        }
        const groupConfig = parseResultGroupInput(req.body, max);
        await assertExamAllowedForRole(req, id);
        const duplicate = await db.query(
            'SELECT 1 FROM exam_subjects WHERE exam_id = $1 AND LOWER(name) = LOWER($2) AND standard = $3',
            [id, cleanName, cleanStandard]
        );
        if (duplicate.rows.length) {
            return res.status(409).json({ success: false, error: `${cleanName} is already configured for ${cleanStandard}` });
        }
        const cols = await db.query(
            `SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'exam_subjects' AND column_name IN ('result_group', 'result_component_min_marks')`
        );
        const hasGroupCols = cols.rows.some(r => r.column_name === 'result_group');
        const hasComponentCol = cols.rows.some(r => r.column_name === 'result_component_min_marks');
        if (hasGroupCols && groupConfig.result_group) {
            const sibling = await db.query(
                'SELECT result_group_min_marks FROM exam_subjects WHERE exam_id = $1 AND standard = $2 AND result_group = $3 LIMIT 1',
                [id, cleanStandard, groupConfig.result_group]
            );
            if (sibling.rows.length && Number(sibling.rows[0].result_group_min_marks) !== groupConfig.result_group_min_marks) {
                return res.status(400).json({ success: false, error: `Other subjects in "${groupConfig.result_group}" for ${cleanStandard} use group pass mark ${sibling.rows[0].result_group_min_marks}.` });
            }
        }
        const result = hasGroupCols && hasComponentCol
            ? await db.query(
                `INSERT INTO exam_subjects (exam_id, name, max_marks, min_marks, standard, result_group, result_group_min_marks, result_component_min_marks)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
                [id, cleanName, max, min, cleanStandard, groupConfig.result_group, groupConfig.result_group_min_marks, groupConfig.result_component_min_marks]
            )
            : hasGroupCols
            ? await db.query(
                `INSERT INTO exam_subjects (exam_id, name, max_marks, min_marks, standard, result_group, result_group_min_marks)
                 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
                [id, cleanName, max, min, cleanStandard, groupConfig.result_group, groupConfig.result_group_min_marks]
            )
            : await db.query(
                `INSERT INTO exam_subjects (exam_id, name, max_marks, min_marks, standard)
                 VALUES ($1, $2, $3, $4, $5) RETURNING *`,
                [id, cleanName, max, min, cleanStandard]
            );
        
        res.status(201).json({ success: true, subject: result.rows[0] });
    } catch (err) {
        if (err instanceof PortalError) {
            return res.status(err.status).json({ success: false, error: err.message });
        }
        console.error('Error adding subject:', err);
        res.status(500).json({ success: false, error: 'Failed to add subject' });
    }
};

export const deleteSubject = async (req: Request, res: Response) => {
    try {
        const { subject_id } = req.params;
        const existing = await db.query(
            `SELECT es.id, e.department
             FROM exam_subjects es
             JOIN exams e ON e.id = es.exam_id
             WHERE es.id = $1`,
            [subject_id]
        );
        if (!existing.rows.length) {
            return res.status(404).json({ success: false, error: 'Subject not found' });
        }
        if (isControllerRole(req) && String(existing.rows[0].department || '').trim().toLowerCase() !== 'school') {
            return res.status(403).json({ success: false, error: 'School Controller can only manage School exam subjects.' });
        }

        const result = await db.query('DELETE FROM exam_subjects WHERE id = $1 RETURNING id', [subject_id]);
        if (!result.rows.length) {
            return res.status(404).json({ success: false, error: 'Subject not found' });
        }
        
        res.json({ success: true });
    } catch (err) {
        console.error('Error deleting subject:', err);
        res.status(500).json({ success: false, error: 'Failed to delete subject' });
    }
};

// --- Marks / Results ---

export const getExamMarks = async (req: Request, res: Response) => {
    try {
        const { id } = req.params; // exam_id
        const { subject_id } = req.query;
        await assertExamAllowedForRole(req, id);
        
        let query = 'SELECT subject_id, student_id, marks_obtained, remarks, is_absent FROM exam_results WHERE exam_id = $1';
        const params: any[] = [id];
        
        if (subject_id) {
            query += ' AND subject_id = $2';
            params.push(subject_id);
        }
        
        const result = await db.query(query, params);
        res.json({ success: true, marks: result.rows });
    } catch (err) {
        if (err instanceof PortalError) {
            return res.status(err.status).json({ success: false, error: err.message });
        }
        console.error('Error fetching exam marks:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch exam marks' });
    }
};

export const upsertExamMarks = async (req: Request, res: Response) => {
    try {
        const { id } = req.params; // exam_id
        const { updates } = req.body; // Array of marks
        
        if (!Array.isArray(updates) || updates.length === 0) {
            return res.status(400).json({ success: false, error: 'At least one mark update is required' });
        }
        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            // Serialize manual marking with portal submission and administrative changes.
            const examRow = (await client.query('SELECT id, is_active, department FROM exams WHERE id=$1 FOR UPDATE', [id])).rows[0];
            if (!examRow) throw new PortalError('Exam not found', 404);
            if (isControllerRole(req) && String(examRow.department || '').trim().toLowerCase() !== 'school') {
                throw new PortalError('School Controller can only update marks for School exams.', 403);
            }
            if (!examRow.is_active) throw new PortalError('Exam is completed. Reopen the exam before editing marks.', 423);

            const portalRows = await client.query(`SELECT 1 FROM exam_portal_allocations a JOIN exam_subjects s ON s.exam_id=a.exam_id
                WHERE a.exam_id=$1 AND s.question_count IS NOT NULL AND a.student_id=ANY($2::text[]) AND s.id=ANY($3::uuid[]) LIMIT 1`,
                [id, updates.map((u:any)=>u.student_id), updates.map((u:any)=>u.subject_id)]);
            if (portalRows.rows.length) throw new PortalError('Use the examiner portal to enter these question marks. Results appear here after final submission.', 409);

            const subjectIds = [...new Set(updates.map((u: any) => u.subject_id))];
            const subjectResult = await client.query(
                'SELECT id, standard, max_marks FROM exam_subjects WHERE exam_id = $1 AND id = ANY($2::uuid[])',
                [id, subjectIds]
            );
            const subjectMap = new Map(subjectResult.rows.map(row => [row.id, row]));
            if (subjectMap.size !== subjectIds.length) throw new PortalError('One or more subjects do not belong to this exam', 400);

            const academicContext = await getAcademicYearContext(client);
            const studentIds = [...new Set(updates.map((u: any) => String(u.student_id || '').trim()).filter(Boolean))];
            const placementResult = await client.query(
                `SELECT student_id, standard FROM academic_student_placements
                 WHERE academic_year_id = $1 AND status = 'active' AND student_id = ANY($2::text[])`,
                [academicContext.academicYearId, studentIds]
            );
            const activePlacements = new Set(placementResult.rows.map(r => `${r.student_id}::${r.standard}`));

            const toDelete: { studentId: string; subjectId: string }[] = [];
            const toUpsert: { studentId: string; subjectId: string; marks: number; remarks: string | null; isAbsent: boolean }[] = [];
            for (const update of updates) {
                const subject = subjectMap.get(update.subject_id);
                const studentId = String(update.student_id || '').trim();
                if (!studentId || !activePlacements.has(`${studentId}::${subject.standard}`)) {
                    throw new PortalError('Student is not actively placed in the subject standard', 400);
                }
                const shouldClear = update.clear === true || update.marks_obtained === null || update.marks_obtained === '';
                if (shouldClear) {
                    toDelete.push({ studentId, subjectId: update.subject_id });
                    continue;
                }
                const isAbsent = update.is_absent === true;
                const marks = isAbsent ? 0 : Number(update.marks_obtained);
                if (!Number.isFinite(marks) || marks < 0 || marks > Number(subject.max_marks)) {
                    throw new PortalError(`Marks must be between 0 and ${subject.max_marks}`, 400);
                }
                toUpsert.push({
                    studentId,
                    subjectId: update.subject_id,
                    marks,
                    remarks: update.remarks ? String(update.remarks) : null,
                    isAbsent,
                });
            }

            if (toDelete.length) {
                await client.query(
                    `DELETE FROM exam_results er
                     USING unnest($2::text[], $3::uuid[]) AS t(student_id, subject_id)
                     WHERE er.exam_id = $1 AND er.student_id = t.student_id AND er.subject_id = t.subject_id`,
                    [id, toDelete.map(r => r.studentId), toDelete.map(r => r.subjectId)]
                );
            }
            if (toUpsert.length) {
                const graderId = (req as any).user?.profile_id || null;
                await client.query(
                    `INSERT INTO exam_results (exam_id, subject_id, student_id, marks_obtained, remarks, is_absent, grader_id)
                     SELECT $1, t.subject_id, t.student_id, t.marks_obtained, t.remarks, t.is_absent, $7
                     FROM unnest($2::uuid[], $3::text[], $4::numeric[], $5::text[], $6::boolean[]) AS t(subject_id, student_id, marks_obtained, remarks, is_absent)
                     ON CONFLICT (student_id, subject_id)
                     DO UPDATE SET
                        marks_obtained = EXCLUDED.marks_obtained,
                        remarks = EXCLUDED.remarks,
                        is_absent = EXCLUDED.is_absent,
                        grader_id = EXCLUDED.grader_id,
                        updated_at = now()`,
                    [
                        id,
                        toUpsert.map(r => r.subjectId),
                        toUpsert.map(r => r.studentId),
                        toUpsert.map(r => r.marks),
                        toUpsert.map(r => r.remarks),
                        toUpsert.map(r => r.isAbsent),
                        graderId,
                    ]
                );
            }
            
            await client.query('COMMIT');
            res.json({ success: true });
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    } catch (err: any) {
        if (err instanceof PortalError) {
            return res.status(err.status).json({ success: false, error: err.message });
        }
        console.error('Error upserting exam marks:', err);
        res.status(500).json({ success: false, error: 'Failed to save marks' });
    }
};

export const getStudentsForExamMarks = async (req: Request, res: Response) => {
    try {
        const { department, standard } = req.query;
        const controllerOnly = isControllerRole(req);
        if (controllerOnly && department && String(department).trim().toLowerCase() !== 'school') {
            return res.status(403).json({ success: false, error: 'School Controller can only access School exam rosters.' });
        }
        let stdColumn = controllerOnly ? 'school_standard' : 'standard';
        if (!controllerOnly) {
            if (department === 'school') stdColumn = 'school_standard';
            else if (department === 'hifz') stdColumn = 'hifz_standard';
            else if (department === 'madrassa') stdColumn = 'madrassa_standard';
        }

        if (req.query.exam_id) {
            await assertExamAllowedForRole(req, req.query.exam_id);
            const roster = await db.query(
                `SELECT a.student_id AS adm_no, a.student_name AS name, a.standard,
                        EXISTS(SELECT 1 FROM exam_portal_allocations any_alloc WHERE any_alloc.exam_id = $1) AS has_roster
                 FROM exam_portal_allocations a
                 WHERE a.exam_id = $1 AND ($2::text IS NULL OR a.standard = $2)
                 ORDER BY a.student_name`,
                [req.query.exam_id, standard && standard !== 'all' ? standard : null]
            );
            if (roster.rows.length) {
                return res.json({
                    success: true,
                    students: roster.rows.map(({ adm_no, name, standard: rowStd }) => ({
                        adm_no,
                        name,
                        standard: rowStd,
                        [stdColumn]: rowStd,
                    })),
                });
            }
            const hasAny = await db.query('SELECT 1 FROM exam_portal_allocations WHERE exam_id = $1 LIMIT 1', [req.query.exam_id]);
            if (hasAny.rows.length) return res.json({ success: true, students: [] });
        }
        const academicContext = await getAcademicYearContext(db, req.query.academic_year_id);
        
        // Fetch active students based on active year standard placements
        let query = `
            SELECT s.adm_no, s.name, p.standard
            FROM academic_student_placements p
            JOIN students s ON s.adm_no = p.student_id AND s.status = 'active'
            WHERE p.academic_year_id = $1 AND p.status = 'active'
        `;
        const params: any[] = [academicContext.academicYearId];
        let paramCount = 2;
        
        if (standard && standard !== 'all') {
            query += ` AND p.standard = $${paramCount}`;
            params.push(standard);
            paramCount++;
        }
        
        query += ' ORDER BY s.name';
        
        const result = await db.query(query, params);
        
        // Map the placement standard back to the requested stdColumn for frontend compatibility
        const mappedStudents = result.rows.map(row => ({
            adm_no: row.adm_no,
            name: row.name,
            standard: row.standard,
            [stdColumn]: row.standard
        }));
        
        res.json({ success: true, students: mappedStudents });
    } catch (err) {
        if (err instanceof PortalError) {
            return res.status(err.status).json({ success: false, error: err.message });
        }
        console.error('Error fetching students for exams:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch students' });
    }
};
