import { Request, Response } from 'express';
import { db } from '../config/db';
import crypto from 'crypto';
import { getStaffId } from '../utils/staff.utils';
import { cachedResult, invalidateCacheByPrefix, makeCacheKey } from '../utils/server-cache';
import { lockAttendanceSessions } from '../services/attendance-session-lock.service';
import { enqueueMovementNotifications } from '../services/student-movement-notifications.service';
import { notifyParentsLeaveMovement } from '../services/parent-push.service';
import { emitStaffLeaveEvent } from '../services/staff-leave-realtime.service';
import { withInstitutionalExitTiming } from '../utils/institutional-exit-timing';
import {
    CHANGES_REQUESTED_PREFIX,
    TIMES_ADJUSTED_PREFIX,
    formatLeaveRemarksWithTag,
    parseLeaveReviewMetadata,
} from '../utils/leave-review.utils';

const ADMIN_LEAVE_ROLES = ['admin', 'principal', 'vice_principal'];
const MENTOR_ROLES = ['staff', 'usthad', 'mentor'];
let studentCurrentPresenceTableExists: boolean | null = null;

function invalidateLeaveCaches() {
    invalidateCacheByPrefix('leaves:');
    invalidateCacheByPrefix('students:');
    invalidateCacheByPrefix('attendance:');
    invalidateCacheByPrefix('attendance:daily-stats');
    invalidateCacheByPrefix('hifz:monthly');
    invalidateCacheByPrefix('reports:mentors');
    invalidateCacheByPrefix('reports:students');
}

async function hasStudentCurrentPresenceTable() {
    if (studentCurrentPresenceTableExists !== null) return studentCurrentPresenceTableExists;

    const result = await db.query(`SELECT to_regclass('public.student_current_presence') AS table_name`);
    studentCurrentPresenceTableExists = Boolean(result.rows[0]?.table_name);
    return studentCurrentPresenceTableExists;
}

function parseLimitOffset(query: Request['query'], defaultLimit = 100, maxLimit = 500) {
    const rawLimit = Number(query.limit ?? defaultLimit);
    const rawOffset = Number(query.offset ?? 0);
    const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : defaultLimit, 1), maxLimit);
    const offset = Math.max(Number.isFinite(rawOffset) ? rawOffset : 0, 0);
    return { limit, offset };
}

const APP_TIME_ZONE = 'Asia/Kolkata';
const institutionalCancellationPrefix = 'Institutional Leave:';

function institutionalCancellationReason(id: string) {
    return `${institutionalCancellationPrefix}${id}`;
}

function toDateKey(value: string | Date): string {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: APP_TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date(value));
    const part = (type: string) => parts.find(p => p.type === type)?.value;
    return `${part('year')}-${part('month')}-${part('day')}`;
}

function dateKeysBetween(start: string, end: string): string[] {
    const startKey = toDateKey(start);
    const endKey = toDateKey(end);
    const dates: string[] = [];
    const cursor = new Date(`${startKey}T00:00:00.000Z`);
    const last = new Date(`${endKey}T00:00:00.000Z`);

    while (cursor <= last) {
        dates.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return dates;
}

function normalizeScheduleStandard(label: string): string {
    const l = label.trim();
    if (l === 'Hifz Only') return 'Hifz';
    if (l === '+1 (Plus One)') return 'Plus One';
    if (l === '+2 (Plus Two)') return 'Plus Two';
    if (l.endsWith(' Standard')) return l.replace(' Standard', '');
    return l;
}

function parseStandardList(value: any): string[] {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value || '[]');
            return Array.isArray(parsed) ? parsed.map(String) : [];
        } catch {
            return value.split(',').map(item => item.trim()).filter(Boolean);
        }
    }
    return [];
}

function normalizeStandardList(values: any[] = []) {
    return Array.from(new Set(values
        .map(value => normalizeScheduleStandard(String(value || '').trim()))
        .filter(Boolean)));
}

function getDayOfWeek(dateKey: string) {
    return new Date(`${dateKey}T12:00:00.000Z`).getUTCDay();
}

function scheduleDateTime(dateKey: string, timeValue: string) {
    const cleanTime = String(timeValue || '00:00:00').slice(0, 8);
    return new Date(`${dateKey}T${cleanTime}+05:30`);
}

function doRangesOverlap(startA: Date, endA: Date, startB: Date, endB: Date) {
    return startA < endB && endA > startB;
}

export async function applyInstitutionalAttendanceCancellations(client: any, leave: {
    id: string;
    start_datetime: string;
    end_datetime: string;
    target_classes?: any[];
    target_student_ids?: any[];
    is_entire_institution: boolean;
    created_by: string;
}) {
    const dateKeys = dateKeysBetween(leave.start_datetime, leave.end_datetime);
    if (dateKeys.length === 0) return 0;

    const targetClasses = normalizeStandardList(parseStandardList(leave.target_classes));
    const targetStudentIds = Array.from(new Set(parseStandardList(leave.target_student_ids).map(String).filter(Boolean)));
    if (!leave.is_entire_institution && targetClasses.length === 0 && targetStudentIds.length === 0) return 0;

    const schedulesRes = await client.query(
        `SELECT a.id, a.standards, a.day_of_week, a.start_time, a.end_time, a.effective_from, a.effective_until,
                COALESCE((
                    SELECT jsonb_agg(DISTINCT ag.standard)
                    FROM attendance_schedule_groups asg
                    JOIN attendance_groups ag ON ag.id = asg.group_id
                    WHERE asg.schedule_id = a.id
                ), '[]'::jsonb) AS group_standards
         FROM attendance_schedules a
         WHERE (a.is_deleted = false OR a.is_deleted IS NULL)
           AND (a.effective_from IS NULL OR a.effective_from <= $2::date)
           AND (a.effective_until IS NULL OR a.effective_until >= $1::date)`,
        [dateKeys[0], dateKeys[dateKeys.length - 1]]
    );

    const leaveStart = new Date(leave.start_datetime);
    const leaveEnd = new Date(leave.end_datetime);
    const rows: any[] = [];

    for (const dateKey of dateKeys) {
        const dayOfWeek = getDayOfWeek(dateKey);

        for (const schedule of schedulesRes.rows) {
            if (Number(schedule.day_of_week) !== dayOfWeek) continue;

            const scheduleStart = scheduleDateTime(dateKey, schedule.start_time);
            const scheduleEnd = scheduleDateTime(dateKey, schedule.end_time);
            if (!doRangesOverlap(scheduleStart, scheduleEnd, leaveStart, leaveEnd)) continue;

            let cancelledStandards: string[] | null = null;
            let cancelledStudents: string[] = [];
            if (targetStudentIds.length > 0) {
                cancelledStandards = [];
                cancelledStudents = targetStudentIds;
            } else if (!leave.is_entire_institution) {
                const groupStandards = normalizeStandardList(parseStandardList(schedule.group_standards));
                const scheduleStandards = groupStandards.length > 0
                    ? groupStandards
                    : normalizeStandardList(parseStandardList(schedule.standards));
                const affectedStandards = scheduleStandards.length > 0
                    ? targetClasses.filter(standard => scheduleStandards.includes(standard))
                    : targetClasses;

                if (affectedStandards.length === 0) continue;
                cancelledStandards = scheduleStandards.length > 0 && affectedStandards.length === scheduleStandards.length
                    ? null
                    : affectedStandards;
            }

            rows.push({
                schedule_id: schedule.id,
                date: dateKey,
                reason: institutionalCancellationReason(leave.id),
                cancelled_by: leave.created_by,
                cancelled_standards: cancelledStandards,
                cancelled_students: cancelledStudents,
            });
        }
    }

    if (rows.length === 0) return 0;

    await lockAttendanceSessions(
        client,
        rows.map((row: any) => ({ scheduleId: String(row.schedule_id), date: String(row.date) })),
    );

    await client.query(
        `INSERT INTO attendance_cancellations (schedule_id, date, reason, cancelled_by, cancelled_standards, cancelled_students)
         SELECT schedule_id, date, reason, cancelled_by, cancelled_standards, cancelled_students
         FROM jsonb_to_recordset($1::jsonb) AS x(
             schedule_id uuid,
             date date,
             reason text,
             cancelled_by uuid,
             cancelled_standards jsonb,
             cancelled_students jsonb
         )
         ON CONFLICT (schedule_id, date) DO UPDATE SET
             reason = CASE
                 WHEN attendance_cancellations.is_restored = true
                     THEN EXCLUDED.reason
                 WHEN attendance_cancellations.reason LIKE '${institutionalCancellationPrefix}%'
                     THEN EXCLUDED.reason
                 ELSE attendance_cancellations.reason
             END,
             cancelled_by = EXCLUDED.cancelled_by,
             cancelled_standards = CASE
                 WHEN attendance_cancellations.is_restored = true
                     THEN EXCLUDED.cancelled_standards
                 WHEN attendance_cancellations.cancelled_standards IS NULL OR EXCLUDED.cancelled_standards IS NULL
                     THEN NULL
                 ELSE (
                     SELECT jsonb_agg(DISTINCT value)
                     FROM (
                         SELECT jsonb_array_elements_text(attendance_cancellations.cancelled_standards) AS value
                         UNION
                         SELECT jsonb_array_elements_text(EXCLUDED.cancelled_standards) AS value
                     ) merged
                 )
             END,
             cancelled_students = COALESCE((
                 SELECT jsonb_agg(DISTINCT value)
                 FROM (
                     SELECT jsonb_array_elements_text(COALESCE(attendance_cancellations.cancelled_students, '[]'::jsonb)) AS value
                     UNION
                     SELECT jsonb_array_elements_text(COALESCE(EXCLUDED.cancelled_students, '[]'::jsonb)) AS value
                 ) merged_students
             ), '[]'::jsonb),
             is_restored = false`,
        [JSON.stringify(rows)]
    );

    return rows.length;
}

/** =============================
 *  SHARED / HELPERS
 *  ============================= */

// Get eligible students who are currently NOT outside
export const getEligibleStudents = async (req: Request, res: Response) => {
    try {
        const user = (req as any).user;
        let query = `
            SELECT s.adm_no, s.name, s.standard, s.school_standard, s.hifz_standard, s.madrassa_standard,
            (SELECT status FROM student_leaves sl WHERE sl.student_id = s.adm_no ORDER BY sl.created_at DESC LIMIT 1) as current_status
            FROM students s 
            WHERE s.status = 'active'
        `;
        const params: any[] = [];
        let paramCount = 1;

        if (MENTOR_ROLES.includes(user.role)) {
            const staffId = await getStaffId(req);
            if (staffId) {
                query += ` AND (s.hifz_mentor_id = $${paramCount} OR s.school_mentor_id = $${paramCount} OR s.madrasa_mentor_id = $${paramCount})`;
                params.push(staffId);
                paramCount++;
            }
        } else if (user.role === 'parent' || user.role === 'student') {
            const parentRes = await db.query('SELECT parent_id FROM profiles WHERE id = $1', [user.id]);
            if (parentRes.rows.length > 0) {
               query += ` AND s.parent_id = $${paramCount}`;
               params.push(parentRes.rows[0].parent_id);
               paramCount++;
            }
        }

        query += " ORDER BY s.name";

        const result = await db.query(query, params);
        
        const students = result.rows.map(s => ({
            adm_no: s.adm_no,
            name: s.name,
            standard: s.standard || s.school_standard || s.hifz_standard || s.madrassa_standard || "Common",
            is_outside: s.current_status === 'outside'
        }));

        const pendingStaffId = MENTOR_ROLES.includes(user.role) ? await getStaffId(req) : null;
        const pendingCountRes = await db.query(
            pendingStaffId
                ? `SELECT COUNT(*)::int AS count
                   FROM student_leaves sl
                   JOIN students s ON sl.student_id = s.adm_no
                   WHERE sl.status = 'pending'
                     AND sl.leave_type <> 'outdoor'
                     AND sl.institutional_leave_id IS NULL
                     AND s.status = 'active'
                     AND (s.hifz_mentor_id = $1 OR (s.hifz_mentor_id IS NULL AND (s.school_mentor_id = $1 OR s.madrasa_mentor_id = $1)))`
                : `SELECT COUNT(*)::int AS count
                   FROM student_leaves sl
                   JOIN students s ON sl.student_id = s.adm_no
                   WHERE sl.status = 'pending'
                     AND sl.leave_type <> 'outdoor'
                     AND sl.institutional_leave_id IS NULL
                     AND s.status = 'active'`,
            pendingStaffId ? [pendingStaffId] : [],
        );

        res.json({
            success: true,
            students,
            pending_leave_requests_count: Number(pendingCountRes.rows[0]?.count || 0),
        });
    } catch (err) {
        console.error("Error fetching eligible students:", err);
        res.status(500).json({ success: false, error: "Failed to load students" });
    }
};

/** =============================
 *  INSTITUTIONAL LEAVE
 *  ============================= */

export const createInstitutionalLeave = async (req: Request, res: Response) => {
    try {
        const { name, start_datetime, end_datetime, target_classes, target_student_ids, campus_location = 'outside', is_entire_institution, exceptions } = req.body;
        const user = (req as any).user;

        if (new Date(end_datetime) <= new Date(start_datetime)) {
            return res.status(400).json({ success: false, error: 'End datetime must be after start datetime' });
        }
        if (!['inside', 'outside'].includes(campus_location)) {
            return res.status(400).json({ success: false, error: 'Invalid campus location' });
        }
        const targetStudentIds = Array.from(new Set((Array.isArray(target_student_ids) ? target_student_ids : []).map(String).filter(Boolean)));
        if (!is_entire_institution && (!Array.isArray(target_classes) || target_classes.length === 0) && targetStudentIds.length === 0) {
            return res.status(400).json({ success: false, error: 'Select standards or individual students' });
        }

        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            // 1. Create the main record
            const instLeaveRes = await client.query(`
                INSERT INTO institutional_leaves
                    (name, start_datetime, end_datetime, target_classes, target_student_ids, campus_location, is_entire_institution, created_by)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                RETURNING id
            `, [name, start_datetime, end_datetime, JSON.stringify(target_classes || []), JSON.stringify(targetStudentIds), campus_location, is_entire_institution, user.id]);
            const inst_id = instLeaveRes.rows[0].id;

            // 2. Bulk-insert exceptions in ONE round trip (was N+1)
            if (exceptions && exceptions.length > 0) {
                await client.query(
                    `INSERT INTO leave_exceptions (institutional_leave_id, student_id)
                     SELECT $1, sid FROM unnest($2::text[]) AS t(sid)`,
                    [inst_id, exceptions]
                );
            }

            const cancellationCount = await applyInstitutionalAttendanceCancellations(client, {
                id: inst_id,
                start_datetime,
                end_datetime,
                target_classes,
                target_student_ids: targetStudentIds,
                is_entire_institution,
                created_by: user.id,
            });

            await client.query('COMMIT');
            invalidateLeaveCaches();
            res.status(201).json({
                success: true,
                count: 0,
                cancellation_count: cancellationCount,
                institutional_leave_id: inst_id,
            });
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error creating institutional leave:', err);
        res.status(500).json({ success: false, error: 'Failed to create institutional leave' });
    }
};

export const getInstitutionalEligibleStudents = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const user = (req as any).user;

        const leaveRes = await db.query(`SELECT * FROM institutional_leaves WHERE id = $1`, [id]);
        if (leaveRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Institutional leave not found' });
        }

        const leave = leaveRes.rows[0];
        if (leave.campus_location === 'inside') {
            return res.status(400).json({ success: false, error: 'Inside-campus institutional leave does not create student exits' });
        }
        const targetClasses = Array.isArray(leave.target_classes) ? leave.target_classes : [];
        const targetStudentIds = parseStandardList(leave.target_student_ids).map(String);
        const params: any[] = [id];
        let query = `
            SELECT s.adm_no, s.name,
                   COALESCE(s.standard, s.school_standard, s.hifz_standard, s.madrassa_standard, 'Common') as standard,
                   EXISTS (
                       SELECT 1 FROM student_leaves sl
                       WHERE sl.student_id = s.adm_no AND sl.status = 'outside'
                   ) as is_outside,
                   EXISTS (
                       SELECT 1 FROM student_leaves sl
                       WHERE sl.student_id = s.adm_no AND sl.institutional_leave_id = $1
                   ) as has_institutional_record
            FROM students s
            WHERE s.status = 'active'
              AND NOT EXISTS (
                  SELECT 1 FROM leave_exceptions le
                  WHERE le.institutional_leave_id = $1 AND le.student_id = s.adm_no
              )
        `;

        if (targetStudentIds.length > 0) {
            params.push(targetStudentIds);
            query += ` AND s.adm_no = ANY($${params.length}::text[])`;
        } else if (!leave.is_entire_institution) {
            params.push(targetClasses);
            query += ` AND (
                s.standard = ANY($2::text[])
                OR s.school_standard = ANY($2::text[])
                OR s.hifz_standard = ANY($2::text[])
                OR s.madrassa_standard = ANY($2::text[])
            )`;
        }

        if (MENTOR_ROLES.includes(user.role)) {
            const staffId = await getStaffId(req);
            if (!staffId) {
                return res.status(403).json({ success: false, error: 'Staff profile not found' });
            }
            const idx = params.length + 1;
            query += ` AND (s.hifz_mentor_id = $${idx} OR s.school_mentor_id = $${idx} OR s.madrasa_mentor_id = $${idx})`;
            params.push(staffId);
        }

        query += ` ORDER BY s.name`;
        const result = await db.query(query, params);
        res.json({ success: true, students: result.rows });
    } catch (err) {
        console.error('Error fetching institutional eligible students:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch students' });
    }
};

export const markInstitutionalExit = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { student_id, student_ids, exit_datetime, companion_name, companion_relationship } = req.body;
        const user = (req as any).user;
        const requestedIds = Array.isArray(student_ids) ? student_ids : (student_id ? [student_id] : []);

        if (requestedIds.length === 0) {
            return res.status(400).json({ success: false, error: 'Select at least one student' });
        }
        if (!exit_datetime) {
            return res.status(400).json({ success: false, error: 'Exit time is required' });
        }
        if (!companion_name?.trim() || !companion_relationship?.trim()) {
            return res.status(400).json({ success: false, error: 'Going with and relationship are required' });
        }

        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            const leaveRes = await client.query(`SELECT * FROM institutional_leaves WHERE id = $1 FOR UPDATE`, [id]);
            if (leaveRes.rows.length === 0) {
                throw new Error('Institutional leave not found');
            }

            const inst = leaveRes.rows[0];
            if (inst.campus_location === 'inside') {
                throw new Error('Inside-campus institutional leave does not create student exits');
            }
            const exitTime = new Date(exit_datetime);
            if (Number.isNaN(exitTime.getTime())) {
                throw new Error('A valid exit time is required');
            }
            // Early departures are recorded against this leave, retaining the
            // institutional start as the scheduled time for exit-status reporting.
            if (exitTime > new Date(inst.end_datetime)) {
                throw new Error('Exit time cannot be after the institutional leave end time');
            }

            const targetClasses = Array.isArray(inst.target_classes) ? inst.target_classes : [];
            const targetStudentIds = parseStandardList(inst.target_student_ids).map(String);
            const params: any[] = [requestedIds, id];
            let studentQuery = `
                SELECT s.adm_no
                FROM students s
                WHERE s.status = 'active'
                  AND s.adm_no = ANY($1::text[])
                  AND NOT EXISTS (
                      SELECT 1 FROM leave_exceptions le
                      WHERE le.institutional_leave_id = $2 AND le.student_id = s.adm_no
                  )
            `;

            if (targetStudentIds.length > 0) {
                params.push(targetStudentIds);
                studentQuery += ` AND s.adm_no = ANY($${params.length}::text[])`;
            } else if (!inst.is_entire_institution) {
                params.push(targetClasses);
                studentQuery += ` AND (
                    s.standard = ANY($3::text[])
                    OR s.school_standard = ANY($3::text[])
                    OR s.hifz_standard = ANY($3::text[])
                    OR s.madrassa_standard = ANY($3::text[])
                )`;
            }

            if (MENTOR_ROLES.includes(user.role)) {
                const staffId = await getStaffId(req);
                if (!staffId) {
                    await client.query('ROLLBACK');
                    return res.status(403).json({ success: false, error: 'Staff profile not found' });
                }
                const idx = params.length + 1;
                studentQuery += ` AND (s.hifz_mentor_id = $${idx} OR s.school_mentor_id = $${idx} OR s.madrasa_mentor_id = $${idx})`;
                params.push(staffId);
            }

            const studentsRes = await client.query(studentQuery, params);
            const allowedIds = studentsRes.rows.map((r: any) => r.adm_no);
            if (allowedIds.length !== requestedIds.length) {
                throw new Error('One or more selected students are not eligible for this institutional leave');
            }

            const openCheck = await client.query(
                `SELECT student_id FROM student_leaves WHERE student_id = ANY($1::text[]) AND status = 'outside'`,
                [allowedIds]
            );
            if (openCheck.rows.length > 0) {
                throw new Error('One or more selected students are already outside campus');
            }

            const existingCheck = await client.query(
                `SELECT student_id FROM student_leaves WHERE student_id = ANY($1::text[]) AND institutional_leave_id = $2`,
                [allowedIds, id]
            );
            if (existingCheck.rows.length > 0) {
                throw new Error('Exit has already been recorded for one or more selected students');
            }

            const slBulk = await client.query(
                `INSERT INTO student_leaves
                     (student_id, institutional_leave_id, leave_type, start_datetime, end_datetime, reason, reason_category,
                      companion_name, companion_relationship, status, created_by)
                 SELECT sid, $2, 'institutional', $3, $4, $5, 'Institutional Leave', $6, $7, 'outside', $8
                 FROM unnest($1::text[]) AS t(sid)
                 RETURNING id, student_id`,
                [allowedIds, id, exit_datetime, inst.end_datetime, inst.name, companion_name.trim(), companion_relationship.trim(), user.id]
            );

            const movementStudentIds = slBulk.rows.map((r: any) => r.student_id);
            const movementLeaveIds = slBulk.rows.map((r: any) => r.id);

            await client.query(
                `INSERT INTO student_movements (student_id, leave_id, direction, timestamp, recorded_by)
                 SELECT sid, lid, 'out', $1, $2
                 FROM unnest($3::text[], $4::uuid[]) AS t(sid, lid)`,
                [exit_datetime, user.id, movementStudentIds, movementLeaveIds]
            );

            await enqueueMovementNotifications(client, movementLeaveIds, 'student_exit', exit_datetime);
            await client.query('COMMIT');
            void notifyParentsLeaveMovement({
                studentIds: movementStudentIds,
                event: 'student_exit',
                leaveType: 'institutional',
                reason: inst.name,
                timestamp: exit_datetime,
            }).catch((err) => console.warn('[FCM] Institutional exit push failed:', err?.message || err));
            invalidateLeaveCaches();
            res.status(201).json({
                success: true,
                count: allowedIds.length,
                exit_status: exitTime < new Date(inst.start_datetime) ? 'early' : 'normal',
            });
        } catch (e: any) {
            await client.query('ROLLBACK');
            res.status(400).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error marking institutional exit:', err);
        res.status(500).json({ success: false, error: 'Failed to mark exit' });
    }
};

export const getInstitutionalLeaves = async (req: Request, res: Response) => {
    try {
        const leaves = await cachedResult('leaves:institutional', 10_000, async () => {
            const query = `
                WITH leave_counts AS (
                    SELECT
                        institutional_leave_id,
                        COUNT(*) as total_students,
                        COUNT(*) FILTER (WHERE status = 'returned') as returned_students
                    FROM student_leaves
                    WHERE institutional_leave_id IS NOT NULL
                    GROUP BY institutional_leave_id
                )
                SELECT
                    il.*,
                    COALESCE(lc.total_students, 0)::text as total_students,
                    COALESCE(lc.returned_students, 0)::text as returned_students
                FROM institutional_leaves il
                LEFT JOIN leave_counts lc ON lc.institutional_leave_id = il.id
                ORDER BY il.created_at DESC
            `;
            const result = await db.query(query);
            return result.rows;
        });

        res.json({ success: true, leaves });
    } catch (err) {
        console.error('Error fetching institutional leaves:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch institutional leaves' });
    }
};

export const getInstitutionalLeaveStudents = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const query = `
            SELECT sl.id as leave_id, sl.student_id, sl.leave_type, sl.status, sl.return_status, sl.actual_return_datetime,
                   sl.start_datetime, sl.actual_exit_datetime, il.start_datetime as scheduled_start_datetime,
                   s.name, COALESCE(s.standard, s.school_standard, s.hifz_standard, 'Common') as standard, s.adm_no
            FROM student_leaves sl
            JOIN students s ON sl.student_id = s.adm_no
            LEFT JOIN institutional_leaves il ON sl.institutional_leave_id = il.id
            WHERE sl.institutional_leave_id = $1
            ORDER BY s.name
        `;
        const result = await db.query(query, [id]);
        res.json({ success: true, students: result.rows.map(withInstitutionalExitTiming) });
    } catch (err) {
        console.error('Error fetching institutional leave students:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch students' });
    }
};

export const deleteInstitutionalLeave = async (req: Request, res: Response) => {
    try {
        const id = String(req.params.id);

        // Start transaction
        const client = await db.getClient();
        try {
            await client.query('BEGIN');
            
            // Delete student_movements associated with the student_leaves of this institutional leave
            await client.query(`
                DELETE FROM student_movements 
                WHERE leave_id IN (SELECT id FROM student_leaves WHERE institutional_leave_id = $1)
            `, [id]);

            // Delete student_leaves
            await client.query('DELETE FROM student_leaves WHERE institutional_leave_id = $1', [id]);

            // Delete exceptions
            await client.query('DELETE FROM leave_exceptions WHERE institutional_leave_id = $1', [id]);

            // Delete attendance cancellations generated directly by this leave.
            const cancellationRows = await client.query(
                'SELECT schedule_id, date::text FROM attendance_cancellations WHERE reason = $1',
                [institutionalCancellationReason(id)],
            );
            await lockAttendanceSessions(
                client,
                cancellationRows.rows.map((row: any) => ({
                    scheduleId: String(row.schedule_id),
                    date: String(row.date).slice(0, 10),
                })),
            );
            await client.query('DELETE FROM attendance_cancellations WHERE reason = $1', [institutionalCancellationReason(id)]);

            // Delete main record
            await client.query('DELETE FROM institutional_leaves WHERE id = $1', [id]);

            await client.query('COMMIT');
            invalidateLeaveCaches();
            res.json({ success: true, message: 'Institutional leave deleted successfully' });
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error deleting institutional leave:', err);
        res.status(500).json({ success: false, error: 'Failed to delete leave' });
    }
};

export const bulkRecordReturn = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { return_datetime, standard, leave_ids } = req.body;
        const user = (req as any).user;

        if (!return_datetime) return res.status(400).json({ success: false, error: "Return time required" });

        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            let studentLeavesQuery = `
                SELECT sl.id, sl.student_id, sl.end_datetime
                FROM student_leaves sl
                JOIN students s ON sl.student_id = s.adm_no
                WHERE sl.institutional_leave_id = $1 AND sl.status = 'outside'
            `;
            const params: any[] = [id];

            if (standard && standard !== "All") {
                const idx = params.length + 1;
                studentLeavesQuery += ` AND s.standard = $${idx}`;
                params.push(standard);
            }

            if (Array.isArray(leave_ids) && leave_ids.length > 0) {
                const idx = params.length + 1;
                studentLeavesQuery += ` AND sl.id = ANY($${idx}::uuid[])`;
                params.push(leave_ids);
            }

            if (MENTOR_ROLES.includes(user.role)) {
                const staffId = await getStaffId(req);
                if (!staffId) {
                    await client.query('ROLLBACK');
                    return res.status(403).json({ success: false, error: 'Staff profile not found' });
                }
                // A linked mentor may record returns across classes.
            }

            const pending = await client.query(studentLeavesQuery, params);

            if (pending.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.json({ success: true, message: "No pending students found to return in this group.", count: 0 });
            }

            // Bulk UPDATE + bulk INSERT (was 2N round trips).
            const leaveIds = pending.rows.map((r: any) => r.id);
            const studentIds = pending.rows.map((r: any) => r.student_id);

            await client.query(
                `UPDATE student_leaves
                 SET status = 'returned',
                     actual_return_datetime = $1,
                     return_status = CASE WHEN end_datetime IS NOT NULL AND $1::timestamptz > end_datetime THEN 'late' ELSE 'normal' END,
                     updated_at = NOW()
                 WHERE id = ANY($2::uuid[])`,
                [return_datetime, leaveIds]
            );

            await client.query(
                `INSERT INTO student_movements (student_id, leave_id, direction, timestamp, is_late, recorded_by)
                 SELECT sid, lid, 'in', $1, $1::timestamptz > end_dt, $2
                 FROM unnest($3::text[], $4::uuid[], $5::timestamptz[]) AS t(sid, lid, end_dt)`,
                [return_datetime, user.id, studentIds, leaveIds, pending.rows.map((r: any) => r.end_datetime)]
            );

            await enqueueMovementNotifications(client, leaveIds, 'student_return', return_datetime);
            await client.query('COMMIT');
            void notifyParentsLeaveMovement({
                studentIds,
                event: 'student_return',
                leaveType: 'institutional',
                timestamp: return_datetime,
            }).catch((err) => console.warn('[FCM] Bulk return push failed:', err?.message || err));
            invalidateLeaveCaches();
            res.json({ success: true, count: pending.rows.length });
        } catch (e: any) {
            await client.query('ROLLBACK');
            res.status(400).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error in bulk return:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};

export const getGroupLeaveStudents = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const user = (req as any).user;
        const params: any[] = [id];
        let query = `
            SELECT sl.id as leave_id, sl.student_id, sl.status, sl.return_status, sl.actual_return_datetime,
                   s.name, COALESCE(s.standard, s.school_standard, s.hifz_standard, 'Common') as standard, s.adm_no
            FROM student_leaves sl
            JOIN students s ON sl.student_id = s.adm_no
            WHERE sl.group_id = $1
        `;

        if (MENTOR_ROLES.includes(user.role)) {
            const staffId = await getStaffId(req);
            if (!staffId) {
                return res.status(403).json({ success: false, error: 'Staff profile not found' });
            }
            // Mentors can select any student in this group for a return.
        }

        query += ` ORDER BY s.name`;
        const result = await db.query(query, params);
        res.json({ success: true, students: result.rows });
    } catch (err) {
        console.error('Error fetching group leave students:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch students' });
    }
};

export const bulkRecordGroupReturn = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { return_datetime, standard, leave_ids } = req.body;
        const user = (req as any).user;

        if (!return_datetime) return res.status(400).json({ success: false, error: "Return time required" });

        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            let studentLeavesQuery = `
                SELECT sl.id, sl.student_id, sl.end_datetime
                FROM student_leaves sl
                JOIN students s ON sl.student_id = s.adm_no
                WHERE sl.group_id = $1 AND sl.status = 'outside'
            `;
            const params: any[] = [id];

            if (standard && standard !== "All") {
                const idx = params.length + 1;
                studentLeavesQuery += ` AND s.standard = $${idx}`;
                params.push(standard);
            }

            if (Array.isArray(leave_ids) && leave_ids.length > 0) {
                const idx = params.length + 1;
                studentLeavesQuery += ` AND sl.id = ANY($${idx}::uuid[])`;
                params.push(leave_ids);
            }

            if (MENTOR_ROLES.includes(user.role)) {
                const staffId = await getStaffId(req);
                if (!staffId) {
                    await client.query('ROLLBACK');
                    return res.status(403).json({ success: false, error: 'Staff profile not found' });
                }
                // A linked mentor may record returns across classes.
            }

            const pending = await client.query(studentLeavesQuery, params);

            if (pending.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.json({ success: true, message: "No pending students found to return in this group.", count: 0 });
            }

            // Bulk UPDATE + bulk INSERT (was 2N round trips).
            const leaveIds = pending.rows.map((r: any) => r.id);
            const studentIds = pending.rows.map((r: any) => r.student_id);

            await client.query(
                `UPDATE student_leaves
                 SET status = 'returned',
                     actual_return_datetime = $1,
                     return_status = CASE WHEN end_datetime IS NOT NULL AND $1::timestamptz > end_datetime THEN 'late' ELSE 'normal' END,
                     updated_at = NOW()
                 WHERE id = ANY($2::uuid[])`,
                [return_datetime, leaveIds]
            );

            await client.query(
                `INSERT INTO student_movements (student_id, leave_id, direction, timestamp, is_late, recorded_by)
                 SELECT sid, lid, 'in', $1, end_dt IS NOT NULL AND $1::timestamptz > end_dt, $2
                 FROM unnest($3::text[], $4::uuid[], $5::timestamptz[]) AS t(sid, lid, end_dt)`,
                [return_datetime, user.id, studentIds, leaveIds, pending.rows.map((r: any) => r.end_datetime)]
            );

            await enqueueMovementNotifications(client, leaveIds, 'student_return', return_datetime);
            await client.query('COMMIT');
            void notifyParentsLeaveMovement({
                studentIds,
                event: 'student_return',
                leaveType: 'institutional',
                timestamp: return_datetime,
            }).catch((err) => console.warn('[FCM] Bulk return push failed:', err?.message || err));
            invalidateLeaveCaches();
            res.json({ success: true, count: pending.rows.length });
        } catch (e: any) {
            await client.query('ROLLBACK');
            res.status(400).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error in bulk group return:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};


/** =============================
 *  OUT/ON CAMPUS LEAVES
 *  ============================= */

export const createPersonalLeave = async (req: Request, res: Response) => {
    try {
        const { student_id, leave_type, start_datetime, end_datetime, reason, reason_category, remarks, companion_name, companion_relationship } = req.body;
        const user = (req as any).user;

        if (!student_id || !leave_type || !start_datetime) {
            return res.status(400).json({ success: false, error: 'Student, leave type, and start datetime are required' });
        }

        if (leave_type === 'out-campus' && !end_datetime) {
            return res.status(400).json({ success: false, error: 'Expected return is required' });
        }

        if (end_datetime && new Date(end_datetime) <= new Date(start_datetime)) {
            return res.status(400).json({ success: false, error: 'End datetime must be after start datetime' });
        }

        if (!['out-campus', 'on-campus', 'outdoor'].includes(leave_type)) {
            return res.status(400).json({ success: false, error: 'Invalid leave type' });
        }

        if (leave_type === 'outdoor' && !ADMIN_LEAVE_ROLES.includes(user.role)) {
            return res.status(403).json({ success: false, error: 'Outdoor movements can only be created by admin users' });
        }

        if (['out-campus', 'outdoor'].includes(leave_type) && (!companion_name?.trim() || !companion_relationship?.trim())) {
            return res.status(400).json({ success: false, error: 'Going with and relationship are required' });
        }

        if (MENTOR_ROLES.includes(user.role)) {
            const staffId = await getStaffId(req);
            if (!staffId) {
                return res.status(403).json({ success: false, error: 'Staff profile not found' });
            }
            const assignedRes = await db.query(
                `SELECT 1 FROM students
                 WHERE adm_no = $1
                   AND (hifz_mentor_id = $2 OR school_mentor_id = $2 OR madrasa_mentor_id = $2)
                 LIMIT 1`,
                [student_id, staffId]
            );
            if (assignedRes.rows.length === 0) {
                return res.status(403).json({ success: false, error: 'Not authorized for this student' });
            }
        }

        const client = await db.getClient();
        try {
            await client.query('BEGIN');
            
            // If the movement takes them outside, they shouldn't already be outside
            if (leave_type === 'out-campus' || leave_type === 'outdoor') {
                const outCheck = await client.query(`SELECT id FROM student_leaves WHERE student_id = $1 AND status = 'outside'`, [student_id]);
                if (outCheck.rows.length > 0) {
                    throw new Error('Student is already outside campus');
                }
            }

            // on-campus leaves are directly authorized (status='approved'); outside movements start 'outside'
            const initialStatus = (leave_type === 'out-campus' || leave_type === 'outdoor') ? 'outside' : 'approved';
            // On-campus leave is intentionally open-ended. It is closed later
            // with the actual return-to-routine timestamp.
            const finalEndDatetime = leave_type === 'on-campus' || leave_type === 'outdoor'
                ? null
                : end_datetime;
            const finalReason = leave_type === 'outdoor' ? 'Outdoor' : reason;
            const finalReasonCategory = leave_type === 'outdoor' ? 'Outdoor' : reason_category;

            const insRes = await client.query(`
                INSERT INTO student_leaves
                    (student_id, leave_type, start_datetime, end_datetime, reason, reason_category, remarks, companion_name, companion_relationship, status, created_by)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                RETURNING id
            `, [
                student_id,
                leave_type,
                start_datetime,
                finalEndDatetime,
                finalReason,
                finalReasonCategory,
                remarks || null,
                companion_name || null,
                companion_relationship || null,
                initialStatus,
                user.id
            ]);
            
            const leave_id = insRes.rows[0].id;

            if (initialStatus === 'outside') {
                await client.query(`
                    INSERT INTO student_movements (student_id, leave_id, direction, timestamp, recorded_by)
                    VALUES ($1, $2, 'out', $3, $4)
                `, [student_id, leave_id, start_datetime, user.id]);
                await enqueueMovementNotifications(client, [leave_id], 'student_exit', start_datetime);
            }

            await client.query('COMMIT');
            if (initialStatus === 'outside') {
                void notifyParentsLeaveMovement({
                    studentIds: [student_id],
                    event: 'student_exit',
                    leaveType: leave_type,
                    reason: finalReasonCategory || finalReason || remarks || undefined,
                    timestamp: start_datetime,
                }).catch((err) => console.warn('[FCM] Personal leave exit push failed:', err?.message || err));
            } else if (initialStatus === 'approved') {
                void notifyParentsLeaveMovement({
                    studentIds: [student_id],
                    event: 'leave_approved',
                    leaveType: leave_type,
                    reason: finalReasonCategory || finalReason || remarks || undefined,
                    timestamp: start_datetime,
                }).catch((err) => console.warn('[FCM] Personal leave approval push failed:', err?.message || err));
            }
            invalidateLeaveCaches();
            res.status(201).json({ success: true, leave_id });
        } catch (e: any) {
            await client.query('ROLLBACK');
            res.status(400).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error creating personal leave:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};

export const createGroupLeave = async (req: Request, res: Response) => {
    try {
        const { group_type, group_value, leave_type, start_datetime, end_datetime, reason_category, remarks, exceptions, companion_name, companion_relationship } = req.body;
        const user = (req as any).user;

        if (!group_type || !group_value || !leave_type || !start_datetime || !reason_category) {
            return res.status(400).json({ success: false, error: 'Group, leave type, start datetime, and reason are required' });
        }

        if (leave_type === 'out-campus' && !end_datetime) {
            return res.status(400).json({ success: false, error: 'Expected return is required' });
        }

        if (end_datetime && new Date(end_datetime) <= new Date(start_datetime)) {
            return res.status(400).json({ success: false, error: 'End datetime must be after start datetime' });
        }

        if (!['out-campus', 'on-campus'].includes(leave_type)) {
            return res.status(400).json({ success: false, error: 'Invalid group leave type' });
        }
        if (leave_type === 'on-campus') {
            return res.status(400).json({ success: false, error: 'On-campus leave is available for individual students only' });
        }

        if (leave_type === 'out-campus' && (!companion_name?.trim() || !companion_relationship?.trim())) {
            return res.status(400).json({ success: false, error: 'Going with and relationship are required' });
        }

        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            let studentQuery = `SELECT adm_no FROM students WHERE status = 'active'`;
            const params: any[] = [];
            
            if (group_type === 'class') {
                studentQuery += ` AND (standard = $1 OR school_standard = $1 OR hifz_standard = $1 OR madrassa_standard = $1)`;
                params.push(group_value);
            } else if (group_type === 'batch') {
                studentQuery += ` AND batch_year = $1`;
                params.push(group_value);
            }

            const studentsRes = await client.query(studentQuery, params);
            let targetStudents = studentsRes.rows.map(s => s.adm_no);

            // Filter out exceptions
            const exceptionSet = new Set(exceptions || []);
            targetStudents = targetStudents.filter(id => !exceptionSet.has(id));

            if (targetStudents.length === 0) {
                throw new Error('No students found for the selected group');
            }

            const group_id = crypto.randomUUID();

            // Bulk insert student_leaves + paired student_movements in 2 round trips
            // (was 2N round trips for groups of any size).
            const initialStatus = leave_type === 'on-campus' ? 'approved' : 'outside';
            const finalEndDatetime = leave_type === 'on-campus' ? null : end_datetime;
            const slBulk = await client.query(
                `INSERT INTO student_leaves
                     (student_id, leave_type, start_datetime, end_datetime, reason_category, remarks, companion_name, companion_relationship, status, group_id, group_type, group_value, created_by)
                 SELECT sid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
                 FROM unnest($1::text[]) AS t(sid)
                 RETURNING id, student_id`,
                [targetStudents, leave_type, start_datetime, finalEndDatetime, reason_category, remarks,
                 companion_name || null, companion_relationship || null, initialStatus, group_id, group_type, String(group_value), user.id]
            );

            if (initialStatus === 'outside') {
                const movStudentIds = slBulk.rows.map((r: any) => r.student_id);
                const movLeaveIds = slBulk.rows.map((r: any) => r.id);

                await client.query(
                    `INSERT INTO student_movements (student_id, leave_id, direction, timestamp, recorded_by)
                     SELECT sid, lid, 'out', $1, $2
                     FROM unnest($3::text[], $4::uuid[]) AS t(sid, lid)`,
                    [start_datetime, user.id, movStudentIds, movLeaveIds]
                );
                await enqueueMovementNotifications(client, movLeaveIds, 'student_exit', start_datetime);
            }

            await client.query('COMMIT');
            if (initialStatus === 'outside') {
                void notifyParentsLeaveMovement({
                    studentIds: slBulk.rows.map((r: any) => String(r.student_id)),
                    event: 'student_exit',
                    leaveType: leave_type,
                    reason: reason_category || remarks || undefined,
                    timestamp: start_datetime,
                }).catch((err) => console.warn('[FCM] Group exit push failed:', err?.message || err));
            }
            invalidateLeaveCaches();
            res.status(201).json({ success: true, count: targetStudents.length });
        } catch (e: any) {
            await client.query('ROLLBACK');
            res.status(400).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error creating group leave:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};

export const getLeavesFilter = async (req: Request, res: Response) => {
    try {
        const { type } = req.query; // 'out-campus', 'on-campus'
        const user = (req as any).user;

        if (type === 'outdoor' && !ADMIN_LEAVE_ROLES.includes(user.role)) {
            return res.status(403).json({ success: false, error: 'Outdoor movements are admin-only' });
        }

        let staffId: string | null = null;
        if (MENTOR_ROLES.includes(user.role)) {
            staffId = await getStaffId(req);
            if (!staffId) {
                return res.status(403).json({ success: false, error: 'Staff profile not found' });
            }
        }

        const cacheKey = makeCacheKey('leaves:filter', {
            type: String(type || ''),
            role: user.role,
            staffId: staffId || 'all',
            limit: String(req.query.limit || ''),
            offset: String(req.query.offset || ''),
        });

        const groupedLeaves = await cachedResult(cacheKey, 10_000, async () => {
            const { limit, offset } = parseLimitOffset(req.query, 250, 500);
            const params: any[] = [type];
            let query = `
                SELECT sl.*,
                       sl.created_at + interval '30 minutes' AS exit_editable_until,
                       (sl.group_id IS NULL
                        AND sl.leave_type <> 'institutional'
                        AND NOW() <= sl.created_at + interval '30 minutes') AS can_edit_exit_details,
                       COALESCE(return_edit.return_marked_at,
                                CASE WHEN sl.actual_return_datetime IS NOT NULL THEN sl.updated_at END) AS return_marked_at,
                       CASE
                         WHEN sl.actual_return_datetime IS NOT NULL
                           THEN COALESCE(return_edit.return_marked_at, sl.updated_at) + interval '6 hours'
                         ELSE NULL
                       END AS return_editable_until,
                       (sl.group_id IS NULL
                        AND sl.leave_type <> 'institutional'
                        AND sl.actual_return_datetime IS NOT NULL
                        AND sl.status IN ('returned', 'completed')
                        AND NOW() <= COALESCE(return_edit.return_marked_at, sl.updated_at) + interval '6 hours') AS can_edit_return,
                       s.name as student_name, s.photo_url as student_photo_url,
                       COALESCE(s.standard, s.school_standard, s.hifz_standard) as school_standard,
                       s.adm_no as student_adm_no
                FROM student_leaves sl
                JOIN students s ON sl.student_id = s.adm_no
                LEFT JOIN LATERAL (
                    SELECT sm.created_at AS return_marked_at
                    FROM student_movements sm
                    WHERE sm.leave_id = sl.id
                      AND sm.direction IN ('in', 'return')
                    ORDER BY sm.created_at DESC
                    LIMIT 1
                ) return_edit ON true
                WHERE sl.leave_type = $1
            `;

            if (staffId) {
                query += ` AND (s.hifz_mentor_id = $2 OR s.school_mentor_id = $2 OR s.madrasa_mentor_id = $2)`;
                params.push(staffId);
            }

            const limitIdx = params.length + 1;
            const offsetIdx = params.length + 2;
            query += ` ORDER BY sl.created_at DESC LIMIT $${limitIdx} OFFSET $${offsetIdx}`;
            params.push(limit, offset);
            const result = await db.query(query, params);

            const leavesMap = new Map();
            const grouped: any[] = [];

            for (const row of result.rows) {
                const { student_name, student_photo_url, school_standard, student_adm_no, ...rest } = row;

                if (rest.group_id) {
                    if (!leavesMap.has(rest.group_id)) {
                        const groupEntry = {
                            ...rest,
                            is_group: true,
                            count: 1,
                            student: {
                                name: rest.group_type === 'class' ? `Class: ${rest.group_value}` : `Batch: ${rest.group_value}`,
                                standard: rest.group_value || '',
                                adm_no: `GROUP-${rest.group_type?.toUpperCase()}`
                            }
                        };
                        leavesMap.set(rest.group_id, groupEntry);
                        grouped.push(groupEntry);
                    } else {
                        leavesMap.get(rest.group_id).count++;
                    }
                } else {
                    const meta = parseLeaveReviewMetadata(rest.remarks);
                    grouped.push({
                        ...rest,
                        ...meta,
                        is_group: false,
                        student: { name: student_name, standard: school_standard || '', adm_no: student_adm_no, photo_url: student_photo_url }
                    });
                }
            }

            return grouped;
        });
        
        res.json({ success: true, leaves: groupedLeaves });
    } catch (err) {
        console.error('Error fetching leaves:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};

/** =============================
 *  PARENT REQUEST QUEUE & REVIEW
 *  ============================= */

export const getPendingLeaveRequests = async (req: Request, res: Response) => {
    try {
        const user = (req as any).user;
        const isMentor = MENTOR_ROLES.includes(user.role);
        let staffId: string | null = null;
        if (isMentor) {
            staffId = await getStaffId(req);
            if (!staffId) {
                return res.status(403).json({ success: false, error: 'Staff profile not found' });
            }
        }

        const params: any[] = [];
        let scopeSql = '';
        if (staffId) {
            params.push(staffId);
            scopeSql = `AND (s.hifz_mentor_id = $1 OR (s.hifz_mentor_id IS NULL AND (s.school_mentor_id = $1 OR s.madrasa_mentor_id = $1)))`;
        }

        const result = await db.query(
            `SELECT sl.*,
                    s.name AS student_name,
                    s.adm_no,
                    s.photo_url AS student_photo_url,
                    COALESCE(s.hifz_standard, s.standard, s.school_standard, '') AS standard,
                    s.hifz_mentor_id,
                    hm.name AS hifz_mentor_name
             FROM student_leaves sl
             JOIN students s ON sl.student_id = s.adm_no
             LEFT JOIN staff hm ON hm.id = s.hifz_mentor_id
             WHERE sl.status = 'pending'
               AND sl.leave_type <> 'outdoor'
               AND sl.institutional_leave_id IS NULL
               AND s.status = 'active'
               ${scopeSql}
             ORDER BY sl.created_at DESC`,
            params,
        );

        const requests = result.rows.map((row: any) => {
            const meta = parseLeaveReviewMetadata(row.remarks);
            return {
                ...row,
                ...meta,
                is_hifz_mentor: Boolean(staffId && row.hifz_mentor_id === staffId),
                student: {
                    adm_no: row.adm_no,
                    name: row.student_name,
                    standard: row.standard || '',
                    photo_url: row.student_photo_url,
                },
            };
        });

        res.json({ success: true, requests });
    } catch (err) {
        console.error('Error fetching pending leave requests:', err);
        res.status(500).json({ success: false, error: 'Failed to load pending leave requests' });
    }
};

export const reviewLeaveRequest = async (req: Request, res: Response) => {
    try {
        const leaveId = String(req.params.id || '').trim();
        const user = (req as any).user;
        const {
            decision,
            start_datetime,
            end_datetime,
            companion_name,
            companion_relationship,
            note,
            mark_outside_now,
        } = req.body ?? {};

        if (!leaveId || !['approve', 'reject', 'request_changes', 'mark_exit'].includes(String(decision))) {
            return res.status(400).json({ success: false, error: 'Choose a valid review decision.' });
        }

        const isMentor = MENTOR_ROLES.includes(user.role);
        let staffId: string | null = null;
        if (isMentor) {
            staffId = await getStaffId(req);
            if (!staffId) {
                return res.status(403).json({ success: false, error: 'Staff profile not found' });
            }
        }

        const client = await db.getClient();
        try {
            await client.query('BEGIN');
            const currentRes = await client.query(
                `SELECT sl.*, s.name AS student_name, s.hifz_mentor_id, s.school_mentor_id, s.madrasa_mentor_id
                 FROM student_leaves sl
                 JOIN students s ON s.adm_no = sl.student_id
                 WHERE sl.id = $1
                 FOR UPDATE OF sl`,
                [leaveId],
            );
            const leave = currentRes.rows[0];
            if (!leave) {
                await client.query('ROLLBACK');
                return res.status(404).json({ success: false, error: 'Leave request not found' });
            }

            if (isMentor) {
                const isAssignedHifz = leave.hifz_mentor_id === staffId;
                const isFallbackAssigned = !leave.hifz_mentor_id
                    && (leave.school_mentor_id === staffId || leave.madrasa_mentor_id === staffId);
                if (!isAssignedHifz && !isFallbackAssigned) {
                    await client.query('ROLLBACK');
                    return res.status(403).json({
                        success: false,
                        error: 'Only the student\'s assigned Hifz mentor or an administrator can review this request.',
                    });
                }
            }

            const mentorIds = [leave.hifz_mentor_id, leave.school_mentor_id, leave.madrasa_mentor_id].filter(Boolean);
            const noteText = typeof note === 'string' ? note.trim() : '';

            if (decision === 'mark_exit') {
                if (leave.status !== 'approved') {
                    await client.query('ROLLBACK');
                    return res.status(409).json({ success: false, error: 'Only approved leaves can be marked as outside.' });
                }
                const outCheck = await client.query(
                    `SELECT id FROM student_leaves WHERE student_id = $1 AND status = 'outside' AND id <> $2`,
                    [leave.student_id, leaveId],
                );
                if (outCheck.rows.length > 0) {
                    await client.query('ROLLBACK');
                    return res.status(409).json({ success: false, error: 'Student is already outside campus.' });
                }
                const exitTime = typeof start_datetime === 'string' && !Number.isNaN(Date.parse(start_datetime))
                    ? new Date(start_datetime).toISOString()
                    : new Date().toISOString();

                const updatedRes = await client.query(
                    `UPDATE student_leaves
                     SET status = 'outside',
                         actual_exit_datetime = $2,
                         updated_at = NOW()
                     WHERE id = $1
                     RETURNING *`,
                    [leaveId, exitTime],
                );
                await client.query(
                    `INSERT INTO student_movements (student_id, leave_id, direction, timestamp, recorded_by)
                     VALUES ($1, $2, 'out', $3, $4)`,
                    [leave.student_id, leaveId, exitTime, user.id],
                );
                await enqueueMovementNotifications(client, [leaveId], 'student_exit', exitTime);
                await client.query('COMMIT');
                invalidateLeaveCaches();
                void notifyParentsLeaveMovement({
                    studentIds: [String(leave.student_id)],
                    event: 'student_exit',
                    leaveType: String(leave.leave_type || 'out-campus'),
                    reason: leave.reason_category || leave.reason || undefined,
                    timestamp: exitTime,
                }).catch(() => {});
                emitStaffLeaveEvent({
                    type: 'leave_request_updated',
                    leaveId,
                    studentId: String(leave.student_id),
                    studentName: leave.student_name,
                    status: 'outside',
                    mentorIds,
                });
                return res.json({ success: true, leave: updatedRes.rows[0] });
            }

            if (leave.status !== 'pending') {
                await client.query('ROLLBACK');
                return res.status(409).json({
                    success: false,
                    error: `This request has already been ${leave.status}.`,
                });
            }

            if (decision === 'reject') {
                const updatedRemarks = noteText || leave.remarks || 'Declined by reviewer';
                const updatedRes = await client.query(
                    `UPDATE student_leaves
                     SET status = 'rejected',
                         remarks = $2,
                         approved_by = $3,
                         updated_at = NOW()
                     WHERE id = $1
                     RETURNING *`,
                    [leaveId, updatedRemarks, user.id],
                );
                await client.query('COMMIT');
                invalidateLeaveCaches();
                void notifyParentsLeaveMovement({
                    studentIds: [String(leave.student_id)],
                    event: 'leave_rejected',
                    leaveType: String(leave.leave_type || 'out-campus'),
                    reason: noteText || undefined,
                    customBody: noteText ? `Request declined: ${noteText}` : 'Your out-campus leave request was declined.',
                }).catch(() => {});
                emitStaffLeaveEvent({
                    type: 'leave_request_updated',
                    leaveId,
                    studentId: String(leave.student_id),
                    studentName: leave.student_name,
                    status: 'rejected',
                    mentorIds,
                });
                return res.json({ success: true, leave: updatedRes.rows[0] });
            }

            if (decision === 'request_changes') {
                const changeNote = noteText || 'Please review the requested exit/return time and update.';
                const updatedRemarks = formatLeaveRemarksWithTag(CHANGES_REQUESTED_PREFIX, changeNote, leave.remarks);
                const updatedRes = await client.query(
                    `UPDATE student_leaves
                     SET remarks = $2,
                         updated_at = NOW()
                     WHERE id = $1
                     RETURNING *`,
                    [leaveId, updatedRemarks],
                );
                await client.query('COMMIT');
                invalidateLeaveCaches();
                void notifyParentsLeaveMovement({
                    studentIds: [String(leave.student_id)],
                    event: 'leave_changes_requested',
                    leaveType: String(leave.leave_type || 'out-campus'),
                    reason: changeNote,
                    customBody: `Please update your leave request: ${changeNote}`,
                }).catch(() => {});
                emitStaffLeaveEvent({
                    type: 'leave_request_updated',
                    leaveId,
                    studentId: String(leave.student_id),
                    studentName: leave.student_name,
                    status: 'pending',
                    mentorIds,
                });
                return res.json({ success: true, leave: updatedRes.rows[0] });
            }

            // decision === 'approve'
            const nextStart = typeof start_datetime === 'string' && start_datetime.trim()
                ? new Date(start_datetime)
                : new Date(leave.start_datetime);
            const nextEnd = typeof end_datetime === 'string' && end_datetime.trim()
                ? new Date(end_datetime)
                : new Date(leave.end_datetime);
            if (Number.isNaN(nextStart.getTime()) || Number.isNaN(nextEnd.getTime()) || !(nextEnd > nextStart)) {
                await client.query('ROLLBACK');
                return res.status(400).json({ success: false, error: 'Return time must be after exit time.' });
            }

            const startChanged = Math.abs(nextStart.getTime() - new Date(leave.start_datetime).getTime()) > 60_000;
            const endChanged = Math.abs(nextEnd.getTime() - new Date(leave.end_datetime).getTime()) > 60_000;
            const timesAdjusted = startChanged || endChanged;

            const markOutside = Boolean(mark_outside_now);
            if (markOutside) {
                const outCheck = await client.query(
                    `SELECT id FROM student_leaves WHERE student_id = $1 AND status = 'outside' AND id <> $2`,
                    [leave.student_id, leaveId],
                );
                if (outCheck.rows.length > 0) {
                    await client.query('ROLLBACK');
                    return res.status(409).json({ success: false, error: 'Student is already outside campus.' });
                }
            }

            const nextRemarks = timesAdjusted
                ? formatLeaveRemarksWithTag(
                    TIMES_ADJUSTED_PREFIX,
                    noteText || 'Approved with adjusted leave timings',
                    leave.remarks,
                )
                : (noteText || parseLeaveReviewMetadata(leave.remarks).clean_remarks);

            const nextStatus = markOutside ? 'outside' : 'approved';
            const updatedRes = await client.query(
                `UPDATE student_leaves
                 SET status = $2,
                     start_datetime = $3,
                     end_datetime = $4,
                     companion_name = COALESCE(NULLIF($5, ''), companion_name),
                     companion_relationship = COALESCE(NULLIF($6, ''), companion_relationship),
                     remarks = $7,
                     approved_by = $8,
                     actual_exit_datetime = CASE WHEN $9::boolean THEN $3 ELSE actual_exit_datetime END,
                     updated_at = NOW()
                 WHERE id = $1
                 RETURNING *`,
                [
                    leaveId,
                    nextStatus,
                    nextStart.toISOString(),
                    nextEnd.toISOString(),
                    typeof companion_name === 'string' ? companion_name.trim() : '',
                    typeof companion_relationship === 'string' ? companion_relationship.trim() : '',
                    nextRemarks || null,
                    user.id,
                    markOutside,
                ],
            );

            if (markOutside) {
                await client.query(
                    `INSERT INTO student_movements (student_id, leave_id, direction, timestamp, recorded_by)
                     VALUES ($1, $2, 'out', $3, $4)`,
                    [leave.student_id, leaveId, nextStart.toISOString(), user.id],
                );
                await enqueueMovementNotifications(client, [leaveId], 'student_exit', nextStart.toISOString());
            }

            await client.query('COMMIT');
            invalidateLeaveCaches();
            void notifyParentsLeaveMovement({
                studentIds: [String(leave.student_id)],
                event: markOutside ? 'student_exit' : 'leave_approved',
                leaveType: String(leave.leave_type || 'out-campus'),
                reason: leave.reason_category || leave.reason || undefined,
                timestamp: nextStart.toISOString(),
                timesAdjusted,
            }).catch(() => {});
            emitStaffLeaveEvent({
                type: 'leave_request_updated',
                leaveId,
                studentId: String(leave.student_id),
                studentName: leave.student_name,
                status: nextStatus,
                mentorIds,
            });
            return res.json({ success: true, leave: updatedRes.rows[0], times_adjusted: timesAdjusted });
        } catch (e: any) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error reviewing leave request:', err);
        res.status(500).json({ success: false, error: 'Failed to review leave request' });
    }
};

/** =============================
 *  MOVEMENT & RETURN
 *  ============================= */

export const recordReturn = async (req: Request, res: Response) => {
    try {
        const { leave_id, return_datetime } = req.body;
        const user = (req as any).user;

        if (!leave_id || !return_datetime || Number.isNaN(new Date(return_datetime).getTime())) {
            return res.status(400).json({ success: false, error: 'A valid leave and end date/time are required' });
        }

        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            const leaveRes = await client.query(`SELECT * FROM student_leaves WHERE id = $1 FOR UPDATE`, [leave_id]);
            if (leaveRes.rows.length === 0) throw new Error('Leave not found');
            const leave = leaveRes.rows[0];

            if (leave.leave_type === 'outdoor' && !ADMIN_LEAVE_ROLES.includes(user.role) && !MENTOR_ROLES.includes(user.role)) {
                await client.query('ROLLBACK');
                return res.status(403).json({ success: false, error: 'Outdoor movements can only be controlled by admin users' });
            }

            if (MENTOR_ROLES.includes(user.role)) {
                const staffId = await getStaffId(req);
                if (!staffId) {
                    await client.query('ROLLBACK');
                    return res.status(403).json({ success: false, error: 'Staff profile not found' });
                }
                // A linked mentor may return any student; exit permissions stay assignment-scoped.
            }

            if (leave.status === 'returned' || leave.status === 'completed') throw new Error('Leave has already been closed');

            const isOnCampusLeave = ['on-campus', 'internal'].includes(String(leave.leave_type || '').toLowerCase());
            if (isOnCampusLeave && leave.status !== 'approved') {
                throw new Error('Only an active on-campus leave can be ended');
            }
            if (!isOnCampusLeave && leave.status !== 'outside') {
                throw new Error('The student is not currently outside campus');
            }

            // on-campus leaves transition approved→completed; out-campus leaves transition outside→returned

            const actualReturn = new Date(return_datetime);
            
            if (actualReturn < new Date(leave.start_datetime)) {
                throw new Error('Return time cannot be earlier than exit time');
            }

            const returnStatus = leave.end_datetime && actualReturn > new Date(leave.end_datetime) ? 'late' : 'normal';
            // on-campus leaves close as 'completed', out-campus close as 'returned'
            const closedStatus = isOnCampusLeave ? 'completed' : 'returned';

            await client.query(`
                INSERT INTO student_movements (student_id, leave_id, direction, timestamp, is_late, recorded_by)
                VALUES ($1, $2, 'in', $3, $4, $5)
            `, [leave.student_id, leave_id, return_datetime, returnStatus === 'late', user.id]);

            await client.query(`
                UPDATE student_leaves 
                SET status = $4, actual_return_datetime = $1, return_status = $2, updated_at = NOW()
                WHERE id = $3
            `, [return_datetime, returnStatus, leave_id, closedStatus]);

            await enqueueMovementNotifications(client, [leave_id], 'student_return', return_datetime);
            await client.query('COMMIT');
            void notifyParentsLeaveMovement({
                studentIds: [String(leave.student_id)],
                event: 'student_return',
                leaveType: String(leave.leave_type || ''),
                reason: leave.reason_category || leave.reason || undefined,
                timestamp: return_datetime,
            }).catch((err) => console.warn('[FCM] Return push failed:', err?.message || err));
            invalidateLeaveCaches();
            res.json({ success: true });
        } catch (e: any) {
            await client.query('ROLLBACK');
            res.status(400).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error recording return:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};

export const getMovementHistory = async (req: Request, res: Response) => {
    try {
        const { limit, offset } = parseLimitOffset(req.query, 100, 500);
        const query = `
            SELECT sm.id, sm.student_id, sm.leave_id, sm.direction, sm.timestamp, sm.is_late,
                   sl.leave_type, sl.reason_category, sl.remarks,
                   sl.start_datetime,
                   CASE WHEN sm.direction IN ('out', 'exit') THEN sm.timestamp
                        ELSE COALESCE(sl.actual_exit_datetime, sl.start_datetime) END as actual_exit_datetime,
                   il.start_datetime as scheduled_start_datetime,
                   s.name as student_name, s.adm_no,
                   COALESCE(st.name, 'System') as recorded_by_name
            FROM student_movements sm
            JOIN student_leaves sl ON sm.leave_id = sl.id
            LEFT JOIN institutional_leaves il ON sl.institutional_leave_id = il.id
            JOIN students s ON sm.student_id = s.adm_no
            LEFT JOIN staff st ON sm.recorded_by = st.profile_id
            ORDER BY sm.timestamp DESC
            LIMIT $1 OFFSET $2
        `;
        const [result, countRes] = await Promise.all([
            db.query(query, [limit, offset]),
            db.query(`SELECT COUNT(*)::integer as total FROM student_movements`),
        ]);
        res.json({
            success: true,
            movements: result.rows.map(withInstitutionalExitTiming),
            pagination: { limit, offset, total: countRes.rows[0]?.total || 0 },
        });
    } catch (err) {
        console.error('Error fetching movements:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};

// Generic get raw active leaves (for attendance checking)
export const getActiveLeaves = async (req: Request, res: Response) => {
    try {
        const { student_ids } = req.query;
        const user = (req as any).user;
        const params: any[] = [];
        let query = `
            SELECT sl.*
            FROM student_current_presence scp
            JOIN student_leaves sl ON scp.active_leave_id = sl.id
            JOIN students s ON scp.student_id = s.adm_no
            WHERE scp.status IN ('outside', 'on-campus')
              AND s.status = 'active'
        `;
        if (student_ids && typeof student_ids === 'string') {
            const ids = student_ids.split(',');
            if (ids.length > 0) {
                const placeholders = ids.map((_, i) => `$${i+1}`).join(',');
                query += ` AND scp.student_id IN (${placeholders})`;
                params.push(...ids);
            }
        }
        if (MENTOR_ROLES.includes(user.role)) {
            const staffId = await getStaffId(req);
            if (!staffId) {
                return res.status(403).json({ success: false, error: 'Staff profile not found' });
            }
            const idx = params.length + 1;
            query += ` AND (s.hifz_mentor_id = $${idx} OR s.school_mentor_id = $${idx} OR s.madrasa_mentor_id = $${idx})`;
            params.push(staffId);
        }

        let result;
        try {
            result = await db.query(query, params);
        } catch (presenceErr: any) {
            if (presenceErr?.code !== '42P01') throw presenceErr;
            let fallbackQuery = `SELECT sl.*
                                 FROM student_leaves sl
                                 JOIN students s ON sl.student_id = s.adm_no
                                 WHERE (sl.status = 'outside' OR (sl.status = 'approved' AND sl.leave_type IN ('on-campus', 'internal')))
                                   AND s.status = 'active'`;
            const fallbackParams: any[] = [];
            if (student_ids && typeof student_ids === 'string') {
                const ids = student_ids.split(',');
                if (ids.length > 0) {
                    const placeholders = ids.map((_, i) => `$${i+1}`).join(',');
                    fallbackQuery += ` AND sl.student_id IN (${placeholders})`;
                    fallbackParams.push(...ids);
                }
            }
            if (MENTOR_ROLES.includes(user.role)) {
                const staffId = await getStaffId(req);
                const idx = fallbackParams.length + 1;
                fallbackQuery += ` AND (s.hifz_mentor_id = $${idx} OR s.school_mentor_id = $${idx} OR s.madrasa_mentor_id = $${idx})`;
                fallbackParams.push(staffId);
            }
            result = await db.query(fallbackQuery, fallbackParams);
        }
        res.json({ success: true, leaves: result.rows });
    } catch (err) {
        res.status(500).json({ success: false });
    }
};

/**
 * GET /leaves/outside
 * Returns all students currently outside campus with their leave details.
 * Any authenticated user can call this (mentors see all, not filtered).
 */
export const getOutsideStudents = async (req: Request, res: Response) => {
    try {
        const user = (req as any).user;
        const canViewOutdoor = ADMIN_LEAVE_ROLES.includes(user.role) || MENTOR_ROLES.includes(user.role);
        const params: any[] = [canViewOutdoor];
        const assignmentFilter = '';

        if (MENTOR_ROLES.includes(user.role)) {
            const staffId = await getStaffId(req);
            if (!staffId) {
                return res.status(403).json({ success: false, error: 'Staff profile not found' });
            }
        }

        const cacheKey = makeCacheKey('leaves:outside-students', {
            role: user.role,
            staff: 'all',
            outdoor: String(canViewOutdoor),
        });

        const students = await cachedResult(cacheKey, 60_000, async () => {
            // Prefer the current-state helper table when it exists. Older
            // databases do not have it, so avoid throwing/catching 42P01 on
            // every cache miss.
            if (await hasStudentCurrentPresenceTable()) {
                const presenceQuery = `
            SELECT 
                sl.id as leave_id,
                scp.student_id,
                sl.leave_type,
                sl.reason_category,
                sl.remarks,
                sl.companion_name,
                sl.companion_relationship,
                sl.start_datetime,
                sl.end_datetime,
                sl.group_type,
                sl.group_value,
                sl.institutional_leave_id,
                il.name as institutional_leave_name,
                il.start_datetime as scheduled_start_datetime,
                s.name as student_name,
                s.adm_no,
                COALESCE(s.standard, s.school_standard, s.hifz_standard, 'Common') as standard,
                s.photo_url,
                s.batch_year,
                hm.name as hifz_mentor_name,
                sm2.name as school_mentor_name,
                mm.name as madrasa_mentor_name,
                COALESCE(exit_mv.exit_timestamp, sl.start_datetime) as actual_exit_datetime,
                COALESCE(exit_mv.recorder_name, 'System') as exited_recorded_by_name
            FROM student_current_presence scp
            JOIN student_leaves sl ON scp.active_leave_id = sl.id
            JOIN students s ON scp.student_id = s.adm_no
            LEFT JOIN institutional_leaves il ON sl.institutional_leave_id = il.id
            LEFT JOIN staff hm ON s.hifz_mentor_id = hm.id
            LEFT JOIN staff sm2 ON s.school_mentor_id = sm2.id
            LEFT JOIN staff mm ON s.madrasa_mentor_id = mm.id
            LEFT JOIN LATERAL (
                SELECT mv.timestamp as exit_timestamp, st.name as recorder_name
                FROM student_movements mv
                LEFT JOIN staff st ON mv.recorded_by = st.profile_id
                WHERE mv.leave_id = sl.id AND mv.direction = 'out'
                ORDER BY mv.timestamp DESC
                LIMIT 1
            ) exit_mv ON TRUE
            WHERE scp.status = 'outside'
              AND s.status = 'active'
              AND ($1::boolean OR sl.leave_type <> 'outdoor')
              ${assignmentFilter}
            ORDER BY sl.start_datetime DESC
        `;

                const presenceResult = await db.query(presenceQuery, params);
                return presenceResult.rows.map(withInstitutionalExitTiming);
            }

            const fallbackResult = await db.query(`
                    SELECT 
                        sl.id as leave_id,
                        sl.student_id,
                        sl.leave_type,
                        sl.reason_category,
                        sl.remarks,
                        sl.companion_name,
                        sl.companion_relationship,
                        sl.start_datetime,
                        sl.end_datetime,
                        sl.group_type,
                        sl.group_value,
                        sl.institutional_leave_id,
                        il.name as institutional_leave_name,
                        il.start_datetime as scheduled_start_datetime,
                        s.name as student_name,
                        s.adm_no,
                        COALESCE(s.standard, s.school_standard, s.hifz_standard, 'Common') as standard,
                        s.photo_url,
                        s.batch_year,
                        hm.name as hifz_mentor_name,
                        sm2.name as school_mentor_name,
                        mm.name as madrasa_mentor_name,
                        COALESCE(exit_mv.exit_timestamp, sl.start_datetime) as actual_exit_datetime,
                        COALESCE(exit_mv.recorder_name, 'System') as exited_recorded_by_name
                    FROM student_leaves sl
                    JOIN students s ON sl.student_id = s.adm_no
                    LEFT JOIN institutional_leaves il ON sl.institutional_leave_id = il.id
                    LEFT JOIN staff hm ON s.hifz_mentor_id = hm.id
                    LEFT JOIN staff sm2 ON s.school_mentor_id = sm2.id
                    LEFT JOIN staff mm ON s.madrasa_mentor_id = mm.id
                    LEFT JOIN LATERAL (
                        SELECT mv.timestamp as exit_timestamp, st.name as recorder_name
                        FROM student_movements mv
                        LEFT JOIN staff st ON mv.recorded_by = st.profile_id
                        WHERE mv.leave_id = sl.id AND mv.direction = 'out'
                        ORDER BY mv.timestamp DESC
                        LIMIT 1
                    ) exit_mv ON TRUE
                    WHERE sl.status = 'outside'
                      AND s.status = 'active'
                      AND ($1::boolean OR sl.leave_type <> 'outdoor')
                      ${assignmentFilter}
                    ORDER BY sl.start_datetime DESC
                `, params);
            return fallbackResult.rows.map(withInstitutionalExitTiming);
        });

        const pendingStaffId = MENTOR_ROLES.includes(user.role) ? await getStaffId(req) : null;
        const pendingCountRes = await db.query(
            pendingStaffId
                ? `SELECT COUNT(*)::int AS count
                   FROM student_leaves sl
                   JOIN students s ON sl.student_id = s.adm_no
                   WHERE sl.status = 'pending'
                     AND sl.leave_type <> 'outdoor'
                     AND sl.institutional_leave_id IS NULL
                     AND s.status = 'active'
                     AND (s.hifz_mentor_id = $1 OR (s.hifz_mentor_id IS NULL AND (s.school_mentor_id = $1 OR s.madrasa_mentor_id = $1)))`
                : `SELECT COUNT(*)::int AS count
                   FROM student_leaves sl
                   JOIN students s ON sl.student_id = s.adm_no
                   WHERE sl.status = 'pending'
                     AND sl.leave_type <> 'outdoor'
                     AND sl.institutional_leave_id IS NULL
                     AND s.status = 'active'`,
            pendingStaffId ? [pendingStaffId] : [],
        );

        res.json({
            success: true,
            students,
            pending_leave_requests_count: Number(pendingCountRes.rows[0]?.count || 0),
        });
    } catch (err) {
        console.error('Error fetching outside students:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};

/**
 * GET /leaves
 * Returns all leaves for admin dashboard quick view.
 */
export const getAllLeaves = async (req: Request, res: Response) => {
    try {
        const { limit, offset } = parseLimitOffset(req.query, 100, 500);
        const search = String(req.query.search || '').trim();
        const cacheKey = makeCacheKey('leaves:all', { limit, offset, search });
        const payload = await cachedResult(cacheKey, 15_000, async () => {
            const params: any[] = [];
            let whereClause = '';
            if (search) {
                params.push(`%${search}%`);
                whereClause = `
                    WHERE s.name ILIKE $1
                       OR s.adm_no ILIKE $1
                       OR COALESCE(s.standard, s.school_standard, s.hifz_standard, '') ILIKE $1
                       OR COALESCE(sl.reason_category, '') ILIKE $1
                       OR COALESCE(sl.remarks, '') ILIKE $1
                       OR COALESCE(sl.leave_type, '') ILIKE $1
                       OR COALESCE(sl.status, '') ILIKE $1
                `;
            }
            const limitIdx = params.length + 1;
            const offsetIdx = params.length + 2;

            const [leavesRes, countRes] = await Promise.all([
                db.query(`
                    SELECT sl.*,
                           il.start_datetime as scheduled_start_datetime,
                           COALESCE(exit_mv.exit_timestamp, sl.actual_exit_datetime, sl.start_datetime) as actual_exit_datetime,
                           sl.created_at + interval '30 minutes' AS exit_editable_until,
                           (sl.group_id IS NULL
                            AND sl.leave_type <> 'institutional'
                            AND NOW() <= sl.created_at + interval '30 minutes') AS can_edit_exit_details,
                           COALESCE(return_edit.return_marked_at,
                                    CASE WHEN sl.actual_return_datetime IS NOT NULL THEN sl.updated_at END) AS return_marked_at,
                           CASE
                             WHEN sl.actual_return_datetime IS NOT NULL
                               THEN COALESCE(return_edit.return_marked_at, sl.updated_at) + interval '6 hours'
                             ELSE NULL
                           END AS return_editable_until,
                           (sl.group_id IS NULL
                            AND sl.leave_type <> 'institutional'
                            AND sl.actual_return_datetime IS NOT NULL
                            AND sl.status IN ('returned', 'completed')
                            AND NOW() <= COALESCE(return_edit.return_marked_at, sl.updated_at) + interval '6 hours') AS can_edit_return,
                           CASE
                             WHEN sl.status IN ('returned', 'completed')
                              AND sl.actual_return_datetime IS NOT NULL
                              AND sl.end_datetime IS NOT NULL
                               THEN CASE WHEN sl.actual_return_datetime > sl.end_datetime THEN 'late' ELSE 'normal' END
                             ELSE sl.return_status
                           END AS computed_return_status,
                           s.name as student_name,
                           COALESCE(s.standard, s.school_standard, s.hifz_standard) as school_standard,
                           s.adm_no as student_adm_no
                    FROM student_leaves sl
                    JOIN students s ON sl.student_id = s.adm_no
                    LEFT JOIN institutional_leaves il ON sl.institutional_leave_id = il.id
                    LEFT JOIN LATERAL (
                        SELECT sm.timestamp as exit_timestamp
                        FROM student_movements sm
                        WHERE sm.leave_id = sl.id AND sm.direction = 'out'
                        ORDER BY sm.timestamp DESC
                        LIMIT 1
                    ) exit_mv ON true
                    LEFT JOIN LATERAL (
                        SELECT sm.created_at AS return_marked_at
                        FROM student_movements sm
                        WHERE sm.leave_id = sl.id
                          AND sm.direction IN ('in', 'return')
                        ORDER BY sm.created_at DESC
                        LIMIT 1
                    ) return_edit ON true
                    ${whereClause}
                    ORDER BY sl.created_at DESC
                    LIMIT $${limitIdx} OFFSET $${offsetIdx}
                `, [...params, limit, offset]),
                db.query(`
                    SELECT COUNT(*)::integer as total
                    FROM student_leaves sl
                    JOIN students s ON sl.student_id = s.adm_no
                    ${whereClause}
                `, params),
            ]);

            return {
                leaves: leavesRes.rows.map(withInstitutionalExitTiming),
                pagination: {
                    limit,
                    offset,
                    total: countRes.rows[0]?.total || 0,
                },
            };
        });

        res.json({ success: true, ...payload });
    } catch (err) {
        console.error('Error fetching all leaves:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
};
