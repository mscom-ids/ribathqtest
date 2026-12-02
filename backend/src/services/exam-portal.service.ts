import * as XLSX from 'xlsx';
import type { PoolClient } from 'pg';

export class PortalError extends Error {
    constructor(message: string, public status = 400, public details?: unknown) { super(message); }
}

export type ResultGroupInput = {
    result_group: string | null;
    result_group_min_marks: number | null;
    result_component_min_marks: number | null;
};

/** Parse and validate optional combined result-group thresholds for a subject. */
export function parseResultGroupInput(
    body: { result_group?: unknown; result_group_min_marks?: unknown; result_component_min_marks?: unknown },
    maxMarks: number,
): ResultGroupInput {
    const rawGroup = typeof body.result_group === 'string' ? body.result_group.trim() : '';
    const hasGroupMin = body.result_group_min_marks !== undefined && body.result_group_min_marks !== null && String(body.result_group_min_marks).trim() !== '';
    const hasComponentMin = body.result_component_min_marks !== undefined && body.result_component_min_marks !== null && String(body.result_component_min_marks).trim() !== '';

    if (!rawGroup) {
        if (hasGroupMin || hasComponentMin) {
            throw new PortalError('Enter a result group name before setting a group pass mark or component minimum.');
        }
        return { result_group: null, result_group_min_marks: null, result_component_min_marks: null };
    }
    if (rawGroup.length > 120) {
        throw new PortalError('Result group name must be 120 characters or fewer.');
    }
    if (!hasGroupMin) {
        throw new PortalError('Enter a group pass mark for this result group.');
    }
    const groupMin = Number(body.result_group_min_marks);
    if (!Number.isFinite(groupMin) || groupMin < 0) {
        throw new PortalError('Group pass mark must be a non-negative number.');
    }
    let componentMin: number | null = null;
    if (hasComponentMin) {
        componentMin = Number(body.result_component_min_marks);
        if (!Number.isFinite(componentMin) || componentMin < 0 || componentMin > maxMarks) {
            throw new PortalError(`Component minimum must be between 0 and ${maxMarks}.`);
        }
    }
    return {
        result_group: rawGroup,
        result_group_min_marks: groupMin,
        result_component_min_marks: componentMin,
    };
}
type SetupCenter = { id: string; code: string; examiner_name: string; has_passcode: boolean };
type SetupStudent = { center_id: string; standard: string };
type SetupSubject = { standard: string | null; question_count: number | null; question_max: number | null; max_marks: number | string };
export type PortalSetupIssue = {
    type: 'students' | 'examiner_name' | 'passcode' | 'subjects';
    message: string;
    center_id?: string;
    center_code?: string;
    standard?: string;
};
export type PortalReadiness = { ready: boolean; student_count: number; issues: PortalSetupIssue[] };

/** Informational setup status. Portal access can be opened independently. */
export function getPortalReadiness(centers: SetupCenter[], students: SetupStudent[], subjects: SetupSubject[]): PortalReadiness {
    const issues: PortalSetupIssue[] = [];
    if (!students.length) issues.push({ type: 'students', message: 'Import the student allocation.' });
    const occupied = new Set(students.map(student => student.center_id));
    for (const center of [...centers].sort((a, b) => a.code.localeCompare(b.code))) {
        if (!occupied.has(center.id)) continue;
        if (!center.examiner_name.trim()) issues.push({ type: 'examiner_name', center_id: center.id, center_code: center.code, message: `Center ${center.code}: save an examiner name.` });
        if (!center.has_passcode) issues.push({ type: 'passcode', center_id: center.id, center_code: center.code, message: `Center ${center.code}: generate a passcode.` });
    }
    const configuredStandards = new Set(subjects.filter(subject =>
        Number.isInteger(subject.question_count) && Number(subject.question_count) >= 1 && Number(subject.question_count) <= 50 &&
        Number.isInteger(subject.question_max) && Number(subject.question_max) >= 1 && Number(subject.question_max) <= 100 &&
        Number(subject.max_marks) === Number(subject.question_count) * Number(subject.question_max)
    ).map(subject => subject.standard));
    for (const standard of [...new Set(students.map(student => student.standard))].sort()) {
        if (!configuredStandards.has(standard)) issues.push({ type: 'subjects', standard, message: `${standard}: configure a subject with questions and marks.` });
    }
    return { ready: issues.length === 0, student_count: students.length, issues };
}

export type Allocation = { code: string; serial_no: number; admission_no: string; name: string; standard: string };
export const portalSlug = (title: string, suffix: string) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 62) || 'exam'}-${suffix.slice(0, 8)}`;

export function validateAllocation(rows: Allocation[]) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 3000) throw new PortalError('Provide 1–3000 allocated students.');
    const ids = new Set<string>(); const serials = new Set<string>();
    for (const row of rows) {
        if (!/^[A-Z0-9-]{1,12}$/.test(row.code) || !/^[A-Z0-9-]{2,32}$/i.test(row.admission_no) || !row.name || !row.standard || !Number.isInteger(row.serial_no) || row.serial_no < 1) throw new PortalError('Every row needs a center, serial number, admission number, name and standard.');
        if (ids.has(row.admission_no.toUpperCase())) throw new PortalError(`Duplicate admission number: ${row.admission_no}`);
        if (serials.has(`${row.code}:${row.serial_no}`)) throw new PortalError(`Duplicate serial number in center ${row.code}`);
        ids.add(row.admission_no.toUpperCase()); serials.add(`${row.code}:${row.serial_no}`);
    }
    for (const code of new Set(rows.map(r => r.code))) {
        const serial = rows.filter(r => r.code === code).map(r => r.serial_no).sort((a, b) => a - b);
        if (serial.some((n, i) => n !== i + 1)) throw new PortalError(`Serial numbers in center ${code} must restart at 1 without gaps.`);
    }
    return rows;
}

export function parseAllocationWorkbook(buffer: Buffer): Allocation[] {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const rows: Allocation[] = [];
    for (const sheetName of workbook.SheetNames) {
        const match = /^Exam Center ([A-Z0-9-]{1,12})$/i.exec(sheetName.trim());
        if (!match) continue;
        const values = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, defval: '' });
        for (const value of values) {
            const serial = Number(value[0]);
            const admission_no = String(value[1] || '').trim().toUpperCase();
            if (!Number.isInteger(serial) || serial < 1) continue;
            if (!/^[A-Z0-9-]{2,32}$/.test(admission_no)) {
                throw new PortalError(`Missing or invalid admission number at serial ${serial} in ${sheetName}.`);
            }
            rows.push({ code: match[1].toUpperCase(), serial_no: serial, admission_no, name: String(value[2] || '').trim(), standard: String(value[3] || '').trim() });
        }
    }
    return validateAllocation(rows);
}

export function validateMarks(marks: unknown, count: number, max: number, submit: boolean) {
    if (!Array.isArray(marks) || marks.length !== count) throw new PortalError(`Enter exactly ${count} question marks.`);
    const values = marks.map(value => {
        if (value === null || value === '') return null;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) throw new PortalError(`Each mark must be a number between 0 and ${max}. Decimal marks are allowed.`);
        return value;
    });
    if (submit && values.some(v => v === null)) throw new PortalError('Enter every question mark before final submission.');
    return { marks: values, total: values.every(v => v === null) ? null : Number(values.reduce<number>((sum, value) => sum + (value ?? 0), 0).toFixed(10)) };
}

export async function verifyAllocationStudents(client: Pick<PoolClient, 'query'>, rows: Allocation[]) {
    validateAllocation(rows);
    const result = await client.query('SELECT adm_no,name,status FROM students WHERE adm_no=ANY($1::text[])', [rows.map(r => r.admission_no)]);
    const byAdmNo = new Map<string, { adm_no: string; name: string; status: string }>();
    for (const row of result.rows) byAdmNo.set(row.adm_no, row);
    const missing = rows.filter(r => !byAdmNo.has(r.admission_no));
    if (missing.length) throw new PortalError(`Admission numbers not found: ${missing.map(r => r.admission_no).join(', ')}`);
    const inactive = rows.filter(r => {
        const student = byAdmNo.get(r.admission_no);
        return student?.status && student.status !== 'active';
    });
    if (inactive.length) throw new PortalError(`Inactive students cannot be imported: ${inactive.map(r => r.admission_no).join(', ')}`);
    const centerCounts = new Map<string, number>();
    const nameDifferences: string[] = [];
    for (const row of rows) {
        centerCounts.set(row.code, (centerCounts.get(row.code) || 0) + 1);
        const student = byAdmNo.get(row.admission_no)!;
        if (student.name.trim().toLowerCase() !== row.name.toLowerCase()) nameDifferences.push(row.admission_no);
    }
    return {
        total: rows.length,
        unique: byAdmNo.size,
        centers: [...centerCounts.entries()].map(([code, count]) => ({ code, count })),
        name_differences: nameDifferences,
    };
}

export async function importAllocation(client: PoolClient, examId: string, rows: Allocation[], actor: string) {
    const summary = await verifyAllocationStudents(client, rows);
    const existing = await client.query('SELECT 1 FROM exam_portal_allocations WHERE exam_id=$1 LIMIT 1', [examId]);
    if (existing.rows.length) throw new PortalError('This exam already has a roster. Move students individually to preserve marks.', 409);
    const centerCodes = [...new Set(rows.map(r => r.code))];
    const insertedCenters = await client.query(
        `INSERT INTO exam_portal_centers(exam_id,code,name)
         SELECT $1, t.code, 'Exam Center ' || t.code
         FROM unnest($2::text[]) AS t(code)
         RETURNING id, code`,
        [examId, centerCodes]
    );
    const centerIdByCode = new Map<string, string>(insertedCenters.rows.map(row => [row.code, row.id]));
    await client.query(
        `INSERT INTO exam_portal_allocations(exam_id,student_id,center_id,serial_no,student_name,standard)
         SELECT $1, t.student_id, t.center_id, t.serial_no, t.student_name, t.standard
         FROM unnest($2::text[], $3::uuid[], $4::integer[], $5::text[], $6::text[])
         AS t(student_id, center_id, serial_no, student_name, standard)`,
        [
            examId,
            rows.map(r => r.admission_no),
            rows.map(r => centerIdByCode.get(r.code)!),
            rows.map(r => r.serial_no),
            rows.map(r => r.name),
            rows.map(r => r.standard),
        ]
    );
    const standards = [...new Set(rows.map(r => r.standard))];
    const existingSubjects = await client.query('SELECT DISTINCT standard FROM exam_subjects WHERE exam_id=$1 AND standard=ANY($2::text[])', [examId, standards]);
    const configuredStandards = new Set(existingSubjects.rows.map(row => row.standard));
    const missingStandards = standards.filter(standard => !configuredStandards.has(standard));
    if (missingStandards.length) {
        await client.query(
            `INSERT INTO exam_subjects(exam_id,name,standard,max_marks,min_marks,question_count,question_max)
             SELECT $1, 'Hifz Valuation', t.standard, 100, 40, 10, 10
             FROM unnest($2::text[]) AS t(standard)`,
            [examId, missingStandards]
        );
    }
    await client.query("INSERT INTO exam_portal_audit(exam_id,actor,action,details) VALUES($1,$2,'import',$3)", [examId, actor, JSON.stringify(summary)]);
    return summary;
}
