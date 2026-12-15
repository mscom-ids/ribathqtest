import { Request, Response } from 'express';
import { db } from '../config/db';
import { getStaffId } from '../utils/staff.utils';
import { cachedResult, getCached, invalidateCacheByPrefix, makeCacheKey, setCached } from '../utils/server-cache';
import { getMentorAccessDecision } from '../utils/mentor-access-policy';
import { getEligibleHifzStudentsForSchedule, isHifzSchedule } from '../utils/hifz-session-eligibility';
import { getAcademicYearContext, getAcademicYearParam } from '../utils/academic-year';
import { getActiveMentorStudentIds, getActiveMentorStudents } from '../services/mentor-students.service';
import { lockAttendanceSessions } from '../services/attendance-session-lock.service';
import { attendanceRosterStateHash } from '../services/attendance-roster-state.service';
import { notifyParentsAttendanceMarked } from '../services/parent-push.service';

// All roles treated as a mentor (filtered access)
const MENTOR_ROLES = ['staff', 'usthad', 'mentor'];
const isControllerRole = (req: Request) =>
    String((req as any).user?.role || '').trim().toLowerCase() === 'controller';
const isSchoolClassType = (value: unknown) =>
    String(value || '').trim().toLowerCase() === 'school';

// Helper: calculate next occurrence of a day_of_week from a given date
function getNextOccurrence(dayOfWeek: number, fromDate: Date = new Date()): string {
    const current = fromDate.getDay(); // 0=Sun, but our system: 1=Mon..6=Sat
    // Our system uses 1=Mon, 2=Tue...6=Sat, 0=Sun
    const todayDow = current; // JS getDay: 0=Sun,1=Mon...6=Sat
    let daysUntil = dayOfWeek - todayDow;
    if (daysUntil <= 0) daysUntil += 7; // Next week if today or past
    const next = new Date(fromDate);
    next.setDate(next.getDate() + daysUntil);
    return next.toISOString().split('T')[0];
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
            return [];
        }
    }
    return [];
}

function parseLinkedGroups(value: any): any[] {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return [];
}

/** Derives effective normalized standards from linked roster groups when present, else schedule.standards. */
function deriveScheduleDbStandards(schedule: any, rawStds: string[], groupId?: unknown): string[] {
    const requestedGroupId = String(groupId || '').trim() || null;
    const slotLinkedGroups = parseLinkedGroups(schedule?.attendance_groups);
    const scopedGroups = requestedGroupId
        ? slotLinkedGroups.filter(group => String(group.id) === requestedGroupId)
        : slotLinkedGroups;
    const groupStds = requestedGroupId ? [] : parseStandardList(schedule?.group_standards).filter(Boolean);
    const effective = scopedGroups.length > 0
        ? Array.from(new Set(scopedGroups.map(group => String(group.standard || '')).filter(Boolean)))
        : groupStds.length > 0
            ? Array.from(new Set(groupStds))
            : rawStds;
    return Array.from(new Set(effective.map(normalizeScheduleStandard).filter(Boolean)));
}

const SCHEDULE_GROUPS_SELECT = `COALESCE((
    SELECT jsonb_agg(
        jsonb_build_object(
            'id', ag.id,
            'department', ag.department,
            'standard', ag.standard,
            'division', ag.division,
            'mentor_id', ag.mentor_id,
            'mentor_name', group_staff.name,
            'student_count', (
                SELECT COUNT(DISTINCT ags.student_id)::int
                FROM attendance_group_students ags
                JOIN students group_students ON group_students.adm_no = ags.student_id
                WHERE ags.group_id = ag.id
                  AND ags.effective_until IS NULL
                  AND group_students.status = 'active'
            )
        ) ORDER BY ag.standard, ag.division
    )
    FROM attendance_schedule_groups asg
    JOIN attendance_groups ag
      ON ag.id = asg.group_id
     AND ag.academic_year_id = asg.academic_year_id
     AND ag.department = asg.department
    LEFT JOIN staff group_staff ON group_staff.id = ag.mentor_id
    WHERE asg.schedule_id = a.id
), '[]'::jsonb) AS attendance_groups`;

function normalizeStandardList(values: any[] = []) {
    return values
        .map(value => normalizeScheduleStandard(String(value || '').trim()))
        .filter(Boolean);
}

function cancellationStandards(row: any): string[] {
    if (row?.is_restored) return [];
    return normalizeStandardList(parseStandardList(row?.cancelled_standards));
}

function cancellationStudents(row: any): string[] {
    if (row?.is_restored) return [];
    return parseStandardList(row?.cancelled_students).map(String).filter(Boolean);
}

function isFullCancellation(row: any) {
    return !!row && !row.is_restored && cancellationStandards(row).length === 0 && cancellationStudents(row).length === 0;
}

function isStandardCancelled(row: any, standard: string) {
    if (!row || row.is_restored) return false;
    const standards = cancellationStandards(row);
    // Empty standards means a whole session only when there are no individual
    // exemptions. A selected-student leave must keep every standard available.
    if (standards.length === 0) return cancellationStudents(row).length === 0;
    return standards.includes(normalizeScheduleStandard(standard));
}

const APP_TIME_ZONE = 'Asia/Kolkata';

function toDateKey(value: string | Date): string {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value || '').slice(0, 10);
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: APP_TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(d);
    const part = (type: string) => parts.find(p => p.type === type)?.value || '';
    return `${part('year')}-${part('month')}-${part('day')}`;
}

function dateKeysBetween(start: string, end: string): string[] {
    const startKey = toDateKey(start);
    const endKey = toDateKey(end);
    const dates: string[] = [];
    const cursor = new Date(`${startKey}T00:00:00.000Z`);
    const last = new Date(`${endKey}T00:00:00.000Z`);
    while (!Number.isNaN(cursor.getTime()) && !Number.isNaN(last.getTime()) && cursor <= last) {
        dates.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return dates;
}

function dayOfWeekFromDateKey(dateKey: string): number {
    const key = toDateKey(dateKey);
    return new Date(`${key}T12:00:00.000Z`).getUTCDay();
}

function scheduleDateTime(dateKey: string, timeValue: string) {
    return new Date(`${dateKey}T${String(timeValue || '00:00:00').slice(0, 8)}+05:30`);
}

let hasStudentCurrentPresenceTable: boolean | null = null;

async function canUseStudentCurrentPresence(): Promise<boolean> {
    if (hasStudentCurrentPresenceTable !== null) return hasStudentCurrentPresenceTable;
    try {
        const result = await db.query(`SELECT to_regclass('public.student_current_presence') AS table_name`);
        hasStudentCurrentPresenceTable = !!result.rows[0]?.table_name;
        return hasStudentCurrentPresenceTable;
    } catch {
        hasStudentCurrentPresenceTable = false;
        return false;
    }
}

/**
 * Returns leave rows that make a student unavailable for any part of a class.
 * `student_current_presence` is the operational source of truth for students
 * currently outside; the leave interval covers historic and already-returned
 * records without treating future leave as a current absence.
 */
async function getLeavesOverlappingSession(
    studentIds: string[],
    dateKey: string,
    startTime: string,
    endTime: string,
) {
    if (studentIds.length === 0) return [] as any[];

    const sessionStart = scheduleDateTime(dateKey, startTime || '00:00:00');
    const sessionEnd = scheduleDateTime(dateKey, endTime || '23:59:59');
    if (Number.isNaN(sessionStart.getTime()) || Number.isNaN(sessionEnd.getTime())) {
        throw new Error('The timetable class has an invalid start or end time.');
    }
    if (sessionEnd <= sessionStart) sessionEnd.setDate(sessionEnd.getDate() + 1);

    const hasPresenceTable = await canUseStudentCurrentPresence();
    const query = hasPresenceTable
        ? `WITH outside_presence AS (
            SELECT scp.student_id,
                   sl.start_datetime,
                   sl.end_datetime,
                   sl.actual_return_datetime,
                   COALESCE(sl.leave_type, 'out-campus') AS leave_type,
                   COALESCE(sl.status, 'outside') AS status,
                   0 AS source_priority
            FROM student_current_presence scp
            LEFT JOIN student_leaves sl ON sl.id = scp.active_leave_id
            WHERE scp.student_id = ANY($1::text[])
              AND scp.status = 'outside'
        ),
        leave_overlap AS (
            SELECT sl.student_id,
                   sl.start_datetime,
                   sl.end_datetime,
                   sl.actual_return_datetime,
                   sl.leave_type,
                   sl.status,
                   1 AS source_priority
            FROM student_leaves sl
            WHERE sl.student_id = ANY($1::text[])
              AND sl.start_datetime < $3::timestamptz
              AND (
                  sl.status = 'outside'
                  OR (
                      sl.status = 'approved'
                      AND COALESCE(sl.end_datetime, 'infinity'::timestamptz) > $2::timestamptz
                  )
                  OR (
                      sl.status IN ('returned', 'completed')
                      AND COALESCE(sl.actual_return_datetime, sl.end_datetime) > $2::timestamptz
                  )
              )
        )
        SELECT DISTINCT ON (student_id)
               student_id,
               start_datetime,
               end_datetime,
               actual_return_datetime,
               leave_type,
               status
        FROM (
            SELECT * FROM outside_presence
            UNION ALL
            SELECT * FROM leave_overlap
        ) unavailable
        ORDER BY student_id, source_priority, start_datetime DESC NULLS LAST`
        : `SELECT DISTINCT ON (sl.student_id)
               sl.student_id,
               sl.start_datetime,
               sl.end_datetime,
               sl.actual_return_datetime,
               sl.leave_type,
               sl.status
           FROM student_leaves sl
           WHERE sl.student_id = ANY($1::text[])
             AND sl.start_datetime < $3::timestamptz
             AND (
                 sl.status = 'outside'
                 OR (
                     sl.status = 'approved'
                     AND COALESCE(sl.end_datetime, 'infinity'::timestamptz) > $2::timestamptz
                 )
                 OR (
                     sl.status IN ('returned', 'completed')
                     AND COALESCE(sl.actual_return_datetime, sl.end_datetime) > $2::timestamptz
                 )
             )
           ORDER BY sl.student_id, sl.start_datetime DESC NULLS LAST`;

    const result = await db.query(query, [studentIds, sessionStart.toISOString(), sessionEnd.toISOString()]);

    return result.rows;
}

function cancellationMeta(row: any) {
    if (!row) return { cancelReason: null, cancelType: null };
    const isInstitutional = String(row.reason || '').startsWith('Institutional Leave:');
    return {
        cancelReason: row.resolved_reason || (isInstitutional ? 'Institutional Leave' : row.reason || 'Class cancelled'),
        cancelType: isInstitutional ? 'institutional' : 'manual',
    };
}

function computeClassStatus(
    schedule: any,
    dateKey: string,
    cancellation: any,
    marked: any,
    now = new Date(),
    groupProgress?: { activeCount: number; markedCount: number } | null,
) {
    // Individual exemptions affect only those students, not the class/session
    // status shown on dashboards.
    if (cancellation && cancellationStudents(cancellation).length > 0 && cancellationStandards(cancellation).length === 0) {
        cancellation = null;
    }
    const rawStandards = parseStandardList(schedule.standards);
    const scheduleStandards = deriveScheduleDbStandards(schedule, rawStandards);
    const cancelledStandards = cancellationStandards(cancellation);
    const fullCancellation = isFullCancellation(cancellation)
        || (scheduleStandards.length > 0 && cancelledStandards.length > 0 && scheduleStandards.every(std => cancelledStandards.includes(std)));
    const partialCancellation = !!cancellation && !fullCancellation;
    const activeStandards = partialCancellation
        ? scheduleStandards.filter(std => !cancelledStandards.includes(std))
        : scheduleStandards;
    const meta = cancellationMeta(cancellation);

    if (fullCancellation) {
        return {
            schedule_id: schedule.id,
            date: dateKey,
            status: 'cancelled',
            statusLabel: meta.cancelType === 'institutional' ? 'Cancelled by Institutional Leave' : 'Cancelled',
            isCancelled: true,
            isPartialCancellation: false,
            isInstitutionWide: cancelledStandards.length === 0,
            cancelReason: meta.cancelReason,
            cancelType: meta.cancelType,
            activeStandards: [],
            cancelledStandards,
        };
    }

    if (partialCancellation) {
        return {
            schedule_id: schedule.id,
            date: dateKey,
            status: 'partial_cancelled',
            statusLabel: 'Some Standards Cancelled',
            isCancelled: true,
            isPartialCancellation: true,
            isInstitutionWide: false,
            cancelReason: meta.cancelReason,
            cancelType: meta.cancelType,
            activeStandards,
            cancelledStandards,
            markedRosterCount: groupProgress?.markedCount ?? (marked ? 1 : 0),
            activeRosterCount: groupProgress?.activeCount ?? activeStandards.length,
        };
    }

    if (groupProgress && groupProgress.activeCount > 1 && groupProgress.markedCount > 0 && groupProgress.markedCount < groupProgress.activeCount) {
        return {
            schedule_id: schedule.id,
            date: dateKey,
            status: 'partial',
            statusLabel: `Partially Marked (${groupProgress.markedCount}/${groupProgress.activeCount})`,
            isCancelled: false,
            isPartialCancellation: false,
            isInstitutionWide: false,
            cancelReason: null,
            cancelType: null,
            activeStandards,
            cancelledStandards: [],
            markedRosterCount: groupProgress.markedCount,
            activeRosterCount: groupProgress.activeCount,
        };
    }

    if (marked || (groupProgress && groupProgress.activeCount > 0 && groupProgress.markedCount >= groupProgress.activeCount)) {
        return {
            schedule_id: schedule.id,
            date: dateKey,
            status: 'completed',
            statusLabel: 'Completed',
            isCancelled: false,
            isPartialCancellation: false,
            isInstitutionWide: false,
            cancelReason: null,
            cancelType: null,
            activeStandards,
            cancelledStandards: [],
            markedRosterCount: groupProgress?.markedCount,
            activeRosterCount: groupProgress?.activeCount,
        };
    }

    const start = scheduleDateTime(dateKey, schedule.start_time);
    const end = scheduleDateTime(dateKey, schedule.end_time);
    const status = now < start ? 'upcoming' : (now <= end ? 'in_progress' : 'pending');
    return {
        schedule_id: schedule.id,
        date: dateKey,
        status,
        statusLabel: status === 'upcoming' ? 'Upcoming' : (status === 'in_progress' ? 'In Progress' : 'Pending Attendance'),
        isCancelled: false,
        isPartialCancellation: false,
        isInstitutionWide: false,
        cancelReason: null,
        cancelType: null,
        activeStandards,
        cancelledStandards: [],
    };
}

function institutionalLeaveCancellationForSlot(schedule: any, dateKey: string, leaves: any[]) {
    const scheduleStart = scheduleDateTime(dateKey, schedule.start_time);
    const scheduleEnd = scheduleDateTime(dateKey, schedule.end_time);
    const scheduleStandards = deriveScheduleDbStandards(schedule, parseStandardList(schedule.standards));

    for (const leave of leaves) {
        const leaveStart = new Date(leave.start_datetime);
        const leaveEnd = new Date(leave.end_datetime);
        if (!(scheduleStart < leaveEnd && scheduleEnd > leaveStart)) continue;

        let cancelledStandards: string[] | null = null;
        const cancelledStudents = parseStandardList(leave.target_student_ids).map(String).filter(Boolean);
        if (cancelledStudents.length > 0) {
            cancelledStandards = [];
        } else if (!leave.is_entire_institution) {
            const targetStandards = normalizeStandardList(parseStandardList(leave.target_classes));
            const affectedStandards = scheduleStandards.length > 0
                ? targetStandards.filter(std => scheduleStandards.includes(std))
                : targetStandards;

            if (affectedStandards.length === 0) continue;
            cancelledStandards = scheduleStandards.length > 0 && affectedStandards.length === scheduleStandards.length
                ? null
                : affectedStandards;
        }

        return {
            id: `institutional:${leave.id}:${schedule.id}:${dateKey}`,
            schedule_id: schedule.id,
            date: dateKey,
            reason: `Institutional Leave:${leave.id}`,
            resolved_reason: leave.name || 'Institutional Leave',
            cancelled_standards: cancelledStandards,
            cancelled_students: cancelledStudents,
        };
    }

    return null;
}

async function loadInstitutionalLeaveCancellationForSlot(
    queryable: { query: (text: string, params?: any[]) => Promise<{ rows: any[] }> },
    schedule: any,
    dateKey: string,
) {
    const leaves = await queryable.query(
        `SELECT id, name, start_datetime, end_datetime,
                target_classes, target_student_ids, is_entire_institution
         FROM institutional_leaves
         WHERE start_datetime < ($1::date + 1)
           AND end_datetime >= $1::date`,
        [dateKey],
    );
    return institutionalLeaveCancellationForSlot(schedule, dateKey, leaves.rows);
}

// Maps schedule.class_type → the corresponding students.<col> column.
// Centralised so all attendance queries stay in sync.
const MENTOR_COL_MAP: Record<string, 'hifz_mentor_id' | 'school_mentor_id' | 'madrasa_mentor_id'> = {
    hifz:     'hifz_mentor_id',
    school:   'school_mentor_id',
    madrasa:  'madrasa_mentor_id',
    madrassa: 'madrasa_mentor_id',
};

type MentorCountMap = Record<'hifz' | 'school' | 'madrasa', Record<string, number>> & {
    hifzRosterCount?: number | null;
};

// Single-query helper: returns, for one mentor, how many active students of each
// (class_type, standard) they own. Replaces the N+1 COUNT(*) loops that used to
// fire one query per schedule.
async function loadMentorStudentCounts(mentorId: string, academicYearId?: string | null): Promise<MentorCountMap> {
    if (academicYearId) {
        try {
            const grouped = await db.query(
                `WITH configured AS (
                    SELECT id, department, standard
                    FROM attendance_groups
                    WHERE academic_year_id = $2 AND mentor_id = $1
                 ),
                 assigned AS (
                    SELECT gs.student_id, c.department, c.standard
                    FROM configured c
                    JOIN attendance_group_students gs ON gs.group_id = c.id
                    JOIN students s ON s.adm_no = gs.student_id AND s.status = 'active'
                 )
                 SELECT EXISTS(SELECT 1 FROM configured) AS configured,
                        COALESCE(jsonb_agg(assigned) FILTER (WHERE assigned.student_id IS NOT NULL), '[]'::jsonb) AS assignments,
                        (
                            SELECT COUNT(DISTINCT snapshot.student_id)::int
                            FROM student_year_snapshots snapshot
                            JOIN students active_student
                              ON active_student.adm_no = snapshot.student_id
                             AND LOWER(COALESCE(active_student.status, 'active')) = 'active'
                            WHERE snapshot.academic_year_id = $2
                              AND snapshot.hifz_mentor_id = $1
                              AND LOWER(COALESCE(snapshot.status, 'active')) = 'active'
                        ) AS hifz_roster_count
                 FROM assigned`,
                [mentorId, academicYearId],
            );
            if (grouped.rows[0]?.configured) {
                const counts: MentorCountMap = { hifz: {}, school: {}, madrasa: {} };
                const assignments = parseLinkedGroups(grouped.rows[0].assignments);
                for (const row of assignments) {
                    const departmentValue = String(row.department || '').toLowerCase();
                    const department: keyof Pick<MentorCountMap, 'hifz' | 'school' | 'madrasa'> =
                        departmentValue === 'school' ? 'school' :
                        (departmentValue === 'madrasa' || departmentValue === 'madrassa') ? 'madrasa' :
                        'hifz';
                    const standard = normalizeScheduleStandard(String(row.standard || '').trim());
                    if (!standard) continue;
                    counts[department][standard] = (counts[department][standard] || 0) + 1;
                }
                counts.hifzRosterCount = Number(grouped.rows[0]?.hifz_roster_count || 0);
                return counts;
            }
        } catch (error) {
            // Keep attendance available while a legacy group row is corrected.
            console.warn('[attendance] Falling back to mentor assignments:', error);
        }
    }

    const assignmentSql = `
        SELECT s.adm_no, s.standard,
               (s.hifz_mentor_id    = $1) AS is_hifz,
               (s.school_mentor_id  = $1) AS is_school,
               (s.madrasa_mentor_id = $1) AS is_madrasa
        FROM students s
        WHERE s.status = 'active'
          AND s.standard IS NOT NULL
          AND (s.hifz_mentor_id = $1 OR s.school_mentor_id = $1 OR s.madrasa_mentor_id = $1)
          AND NOT EXISTS (
              SELECT 1 FROM mentor_delegations d
              WHERE d.from_staff_id = $1
                AND d.status = 'approved'
                AND (d.student_id IS NULL OR d.student_id = s.adm_no)
          )

        UNION ALL

        SELECT s.adm_no, s.standard,
               (s.hifz_mentor_id    = d.from_staff_id) AS is_hifz,
               (s.school_mentor_id  = d.from_staff_id) AS is_school,
               (s.madrasa_mentor_id = d.from_staff_id) AS is_madrasa
        FROM mentor_delegations d
        JOIN students s ON (
           s.hifz_mentor_id = d.from_staff_id
           OR s.school_mentor_id = d.from_staff_id
           OR s.madrasa_mentor_id = d.from_staff_id
        )
        WHERE d.to_staff_id = $1
          AND d.status = 'approved'
          AND (d.student_id IS NULL OR d.student_id = s.adm_no)
          AND s.status = 'active'
          AND s.standard IS NOT NULL
    `;

    const result = academicYearId
        ? await db.query(
            `WITH assigned AS (${assignmentSql}),
                  canonical_hifz AS (
                    SELECT COUNT(DISTINCT snapshot.student_id)::int AS student_count
                    FROM student_year_snapshots snapshot
                    JOIN students active_student
                      ON active_student.adm_no = snapshot.student_id
                     AND LOWER(COALESCE(active_student.status, 'active')) = 'active'
                    WHERE snapshot.academic_year_id = $2
                      AND snapshot.hifz_mentor_id = $1
                      AND LOWER(COALESCE(snapshot.status, 'active')) = 'active'
                  )
             SELECT assigned.*, canonical_hifz.student_count AS hifz_roster_count
             FROM canonical_hifz
             LEFT JOIN assigned ON TRUE`,
            [mentorId, academicYearId],
        )
        : await db.query(
            `WITH assigned AS (${assignmentSql}) SELECT * FROM assigned`,
            [mentorId],
        );

    const counts: MentorCountMap = { hifz: {}, school: {}, madrasa: {} };
    const seen = { hifz: new Set<string>(), school: new Set<string>(), madrasa: new Set<string>() };
    for (const row of result.rows) {
        if (!row.adm_no) continue;
        const std = row.standard;
        if (row.is_hifz && !seen.hifz.has(`${std}|${row.adm_no}`)) {
            seen.hifz.add(`${std}|${row.adm_no}`);
            counts.hifz[std] = (counts.hifz[std] || 0) + 1;
        }
        if (row.is_school && !seen.school.has(`${std}|${row.adm_no}`)) {
            seen.school.add(`${std}|${row.adm_no}`);
            counts.school[std] = (counts.school[std] || 0) + 1;
        }
        if (row.is_madrasa && !seen.madrasa.has(`${std}|${row.adm_no}`)) {
            seen.madrasa.add(`${std}|${row.adm_no}`);
            counts.madrasa[std] = (counts.madrasa[std] || 0) + 1;
        }
    }
    counts.hifzRosterCount = academicYearId
        ? Number(result.rows[0]?.hifz_roster_count || 0)
        : Object.values(counts.hifz).reduce((sum, count) => sum + count, 0);
    return counts;
}
// Sum students-per-standard for a schedule's normalised standards.
async function getMentorStudentCounts(mentorId: string, academicYearId?: string | null): Promise<MentorCountMap> {
    return cachedResult(
        makeCacheKey('attendance:mentor-student-counts', {
            academic_year_id: academicYearId || 'legacy',
            mentor_id: mentorId,
        }),
        60_000,
        () => loadMentorStudentCounts(mentorId, academicYearId),
    );
}
function countStudentsForSchedule(
    schedule: any,
    counts: MentorCountMap
): number {
    const classType = (schedule.class_type || '').toLowerCase();
    const mentorCol = MENTOR_COL_MAP[classType];
    if (!mentorCol) return 0;

    // class_type → which bucket to look in; "madrassa" maps to madrasa.
    const bucket: 'hifz' | 'school' | 'madrasa' =
        classType === 'school' ? 'school' :
        (classType === 'madrasa' || classType === 'madrassa') ? 'madrasa' :
        'hifz';

    const rawStds: string[] = typeof schedule.standards === 'string'
        ? JSON.parse(schedule.standards || '[]')
        : (schedule.standards || []);

    let total = 0;
    for (const raw of rawStds) {
        const std = normalizeScheduleStandard(raw);
        total += counts[bucket][std] || 0;
    }
    return total;
}

async function prefetchLinkedGroupStudentSets(
    schedules: any[],
    mentorId?: string | null,
    date?: string | null,
): Promise<Map<string, Set<string>>> {
    const groupIds = new Set<string>();
    for (const schedule of schedules) {
        if (mentorId && schedule.mentor_id && schedule.mentor_id !== mentorId) continue;
        const linked = parseLinkedGroups(schedule.attendance_groups);
        for (const group of linked) {
            if (!mentorId || !group.mentor_id || group.mentor_id === mentorId) {
                groupIds.add(group.id);
            }
        }
    }
    const resultMap = new Map<string, Set<string>>();
    if (groupIds.size === 0) return resultMap;

    const roster = await db.query(
        `SELECT DISTINCT gs.group_id::text AS group_id, s.adm_no
         FROM attendance_group_students gs
         JOIN attendance_groups g ON g.id = gs.group_id
         JOIN students s ON s.adm_no = gs.student_id AND s.status = 'active'
         JOIN academic_student_placements p ON p.student_id = s.adm_no
           AND p.academic_year_id = g.academic_year_id AND p.status = 'active'
           AND p.standard = g.standard
           AND (g.department = 'school' OR COALESCE(p.division, '__none') = g.division)
         WHERE gs.group_id = ANY($1::uuid[])
           AND gs.effective_from <= COALESCE($2::date, CURRENT_DATE)
           AND (gs.effective_until IS NULL OR gs.effective_until >= COALESCE($2::date, CURRENT_DATE))`,
        [Array.from(groupIds), date || null],
    );
    for (const row of roster.rows) {
        let members = resultMap.get(row.group_id);
        if (!members) {
            members = new Set<string>();
            resultMap.set(row.group_id, members);
        }
        members.add(row.adm_no);
    }
    return resultMap;
}

async function countStudentsForScheduleWithRules(
    schedule: any,
    counts: MentorCountMap,
    mentorId?: string | null,
    academicYearId?: string | null,
    date?: string | null,
    prefetchedHifzStudentCount?: number | null,
    prefetchedGroupStudents?: Map<string, Set<string>>,
) {
    // A linked attendance group is the authoritative roster for this slot.
    // The same mentor can have different students in Hifz Class 1, 2, and 3.
    const linkedGroups = parseLinkedGroups(schedule.attendance_groups);
    if (linkedGroups.length > 0) {
        if (mentorId && schedule.mentor_id && schedule.mentor_id !== mentorId) return 0;
        const relevantGroups = mentorId
            ? linkedGroups.filter(group => !group.mentor_id || group.mentor_id === mentorId)
            : linkedGroups;
        if (!relevantGroups.length) return 0;
        if (prefetchedGroupStudents) {
            const uniqueStudents = new Set<string>();
            for (const group of relevantGroups) {
                const members = prefetchedGroupStudents.get(group.id);
                if (members) {
                    for (const admNo of members) uniqueStudents.add(admNo);
                }
            }
            return uniqueStudents.size;
        }
        // Never count raw group links: departed pupils and closed memberships
        // remain there intentionally for historical reporting.
        const roster = await db.query(
            `SELECT COUNT(DISTINCT s.adm_no)::int AS count
             FROM attendance_group_students gs
             JOIN attendance_groups g ON g.id = gs.group_id
             JOIN students s ON s.adm_no = gs.student_id AND s.status = 'active'
             JOIN academic_student_placements p ON p.student_id = s.adm_no
               AND p.academic_year_id = g.academic_year_id AND p.status = 'active'
               AND p.standard = g.standard
               AND (g.department = 'school' OR COALESCE(p.division, '__none') = g.division)
             WHERE gs.group_id = ANY($1::uuid[])
               AND gs.effective_from <= COALESCE($2::date, CURRENT_DATE)
               AND (gs.effective_until IS NULL OR gs.effective_until >= COALESCE($2::date, CURRENT_DATE))`,
            [relevantGroups.map(group => group.id), date || null],
        );
        return Number(roster.rows[0]?.count || 0);
    }

    const rosterMentorId = mentorId || schedule.mentor_id || null;
    if (isHifzSchedule(schedule) && academicYearId && rosterMentorId) {
        if (mentorId && schedule.mentor_id && schedule.mentor_id !== mentorId) return 0;
        if (prefetchedHifzStudentCount !== null && prefetchedHifzStudentCount !== undefined) {
            return prefetchedHifzStudentCount;
        }
        const students = await getActiveMentorStudents(db, rosterMentorId, {
            academicYearId,
        });
        return students.length;
    }

    return countStudentsForSchedule(schedule, counts);
}
export const getSchedules = async (req: Request, res: Response) => {
    try {
        const { academic_year_id, show_inactive } = req.query;
        const yearContext = await getAcademicYearContext(db, academic_year_id);
        const effectiveAcademicYearId = yearContext.academicYearId;
        const user = (req as any).user;
        const isMentor = MENTOR_ROLES.includes(user?.role);
        const mentorId = isMentor ? await getStaffId(req) : null;
        if (isMentor && !mentorId) {
            return res.json({ success: true, data: [] });
        }

        const cacheKey = makeCacheKey('attendance:schedules', {
            academic_year_id: effectiveAcademicYearId || 'legacy',
            show_inactive: show_inactive === 'true' ? 'true' : 'false',
            role: user?.role || '',
            staff: mentorId || 'all',
        });
        const cached = getCached<any[]>(cacheKey);
        if (cached) {
            return res.json({ success: true, data: cached });
        }

        // This endpoint returns reusable timetable definitions, not one dated
        // attendance session. Keep dated cancellation/revision state out of this
        // query so it neither needs an unbound date parameter nor depends on the
        // optional mobile-sync schema being installed.
        let query = `SELECT a.*, s.name as mentor_name, s.photo_url as mentor_photo,
                            '0'::text AS session_revision,
                            NULL::jsonb AS attendance_cancellation,
                            ${SCHEDULE_GROUPS_SELECT},
                            c.name as class_setup_name, c.standard as class_standard,
                            c.section as class_section, c.type as class_department
                     FROM attendance_schedules a
                     LEFT JOIN staff s ON a.mentor_id = s.id
                     LEFT JOIN classes c ON a.class_id = c.id`;
        const conditions: string[] = [];
        const params: any[] = [];
        let paramCount = 1;

        if (effectiveAcademicYearId) {
            // Strict year filter: only return schedules explicitly linked to this year.
            // Do NOT include NULL academic_year_id rows — those are old/unlinked records
            // from before year tracking was added and should not bleed into other years.
            conditions.push(`a.academic_year_id = $${paramCount}`);
            params.push(effectiveAcademicYearId);
            paramCount++;
        }

        // By default only show active (non-deleted) schedules
        if (show_inactive !== 'true') {
            conditions.push(`(a.is_deleted = false OR a.is_deleted IS NULL)`);
        }

        if (isControllerRole(req)) {
            conditions.push(`LOWER(a.class_type) = 'school'`);
        }

        if (conditions.length > 0) {
            query += ` WHERE ` + conditions.join(' AND ');
        }
        query += ` ORDER BY day_of_week, start_time`;

        const result = await db.query(query, params);
        const schedules = result.rows;

        if (isMentor) {
            // Batch mentor-standard counts + linked group rosters before scoring schedules.
            const [counts, linkedGroupStudents] = await Promise.all([
                getMentorStudentCounts(mentorId!, effectiveAcademicYearId),
                prefetchLinkedGroupStudentSets(schedules, mentorId),
            ]);

            const filteredSchedules = (await Promise.all(schedules.map(async schedule => {
                const linkedGroups = parseLinkedGroups(schedule.attendance_groups);
                const effectiveStandards = linkedGroups.length > 0
                    ? deriveScheduleDbStandards(schedule, parseStandardList(schedule.standards))
                    : parseStandardList(schedule.standards);
                return {
                    ...schedule,
                    standards: effectiveStandards,
                    student_count: await countStudentsForScheduleWithRules(
                        schedule,
                        counts,
                        mentorId,
                        effectiveAcademicYearId || undefined,
                        undefined,
                        null,
                        linkedGroupStudents,
                    ),
                };
            }))).filter(s => s.student_count > 0);

            setCached(cacheKey, filteredSchedules, 5 * 60_000);
            return res.json({ success: true, data: filteredSchedules });
        }

        // For Admins/Principals, attach expected mentors to each schedule
        const [studentsRes, staffRes] = await Promise.all([
            cachedResult('schedules:students-mentor-stds', 60_000, async () =>
                db.query(
                    `SELECT standard, hifz_mentor_id, school_mentor_id, madrasa_mentor_id FROM students WHERE status = 'active' AND standard IS NOT NULL`,
                )
            ),
            cachedResult('schedules:staff-map', 60_000, async () =>
                db.query(`SELECT id, name FROM staff`)
            ),
        ]);
        const staffMap = new Map(staffRes.rows.map((s: any) => [s.id, s.name]));

        const schedulesWithMentors = schedules.map(schedule => {
            const classType = (schedule.class_type || '').toLowerCase();
            const mentorCol = MENTOR_COL_MAP[classType === 'madrassa' ? 'madrasa' : classType];
            const rawStds = parseStandardList(schedule.standards);
            const linkedGroups = parseLinkedGroups(schedule.attendance_groups);
            const dbStds = deriveScheduleDbStandards(schedule, rawStds, req.query?.group_id);
            const effectiveStandards = linkedGroups.length > 0
                ? deriveScheduleDbStandards(schedule, rawStds)
                : rawStds;
            const mentorStandards = new Map<string, Set<string>>();

            if (mentorCol) {
                for (const student of studentsRes.rows) {
                    if (dbStds.includes(student.standard)) {
                        const mid = student[mentorCol];
                        if (mid) {
                            if (!mentorStandards.has(mid)) mentorStandards.set(mid, new Set<string>());
                            mentorStandards.get(mid)!.add(student.standard);
                        }
                    }
                }
            }

            for (const group of linkedGroups) {
                const groupStd = normalizeScheduleStandard(String(group.standard || ''));
                if (group.mentor_id && groupStd && dbStds.includes(groupStd)) {
                    const mid = String(group.mentor_id);
                    if (!mentorStandards.has(mid)) mentorStandards.set(mid, new Set<string>());
                    mentorStandards.get(mid)!.add(groupStd);
                }
            }

            return {
                ...schedule,
                standards: effectiveStandards,
                expected_mentors: Array.from(mentorStandards.entries()).map(([id, standards]) => ({
                    id,
                    name: staffMap.get(id) || 'Unknown',
                    standards: Array.from(standards),
                }))
            };
        });

        setCached(cacheKey, schedulesWithMentors, 5 * 60_000);
        res.json({ success: true, data: schedulesWithMentors });
    } catch (err: any) {
        console.error('[getSchedules Error]', err);
        const status = err?.code === '22P02' ? 400 : 500;
        res.status(status).json({ success: false, error: err.message });
    }
};

// Returns schedules active on a specific date (used by mentor attendance page)
export const getSchedulesForDate = async (req: Request, res: Response) => {
    try {
        const { date, academic_year_id } = req.query;
        if (!date) return res.status(400).json({ success: false, error: 'date is required (YYYY-MM-DD)' });

        const user = (req as any).user;
        const isMentor = MENTOR_ROLES.includes(user?.role);
        const [yearContext, mentorId] = await Promise.all([
            getAcademicYearContext(db, academic_year_id),
            isMentor ? getStaffId(req) : Promise.resolve(null),
        ]);
        const effectiveAcademicYearId = yearContext.academicYearId;
        const dayOfWeek = dayOfWeekFromDateKey(String(date)); // 0=Sun,1=Mon...6=Sat
        if (isMentor && !mentorId) return res.json({ success: true, data: [] });

        const cacheKey = makeCacheKey('attendance:schedules-for-date', {
            academic_year_id: effectiveAcademicYearId || 'legacy',
            date: String(date),
            role: user?.role || '',
            staff: mentorId || 'all',
        });
        const cached = getCached<any[]>(cacheKey);
        if (cached) return res.json({ success: true, data: cached });

        let query = `SELECT a.*, s.name as mentor_name, s.photo_url as mentor_photo,
                            ${SCHEDULE_GROUPS_SELECT},
                            c.name as class_setup_name, c.standard as class_standard,
                            c.section as class_section, c.type as class_department
                     FROM attendance_schedules a
                     LEFT JOIN staff s ON a.mentor_id = s.id
                     LEFT JOIN classes c ON a.class_id = c.id
                     WHERE a.day_of_week = $1
                       AND (a.is_deleted = false OR a.is_deleted IS NULL)
                       AND a.effective_from <= $2
                       AND (a.effective_until IS NULL OR a.effective_until >= $2)`;
        const params: any[] = [dayOfWeek, date];
        let paramCount = 3;

        if (effectiveAcademicYearId) {
            query += ` AND a.academic_year_id = $${paramCount}`;
            params.push(effectiveAcademicYearId);
            paramCount++;
        }

        query += ` ORDER BY a.start_time`;

        // The schedule topology is identical for every mentor. Cache and dedupe
        // this JSON aggregation independently from mentor-specific counts.
        const baseSchedulesPromise = cachedResult(
            makeCacheKey('attendance:base-schedules-for-date', {
                academic_year_id: effectiveAcademicYearId || 'legacy',
                date: String(date),
            }),
            5 * 60_000,
            async () => (await db.query(query, params)).rows,
        );

        // ── For mentor roles: filter to only schedules where they have students ──
        if (isMentor) {
            const [scheduleRows, counts] = await Promise.all([
                baseSchedulesPromise,
                getMentorStudentCounts(mentorId!, effectiveAcademicYearId),
            ]);
            const linkedGroupStudents = await prefetchLinkedGroupStudentSets(scheduleRows, mentorId, date as string);

            const filteredSchedules = (await Promise.all(scheduleRows.map(async (schedule: any) => {
                const linkedGroups = parseLinkedGroups(schedule.attendance_groups);
                const effectiveStandards = linkedGroups.length > 0
                    ? deriveScheduleDbStandards(schedule, parseStandardList(schedule.standards))
                    : parseStandardList(schedule.standards);
                return {
                    ...schedule,
                    standards: effectiveStandards,
                    student_count: await countStudentsForScheduleWithRules(
                        schedule,
                        counts,
                        mentorId,
                        effectiveAcademicYearId || undefined,
                        date as string,
                        counts.hifzRosterCount ?? null,
                        linkedGroupStudents,
                    ),
                };
            }))).filter((s: any) => s.student_count > 0);

            setCached(cacheKey, filteredSchedules, 60_000);
            return res.json({ success: true, data: filteredSchedules });
        }

        // For Admins/Principals, attach expected mentors to each schedule
        const [rawScheduleRows, studentsRes, staffRes] = await Promise.all([
            baseSchedulesPromise,
            cachedResult('schedules:students-mentor-stds', 60_000, async () =>
                db.query(
                    `SELECT standard, hifz_mentor_id, school_mentor_id, madrasa_mentor_id FROM students WHERE status = 'active' AND standard IS NOT NULL`,
                )
            ),
            cachedResult('schedules:staff-map', 60_000, async () =>
                db.query(`SELECT id, name FROM staff`)
            ),
        ]);
        const scheduleRows = isControllerRole(req)
            ? rawScheduleRows.filter((s: any) => isSchoolClassType(s.class_type))
            : rawScheduleRows;
        const staffMap = new Map(staffRes.rows.map((s: any) => [s.id, s.name]));

        const schedulesWithMentors = scheduleRows.map((schedule: any) => {
            const classType = (schedule.class_type || '').toLowerCase();
            const mentorCol = MENTOR_COL_MAP[classType === 'madrassa' ? 'madrasa' : classType];
            const rawStds = typeof schedule.standards === 'string' ? JSON.parse(schedule.standards || '[]') : (schedule.standards || []);
            const linkedGroups = parseLinkedGroups(schedule.attendance_groups);
            const dbStds = deriveScheduleDbStandards(schedule, rawStds, req.query?.group_id);
            const effectiveStandards = linkedGroups.length > 0
                ? deriveScheduleDbStandards(schedule, rawStds)
                : rawStds;
            const mentorStandards = new Map<string, Set<string>>();

            if (mentorCol) {
                for (const student of studentsRes.rows) {
                    if (dbStds.includes(student.standard)) {
                        const mid = student[mentorCol];
                        if (mid) {
                            if (!mentorStandards.has(mid)) mentorStandards.set(mid, new Set<string>());
                            mentorStandards.get(mid)!.add(student.standard);
                        }
                    }
                }
            }

            for (const group of linkedGroups) {
                const groupStd = normalizeScheduleStandard(String(group.standard || ''));
                if (group.mentor_id && groupStd && dbStds.includes(groupStd)) {
                    const mid = String(group.mentor_id);
                    if (!mentorStandards.has(mid)) mentorStandards.set(mid, new Set<string>());
                    mentorStandards.get(mid)!.add(groupStd);
                }
            }

            return {
                ...schedule,
                standards: effectiveStandards,
                expected_mentors: Array.from(mentorStandards.entries()).map(([id, standards]) => ({
                    id,
                    name: staffMap.get(id) || 'Unknown',
                    standards: Array.from(standards),
                }))
            };
        });

        setCached(cacheKey, schedulesWithMentors, 60_000);
        res.json({ success: true, data: schedulesWithMentors });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
};

export const createSchedule = async (req: Request, res: Response) => {
    const client = await db.getClient();
    try {
        const {
            class_id,
            academic_year_id,
            class_type,
            name,
            standards,
            day_of_week,
            start_time,
            end_time,
            duration_mins,
            effective_from,
            mentor_id,
            group_ids,
            subject_id,
        } = req.body || {};

        const selectedGroupIds = Array.isArray(group_ids)
            ? Array.from(new Set(group_ids.map((id: unknown) => String(id || '').trim()).filter(Boolean)))
            : [];
        const normalizedDay = Number(day_of_week);
        if (!Number.isInteger(normalizedDay) || normalizedDay < 0 || normalizedDay > 6) {
            return res.status(400).json({ success: false, error: 'Select a valid weekday.' });
        }
        if (!start_time || !end_time || String(start_time) >= String(end_time)) {
            return res.status(400).json({ success: false, error: 'End time must be after start time.' });
        }
        if (selectedGroupIds.length > 0 && !academic_year_id) {
            return res.status(400).json({ success: false, error: 'Academic year is required for division schedules.' });
        }

        await client.query('BEGIN');

        const startDate = effective_from || getNextOccurrence(normalizedDay);
        let effectiveClassType = String(class_type || '').toLowerCase();
        let effectiveName = String(name || '').trim() || null;
        let effectiveStandards = Array.isArray(standards) ? normalizeStandardList(standards) : [];
        let effectiveMentorId = mentor_id || null;
        let scheduleGroups: any[] = [];

        if (selectedGroupIds.length > 0) {
            const groupResult = await client.query(
                `SELECT id, academic_year_id, department, standard, division, mentor_id
                 FROM attendance_groups
                 WHERE id = ANY($1::uuid[])
                   AND academic_year_id = $2
                 FOR SHARE`,
                [selectedGroupIds, academic_year_id],
            );
            scheduleGroups = groupResult.rows;
            if (scheduleGroups.length !== selectedGroupIds.length) {
                await client.query('ROLLBACK');
                return res.status(400).json({ success: false, error: 'One or more selected divisions are invalid for this academic year.' });
            }

            const departments = new Set(scheduleGroups.map(group => group.department));
            if (departments.size !== 1) {
                await client.query('ROLLBACK');
                return res.status(400).json({ success: false, error: 'All selected divisions must belong to the same department.' });
            }
            effectiveClassType = scheduleGroups[0].department;

            const groupMentorIds = Array.from(new Set(scheduleGroups.map(group => group.mentor_id).filter(Boolean)));
            if (groupMentorIds.length !== 1) {
                await client.query('ROLLBACK');
                return res.status(400).json({ success: false, error: 'Selected divisions must all have the same teaching mentor.' });
            }
            if (effectiveMentorId && effectiveMentorId !== groupMentorIds[0]) {
                await client.query('ROLLBACK');
                return res.status(400).json({ success: false, error: 'The selected mentor does not match the division mentor.' });
            }
            effectiveMentorId = groupMentorIds[0];
            effectiveStandards = Array.from(new Set(scheduleGroups.map(group => normalizeScheduleStandard(group.standard))));
        }

        if (class_id) {
            const classRes = await client.query(
                `SELECT id, name, type, standard, section
                 FROM classes
                 WHERE id = $1
                   AND ($2::uuid IS NULL OR academic_year_id = $2::uuid)
                   AND COALESCE(is_archived, false) = false`,
                [class_id, academic_year_id || null],
            );
            if (classRes.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(400).json({ success: false, error: 'Select a valid active class before creating timetable.' });
            }
            const classRow = classRes.rows[0];
            effectiveClassType = String(classRow.type || '').toLowerCase();
            effectiveName = effectiveName || classRow.name;
            if (selectedGroupIds.length === 0) {
                effectiveStandards = [classRow.standard].filter(Boolean);
            }
        }

        if (!effectiveClassType || effectiveStandards.length === 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: 'Department and at least one division are required.' });
        }
        if (isControllerRole(req) && !isSchoolClassType(effectiveClassType)) {
            await client.query('ROLLBACK');
            return res.status(403).json({ success: false, error: 'School Controller can only create School attendance schedules.' });
        }
        effectiveName = effectiveName || (effectiveClassType.charAt(0).toUpperCase() + effectiveClassType.slice(1) + ' Class');

        const existingSchedules = await client.query(
            `SELECT a.id, a.class_id, a.name, a.class_type, a.standards, a.start_time, a.end_time, a.mentor_id,
                    COALESCE(array_agg(asg.group_id)
                        FILTER (WHERE asg.group_id IS NOT NULL), ARRAY[]::uuid[]) AS group_ids
             FROM attendance_schedules a
             LEFT JOIN attendance_schedule_groups asg ON asg.schedule_id = a.id
             WHERE a.day_of_week = $1
               AND (a.is_deleted = false OR a.is_deleted IS NULL)
               AND (a.effective_until IS NULL OR a.effective_until >= $2)
               AND ($3::uuid IS NULL OR a.academic_year_id = $3::uuid)
             GROUP BY a.id`,
            [normalizedDay, startDate, academic_year_id || null],
        );

        for (const existing of existingSchedules.rows) {
            if (!(String(start_time) < String(existing.end_time) && String(end_time) > String(existing.start_time))) continue;

            const existingGroupIds = new Set((existing.group_ids || []).map(String));
            const groupCollision = selectedGroupIds.find(groupId => existingGroupIds.has(groupId));
            const sameMentor = Boolean(effectiveMentorId && existing.mentor_id === effectiveMentorId);
            const existingStandards = normalizeStandardList(parseStandardList(existing.standards));
            const standardCollision = effectiveStandards.find(standard => existingStandards.includes(standard));
            const legacyCollision = Boolean(
                standardCollision
                && (selectedGroupIds.length === 0 || existingGroupIds.size === 0)
                && String(existing.class_type || '').toLowerCase() === effectiveClassType
            );

            if (groupCollision || sameMentor || legacyCollision) {
                const reason = sameMentor
                    ? 'The mentor already has another class at this time.'
                    : groupCollision
                        ? 'One of the selected divisions already has a class at this time.'
                        : 'An older timetable entry already covers this standard at this time.';
                await client.query('ROLLBACK');
                return res.status(409).json({
                    success: false,
                    error: 'Time conflict with ' + (existing.name || existing.class_type || 'another class') + '. ' + reason,
                });
            }
        }

        const computedDuration = Number(duration_mins) > 0
            ? Number(duration_mins)
            : (() => {
                const [startHour, startMinute] = String(start_time).split(':').map(Number);
                const [endHour, endMinute] = String(end_time).split(':').map(Number);
                return (endHour * 60 + endMinute) - (startHour * 60 + startMinute);
            })();

        let resolvedSubjectId = subject_id || null;
        if (!resolvedSubjectId && effectiveName) {
            const existingSubjectRes = await client.query(
                `SELECT id FROM attendance_subjects
                 WHERE academic_year_id = $1 AND department = $2 AND LOWER(name) = LOWER($3)
                 LIMIT 1`,
                [academic_year_id, effectiveClassType, effectiveName]
            );
            if (existingSubjectRes.rows.length > 0) {
                resolvedSubjectId = existingSubjectRes.rows[0].id;
            } else {
                const newSubjectRes = await client.query(
                    `INSERT INTO attendance_subjects (academic_year_id, department, name, mentor_id, class_id)
                     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
                    [academic_year_id, effectiveClassType, effectiveName, effectiveMentorId, class_id || null]
                );
                resolvedSubjectId = newSubjectRes.rows[0].id;
            }
        } else if (resolvedSubjectId && !effectiveName) {
            const subjectRes = await client.query(
                `SELECT name FROM attendance_subjects WHERE id = $1 LIMIT 1`,
                [resolvedSubjectId]
            );
            if (subjectRes.rows.length > 0) {
                effectiveName = subjectRes.rows[0].name;
            }
        }

        const result = await client.query(
            `INSERT INTO attendance_schedules
                (class_id, academic_year_id, class_type, name, standards, day_of_week,
                 start_time, end_time, duration_mins, effective_from, mentor_id, subject_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             RETURNING *`,
            [
                class_id || null,
                academic_year_id || null,
                effectiveClassType,
                effectiveName,
                JSON.stringify(effectiveStandards),
                normalizedDay,
                start_time,
                end_time,
                computedDuration,
                startDate,
                effectiveMentorId,
                resolvedSubjectId,
            ],
        );
        const schedule = result.rows[0];

        if (scheduleGroups.length > 0) {
            await client.query(
                `INSERT INTO attendance_schedule_groups
                    (schedule_id, group_id, academic_year_id, department)
                 SELECT $1, id, academic_year_id, department
                 FROM attendance_groups
                 WHERE id = ANY($2::uuid[])
                 ON CONFLICT (schedule_id, group_id) DO NOTHING`,
                [schedule.id, selectedGroupIds],
            );
        }

        await client.query('COMMIT');
        invalidateCacheByPrefix('attendance:');
        invalidateCacheByPrefix('reports:management-');
        return res.status(201).json({
            success: true,
            data: {
                ...schedule,
                attendance_groups: scheduleGroups,
            },
        });
    } catch (err: any) {
        await client.query('ROLLBACK').catch(() => undefined);
        const status = err?.code === '22P02' ? 400 : 500;
        return res.status(status).json({ success: false, error: err.message });
    } finally {
        client.release();
    }
};

export const copyScheduleDay = async (req: Request, res: Response) => {
    const client = await db.getClient();
    try {
        const {
            academic_year_id,
            class_type,
            mentor_id,
            source_day,
            target_day,
            effective_from,
        } = req.body || {};
        const sourceDay = Number(source_day);
        const targetDay = Number(target_day);
        const department = String(class_type || '').toLowerCase() === 'madrassa'
            ? 'madrasa'
            : String(class_type || '').toLowerCase();

        if (!academic_year_id || !mentor_id) {
            return res.status(400).json({ success: false, error: 'Academic year and mentor are required.' });
        }
        if (!['hifz', 'school', 'madrasa'].includes(department)) {
            return res.status(400).json({ success: false, error: 'Select a valid department.' });
        }
        if (isControllerRole(req) && department !== 'school') {
            return res.status(403).json({ success: false, error: 'School Controller can only manage School schedules.' });
        }
        if (!Number.isInteger(sourceDay) || sourceDay < 0 || sourceDay > 6
            || !Number.isInteger(targetDay) || targetDay < 0 || targetDay > 6) {
            return res.status(400).json({ success: false, error: 'Select valid source and target weekdays.' });
        }
        if (sourceDay === targetDay) {
            return res.status(400).json({ success: false, error: 'Source and target weekdays must be different.' });
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(effective_from || ''))) {
            return res.status(400).json({ success: false, error: 'Select a valid effective date.' });
        }

        await client.query('BEGIN');

        const sourceResult = await client.query(
            `SELECT a.*,
                    COALESCE((
                        SELECT array_agg(asg.group_id ORDER BY asg.group_id)
                        FROM attendance_schedule_groups asg
                        WHERE asg.schedule_id = a.id
                    ), ARRAY[]::uuid[]) AS group_ids
             FROM attendance_schedules a
             WHERE a.academic_year_id = $1::uuid
               AND a.mentor_id = $2::uuid
               AND (CASE WHEN LOWER(a.class_type) = 'madrassa' THEN 'madrasa' ELSE LOWER(a.class_type) END) = $3
               AND a.day_of_week = $4
               AND (a.is_deleted = false OR a.is_deleted IS NULL)
               AND (a.effective_until IS NULL OR a.effective_until >= $5::date)
             ORDER BY a.start_time, a.end_time, a.id
             FOR SHARE`,
            [academic_year_id, mentor_id, department, sourceDay, effective_from],
        );
        if (sourceResult.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: 'The selected source day has no active classes to copy.' });
        }

        const existingResult = await client.query(
            `SELECT a.id, a.class_id, a.name, a.class_type, a.standards, a.start_time, a.end_time, a.mentor_id,
                    COALESCE((
                        SELECT array_agg(asg.group_id ORDER BY asg.group_id)
                        FROM attendance_schedule_groups asg
                        WHERE asg.schedule_id = a.id
                    ), ARRAY[]::uuid[]) AS group_ids
             FROM attendance_schedules a
             WHERE a.academic_year_id = $1::uuid
               AND a.day_of_week = $2
               AND (a.is_deleted = false OR a.is_deleted IS NULL)
               AND (a.effective_until IS NULL OR a.effective_until >= $3::date)
             FOR SHARE`,
            [academic_year_id, targetDay, effective_from],
        );

        const sourceIdsToCopy: string[] = [];
        let skippedCount = 0;

        for (const source of sourceResult.rows) {
            const sourceGroupIds = new Set<string>((source.group_ids || []).map(String));
            const sourceStandards = normalizeStandardList(parseStandardList(source.standards));
            let alreadyExists = false;

            for (const existing of existingResult.rows) {
                const existingGroupIds = new Set<string>((existing.group_ids || []).map(String));
                const existingDepartment = String(existing.class_type || '').toLowerCase() === 'madrassa'
                    ? 'madrasa'
                    : String(existing.class_type || '').toLowerCase();
                const existingStandards = normalizeStandardList(parseStandardList(existing.standards));
                const sameGroups = sourceGroupIds.size === existingGroupIds.size
                    && Array.from(sourceGroupIds).every(groupId => existingGroupIds.has(groupId));
                const sameStandards = sourceStandards.length === existingStandards.length
                    && sourceStandards.every(standard => existingStandards.includes(standard));
                const sameMentor = existing.mentor_id === mentor_id;
                const sameClass = String(existing.class_id || '') === String(source.class_id || '')
                    && String(existing.name || '') === String(source.name || '')
                    && existingDepartment === department;
                const sameTime = String(existing.start_time) === String(source.start_time)
                    && String(existing.end_time) === String(source.end_time);

                if (sameMentor && sameClass && sameTime && sameGroups
                    && (sourceGroupIds.size > 0 || sameStandards)) {
                    alreadyExists = true;
                    break;
                }

                const overlaps = String(source.start_time) < String(existing.end_time)
                    && String(source.end_time) > String(existing.start_time);
                if (!overlaps) continue;

                const groupCollision = Array.from(sourceGroupIds).some(groupId => existingGroupIds.has(groupId));
                const legacyCollision = existingDepartment === department
                    && (sourceGroupIds.size === 0 || existingGroupIds.size === 0)
                    && sourceStandards.some(standard => existingStandards.includes(standard));

                if (sameMentor || groupCollision || legacyCollision) {
                    await client.query('ROLLBACK');
                    const reason = sameMentor
                        ? 'The mentor already has a class at this time.'
                        : groupCollision
                            ? 'One of the copied division rosters already has a class at this time.'
                            : 'An older timetable entry already covers this standard at this time.';
                    return res.status(409).json({
                        success: false,
                        error: 'Cannot copy ' + (source.name || 'class') + ' to the target day. ' + reason,
                    });
                }
            }

            if (alreadyExists) skippedCount += 1;
            else sourceIdsToCopy.push(source.id);
        }

        if (sourceIdsToCopy.length === 0) {
            await client.query('ROLLBACK');
            return res.json({
                success: true,
                data: { copied_count: 0, skipped_count: skippedCount, schedule_ids: [] },
                message: 'The target day already contains all selected classes.',
            });
        }

        const copyResult = await client.query(
            `WITH source AS MATERIALIZED (
                SELECT attendance_schedules.*, gen_random_uuid() AS copied_id
                FROM attendance_schedules
                WHERE id = ANY($1::uuid[])
             ), inserted AS (
                INSERT INTO attendance_schedules
                    (id, class_id, academic_year_id, class_type, name, standards, day_of_week,
                     start_time, end_time, duration_mins, effective_from, effective_until,
                     mentor_id, is_deleted, subject_id)
                SELECT copied_id, class_id, academic_year_id, class_type, name,
                       COALESCE((
                           SELECT jsonb_agg(DISTINCT ag.standard)
                           FROM attendance_schedule_groups asg
                           JOIN attendance_groups ag ON ag.id = asg.group_id
                           WHERE asg.schedule_id = source.id
                       ), source.standards),
                       $2,
                       start_time, end_time, duration_mins, $3::date, NULL,
                       mentor_id, false, subject_id
                FROM source
                ORDER BY start_time, end_time, id
                RETURNING id, name, class_type, start_time, end_time
             ), linked AS (
                INSERT INTO attendance_schedule_groups
                    (schedule_id, group_id, academic_year_id, department)
                SELECT source.copied_id, asg.group_id, asg.academic_year_id, asg.department
                FROM source
                JOIN inserted ON inserted.id = source.copied_id
                JOIN attendance_schedule_groups asg ON asg.schedule_id = source.id
                ON CONFLICT (schedule_id, group_id) DO NOTHING
                RETURNING schedule_id
             )
             SELECT COUNT(*)::int AS copied_count,
                    COALESCE(jsonb_agg(id ORDER BY start_time, end_time), '[]'::jsonb) AS schedule_ids,
                    (SELECT COUNT(*)::int FROM linked) AS copied_roster_count
             FROM inserted`,
            [sourceIdsToCopy, targetDay, effective_from],
        );

        await client.query('COMMIT');
        invalidateCacheByPrefix('attendance:');
        invalidateCacheByPrefix('reports:management-');
        return res.status(201).json({
            success: true,
            data: { ...copyResult.rows[0], skipped_count: skippedCount },
            message: String(copyResult.rows[0]?.copied_count || 0) + ' timetable classes copied.',
        });
    } catch (err: any) {
        await client.query('ROLLBACK').catch(() => undefined);
        const status = err?.code === '22P02' ? 400 : 500;
        return res.status(status).json({ success: false, error: err.message });
    } finally {
        client.release();
    }
};

/**
 * Edit a weekly schedule in place while preserving every attendance mark.
 *
 * All fields (`start_time`, `end_time`, `name`, `group_ids`) update on the
 * existing row. Attendance marks live in a separate table keyed by
 * `(student_id, schedule_id, date)` — nothing about a time or roster edit
 * touches them, so historical attendance is naturally preserved.
 *
 * Trade-off: reports from past dates render with the current time (not the
 * time that was in effect on that date). This matches how schools track
 * "the class" as a single ongoing entity rather than versioned per edit.
 *
 * The endpoint issues only the writes that actually changed and runs in a
 * single transaction.
 */
export const updateSchedule = async (req: Request, res: Response) => {
    const client = await db.getClient();
    try {
        const { id } = req.params;
        const {
            start_time,
            end_time,
            name,
            group_ids,
        } = req.body || {};

        const existingRes = await client.query(
            `SELECT a.id, a.academic_year_id, a.class_id, a.class_type, a.name, a.standards,
                    a.day_of_week, a.start_time, a.end_time, a.duration_mins, a.effective_from,
                    a.effective_until, a.mentor_id, a.subject_id, a.is_deleted,
                    COALESCE(array_agg(asg.group_id) FILTER (WHERE asg.group_id IS NOT NULL), ARRAY[]::uuid[]) AS group_ids
             FROM attendance_schedules a
             LEFT JOIN attendance_schedule_groups asg ON asg.schedule_id = a.id
             WHERE a.id = $1
             GROUP BY a.id`,
            [id],
        );
        if (existingRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Schedule not found.' });
        }
        const existing = existingRes.rows[0];
        if (isControllerRole(req) && !isSchoolClassType(existing.class_type)) {
            return res.status(403).json({ success: false, error: 'School Controller can only edit School schedules.' });
        }
        if (existing.is_deleted) {
            return res.status(400).json({ success: false, error: 'This class is already deactivated.' });
        }

        // Normalise inputs — undefined means "no change".
        const nextStart = start_time !== undefined ? String(start_time) : String(existing.start_time);
        const nextEnd = end_time !== undefined ? String(end_time) : String(existing.end_time);
        const nextName = name !== undefined ? String(name).trim() : String(existing.name || '').trim();
        const nextGroupIds = Array.isArray(group_ids)
            ? Array.from(new Set(group_ids.map((g: unknown) => String(g || '').trim()).filter(Boolean)))
            : (existing.group_ids || []).map(String);

        if (!nextStart || !nextEnd || nextStart >= nextEnd) {
            return res.status(400).json({ success: false, error: 'End time must be after start time.' });
        }
        if (!nextName) {
            return res.status(400).json({ success: false, error: 'Class name cannot be empty.' });
        }

        // Postgres returns TIME as HH:MM:SS; the client sends HH:MM. Compare on HH:MM.
        const oldStartHm = String(existing.start_time).slice(0, 5);
        const oldEndHm = String(existing.end_time).slice(0, 5);
        const timeChanged = nextStart.slice(0, 5) !== oldStartHm || nextEnd.slice(0, 5) !== oldEndHm;

        const existingGroupSet = new Set((existing.group_ids || []).map(String));
        const nextGroupSet = new Set(nextGroupIds);
        const groupsChanged = existingGroupSet.size !== nextGroupSet.size
            || Array.from(nextGroupSet).some(gid => !existingGroupSet.has(gid));
        const nameChanged = nextName !== String(existing.name || '').trim();

        // If the group_ids differ, validate them (department + mentor consistency).
        let validatedGroups: any[] = [];
        if (groupsChanged) {
            if (nextGroupIds.length === 0) {
                return res.status(400).json({ success: false, error: 'At least one division must remain linked to the class.' });
            }
            const groupRes = await client.query(
                `SELECT id, academic_year_id, department, standard, division, mentor_id
                 FROM attendance_groups
                 WHERE id = ANY($1::uuid[])
                   AND academic_year_id = $2`,
                [nextGroupIds, existing.academic_year_id],
            );
            validatedGroups = groupRes.rows;
            if (validatedGroups.length !== nextGroupIds.length) {
                return res.status(400).json({ success: false, error: 'One or more divisions are invalid for this academic year.' });
            }
            const departments = new Set(validatedGroups.map(g => g.department));
            if (departments.size !== 1 || departments.values().next().value !== String(existing.class_type)) {
                return res.status(400).json({ success: false, error: 'All divisions must stay in the same department as the class.' });
            }
            const groupMentorIds = Array.from(new Set(validatedGroups.map(g => g.mentor_id).filter(Boolean)));
            if (groupMentorIds.length !== 1 || (existing.mentor_id && groupMentorIds[0] !== existing.mentor_id)) {
                return res.status(400).json({ success: false, error: 'All divisions must share the class\'s current teaching mentor.' });
            }
        }

        // Reject a time collision with a DIFFERENT class on the same day/mentor.
        if (timeChanged) {
            const conflictRes = await client.query(
                `SELECT a.id, a.name
                 FROM attendance_schedules a
                 WHERE a.day_of_week = $1
                   AND a.id <> $2
                   AND (a.is_deleted = false OR a.is_deleted IS NULL)
                   AND (a.effective_until IS NULL OR a.effective_until >= CURRENT_DATE)
                   AND ($3::uuid IS NULL OR a.academic_year_id = $3::uuid)
                   AND a.mentor_id = $4
                   AND $5::time < a.end_time
                   AND $6::time > a.start_time`,
                [existing.day_of_week, id, existing.academic_year_id, existing.mentor_id, nextStart, nextEnd],
            );
            if (conflictRes.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    error: 'Time conflict with ' + (conflictRes.rows[0].name || 'another class') + ' on the same day.',
                });
            }
        }

        await client.query('BEGIN');

        // ── In-place update: touch only the fields that changed. Attendance
        // marks reference schedule_id + student_id + date, so no history is
        // affected by editing time, name, or roster links.
        if (timeChanged) {
            const [sh, sm] = nextStart.split(':').map(Number);
            const [eh, em] = nextEnd.split(':').map(Number);
            const newDuration = (eh * 60 + em) - (sh * 60 + sm);
            await client.query(
                `UPDATE attendance_schedules
                 SET start_time = $1, end_time = $2, duration_mins = $3
                 WHERE id = $4`,
                [nextStart, nextEnd, newDuration, id],
            );
        }

        if (nameChanged) {
            await client.query(
                `UPDATE attendance_schedules SET name = $1 WHERE id = $2`,
                [nextName, id],
            );
            if (existing.subject_id) {
                // Rename the linked subject too so future references match.
                await client.query(
                    `UPDATE attendance_subjects SET name = $1 WHERE id = $2`,
                    [nextName, existing.subject_id],
                );
            }
        }

        if (groupsChanged) {
            const nextStandards = Array.from(new Set(
                validatedGroups.map(g => normalizeScheduleStandard(String(g.standard || ''))).filter(Boolean),
            ));
            if (nextStandards.length > 0) {
                await client.query(
                    `UPDATE attendance_schedules SET standards = $1 WHERE id = $2`,
                    [JSON.stringify(nextStandards), id],
                );
            }
            const toRemove = Array.from(existingGroupSet).filter(gid => !nextGroupSet.has(gid));
            const toAdd = Array.from(nextGroupSet).filter(gid => !existingGroupSet.has(gid));
            if (toRemove.length > 0) {
                await client.query(
                    `DELETE FROM attendance_schedule_groups
                     WHERE schedule_id = $1 AND group_id = ANY($2::uuid[])`,
                    [id, toRemove],
                );
            }
            if (toAdd.length > 0) {
                await client.query(
                    `INSERT INTO attendance_schedule_groups
                        (schedule_id, group_id, academic_year_id, department)
                     SELECT $1, id, academic_year_id, department
                     FROM attendance_groups
                     WHERE id = ANY($2::uuid[])
                     ON CONFLICT (schedule_id, group_id) DO NOTHING`,
                    [id, toAdd],
                );
            }
        }

        await client.query('COMMIT');
        const anyChange = timeChanged || nameChanged || groupsChanged;
        if (anyChange) {
            invalidateCacheByPrefix('attendance:');
            invalidateCacheByPrefix('reports:management-');
        }
        return res.json({
            success: true,
            message: anyChange
                ? 'Class updated. All past attendance is preserved.'
                : 'No changes.',
            data: {
                id,
                name: nextName,
                start_time: nextStart,
                end_time: nextEnd,
                group_ids: nextGroupIds,
            },
        });
    } catch (err: any) {
        await client.query('ROLLBACK').catch(() => undefined);
        const status = err?.code === '22P02' ? 400 : 500;
        return res.status(status).json({ success: false, error: err.message });
    } finally {
        client.release();
    }
};

export const deleteSchedule = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const today = new Date().toISOString().split('T')[0];
        const existingRes = await db.query('SELECT id, class_type FROM attendance_schedules WHERE id = $1', [id]);
        if (existingRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Schedule not found.' });
        }
        if (isControllerRole(req) && !isSchoolClassType(existingRes.rows[0].class_type)) {
            return res.status(403).json({ success: false, error: 'School Controller can only deactivate School schedules.' });
        }

        // Soft-delete: set effective_until to today and mark as deleted
        // This preserves all past attendance data
        await db.query(
            `UPDATE attendance_schedules
             SET effective_until = $1, is_deleted = true
             WHERE id = $2`,
            [today, id]
        );
        invalidateCacheByPrefix('attendance:');
        invalidateCacheByPrefix('reports:management-');
        res.json({ success: true, message: 'Schedule deactivated. Past attendance data preserved.' });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
};

export const getDashboardData = async (req: Request, res: Response) => {
    try {
        const { start_date, end_date, academic_year_id } = req.query;
        if (!start_date || !end_date) return res.status(400).json({ success: false, error: "Dates required" });

        const yearContext = await getAcademicYearContext(db, academic_year_id);
        const effectiveAcademicYearId = yearContext.academicYearId;
        const user = (req as any).user;
        const mentorId = MENTOR_ROLES.includes(user?.role) ? await getStaffId(req) : null;
        const dashboardCacheKey = makeCacheKey('attendance:dashboard', {
            start_date,
            end_date,
            academic_year_id: effectiveAcademicYearId || 'legacy',
            role: user?.role || '',
            staff: MENTOR_ROLES.includes(user?.role) ? (mentorId || user.id || '') : 'all',
        });
        const cachedDashboard = getCached<any>(dashboardCacheKey);
        if (cachedDashboard) {
            return res.json({ success: true, ...cachedDashboard });
        }

        const cancelsPromise = db.query(
            `SELECT c.*,
                    COALESCE(il.name, CASE WHEN c.reason LIKE 'Institutional Leave:%' THEN 'Institutional Leave' ELSE c.reason END) AS resolved_reason
             FROM attendance_cancellations c
             LEFT JOIN institutional_leaves il ON c.reason = ('Institutional Leave:' || il.id::text)
             WHERE c.date >= $1 AND c.date <= $2`,
            [start_date, end_date]
        );

        let marksPromise: Promise<{ rows: any[] }>;
        if (MENTOR_ROLES.includes(user?.role)) {
            // Mentors only see their own marks — so "Marked" status is per-mentor
            marksPromise = db.query(
                'SELECT * FROM attendance_marks WHERE date >= $1 AND date <= $2 AND marked_by = $3',
                [start_date, end_date, mentorId || user.id]
            );
        } else {
            // Admin/Principal: see all marks (session shown as completed if anyone marked it)
            marksPromise = db.query(
                'SELECT * FROM attendance_marks WHERE date >= $1 AND date <= $2',
                [start_date, end_date]
            );
        }

        const scheduleParams: any[] = [start_date, end_date];
        let scheduleQuery = `SELECT a.id, a.class_type, a.standards, a.day_of_week, a.start_time, a.end_time,
                    COALESCE((
                        SELECT jsonb_agg(
                            jsonb_build_object('id', ag.id, 'standard', ag.standard)
                            ORDER BY ag.standard, ag.division
                        )
                        FROM attendance_schedule_groups asg
                        JOIN attendance_groups ag ON ag.id = asg.group_id
                        WHERE asg.schedule_id = a.id
                    ), '[]'::jsonb) AS attendance_groups
             FROM attendance_schedules a
             WHERE (a.is_deleted = false OR a.is_deleted IS NULL)
               AND a.effective_from <= $2::date
               AND (a.effective_until IS NULL OR a.effective_until >= $1::date)`;
        if (effectiveAcademicYearId) {
            scheduleParams.push(effectiveAcademicYearId);
            scheduleQuery += ` AND a.academic_year_id = $${scheduleParams.length}`;
        }
        if (isControllerRole(req)) {
            scheduleQuery += ` AND LOWER(a.class_type) = 'school'`;
        }
        const schedulesPromise = db.query(scheduleQuery, scheduleParams);

        const groupMarksParams: any[] = [start_date, end_date];
        let groupMarksSql = `SELECT sam.schedule_id::text AS schedule_id,
                    sam.date::text AS date,
                    asg.group_id::text AS group_id,
                    COUNT(DISTINCT sam.student_id)::int AS marked_count
             FROM student_attendance_marks sam
             JOIN attendance_schedule_groups asg ON asg.schedule_id = sam.schedule_id
             JOIN attendance_groups g ON g.id = asg.group_id
             JOIN attendance_group_students gs
               ON gs.group_id = asg.group_id
              AND gs.student_id = sam.student_id
              AND gs.effective_from <= sam.date
              AND (gs.effective_until IS NULL OR gs.effective_until >= sam.date)
             JOIN attendance_schedules sched ON sched.id = sam.schedule_id
             JOIN students st ON st.adm_no = sam.student_id AND st.status = 'active'
             JOIN academic_student_placements p
               ON p.student_id = st.adm_no
              AND p.academic_year_id = g.academic_year_id
              AND p.status = 'active'
              AND p.standard = g.standard
              AND (g.department = 'school' OR COALESCE(p.division, '__none') = g.division)
             WHERE sam.date >= $1::date
               AND sam.date <= $2::date`;
        if (effectiveAcademicYearId) {
            groupMarksParams.push(effectiveAcademicYearId);
            groupMarksSql += ` AND sched.academic_year_id = $${groupMarksParams.length}`;
        }
        if (isControllerRole(req)) {
            groupMarksSql += ` AND LOWER(sched.class_type) = 'school'`;
        }
        if (MENTOR_ROLES.includes(user?.role)) {
            groupMarksParams.push(mentorId || user.id);
            groupMarksSql += ` AND sam.marked_by = $${groupMarksParams.length}`;
        }
        groupMarksSql += ` GROUP BY sam.schedule_id, sam.date, asg.group_id`;
        const groupMarksPromise = db.query(groupMarksSql, groupMarksParams).catch(() => ({ rows: [] as any[] }));

        const institutionalLeavesPromise = db.query(
            `SELECT id, name, start_datetime, end_datetime, target_classes, target_student_ids, is_entire_institution
             FROM institutional_leaves
             WHERE start_datetime < ($2::date + 1)
               AND end_datetime >= $1::date`,
            [start_date, end_date]
        );

        const [cancels, marksQuery, schedulesQuery, institutionalLeavesQuery, groupMarksQuery] = await Promise.all([
            cancelsPromise,
            marksPromise,
            schedulesPromise,
            institutionalLeavesPromise,
            groupMarksPromise,
        ]);
        const cancellationBySlot = new Map(cancels.rows.map((row: any) => [`${row.schedule_id}:${toDateKey(row.date)}`, row]));
        const markBySlot = new Map(marksQuery.rows.map((row: any) => [`${row.schedule_id}:${toDateKey(row.date)}`, row]));
        const groupMarkCountBySlot = new Map<string, number>();
        for (const gm of groupMarksQuery.rows) {
            groupMarkCountBySlot.set(`${gm.schedule_id}:${toDateKey(gm.date)}:${gm.group_id}`, Number(gm.marked_count || 0));
        }
        const classStatuses: any[] = [];
        const virtualCancellations: any[] = [];

        for (const dateKey of dateKeysBetween(String(start_date), String(end_date))) {
            const dayOfWeek = dayOfWeekFromDateKey(dateKey);
            for (const schedule of schedulesQuery.rows) {
                if (Number(schedule.day_of_week) !== dayOfWeek) continue;
                const slotKey = `${schedule.id}:${dateKey}`;
                const persistedRow = cancellationBySlot.get(slotKey);
                const cancellation = persistedRow?.is_restored
                    ? null
                    : persistedRow || institutionalLeaveCancellationForSlot(schedule, dateKey, institutionalLeavesQuery.rows);
                if (cancellation && !persistedRow) {
                    virtualCancellations.push(cancellation);
                }
                const linkedGroups = parseLinkedGroups(schedule.attendance_groups);
                let groupProgress: { activeCount: number; markedCount: number } | null = null;
                if (linkedGroups.length > 0) {
                    const activeGroups = linkedGroups.filter((group: any) => !isStandardCancelled(cancellation, String(group.standard || '')));
                    const markedActiveGroups = activeGroups.filter(
                        (group: any) => (groupMarkCountBySlot.get(`${schedule.id}:${dateKey}:${group.id}`) || 0) > 0,
                    );
                    groupProgress = { activeCount: activeGroups.length, markedCount: markedActiveGroups.length };
                }
                classStatuses.push(computeClassStatus(
                    schedule,
                    dateKey,
                    cancellation,
                    markBySlot.get(slotKey),
                    undefined,
                    groupProgress,
                ));
            }
        }

        const stats = classStatuses.reduce((acc: any, item: any) => {
            acc.total += 1;
            if (item.status === 'completed') acc.completed += 1;
            else if (item.status === 'cancelled') {
                acc.cancelled += 1;
                if (item.cancelType === 'institutional') acc.institutionalCancelled += 1;
                else acc.manualCancelled += 1;
            } else if (item.status === 'partial_cancelled') {
                acc.partialCancelled += 1;
                if (item.cancelType === 'institutional') acc.institutionalCancelled += 1;
                else acc.manualCancelled += 1;
            } else {
                acc.pending += 1;
            }
            return acc;
        }, {
            total: 0,
            completed: 0,
            pending: 0,
            cancelled: 0,
            partialCancelled: 0,
            institutionalCancelled: 0,
            manualCancelled: 0,
        });

        const dashboardPayload = {
            cancellations: [...cancels.rows.filter((row: any) => !row.is_restored), ...virtualCancellations],
            marks: marksQuery.rows,
            group_marks: groupMarksQuery.rows,
            class_statuses: classStatuses,
            stats,
        };
        setCached(dashboardCacheKey, dashboardPayload, 30_000);

        res.json({
            success: true,
            ...dashboardPayload
        });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
};

// Returns which schedule IDs are relevant for a given mentor
// by checking which standards their assigned students are in
export const getMentorSchedules = async (req: Request, res: Response) => {
    try {
        let { mentor_id } = req.query;
        const { academic_year_id } = req.query;
        const yearContext = await getAcademicYearContext(db, academic_year_id);
        const effectiveAcademicYearId = yearContext.academicYearId;
        const user = (req as any).user;
        if (user?.role === 'staff') {
            const resolvedId = await getStaffId(req);
            if (resolvedId) mentor_id = resolvedId;
        }

        if (!mentor_id) return res.status(400).json({ success: false, error: "mentor_id required" });

        // Hifz ownership comes from the same academic-year assignment roster used
        // by My Class and Hifz recording. Placement only supplies display standards.
        const [hifzStudents, otherStudentStds] = await Promise.all([
            getActiveMentorStudents(db, String(mentor_id), {
                academicYearId: effectiveAcademicYearId,
            }),
            db.query(
                `SELECT DISTINCT standard FROM students
                 WHERE status = 'active' AND standard IS NOT NULL
                   AND (school_mentor_id = $1 OR madrasa_mentor_id = $1)`,
                [mentor_id],
            ),
        ]);
        const mentorStudentStds = Array.from(new Set([
            ...hifzStudents.map(student => student.attendance_standard || student.standard),
            ...otherStudentStds.rows.map((row: any) => row.standard),
        ].filter(Boolean).map(standard => normalizeScheduleStandard(String(standard)))));


        // Get all active (non-deleted) schedules for this academic year
        let schedQuery = `SELECT a.id, a.standards, a.class_type, a.mentor_id,
                                 ${SCHEDULE_GROUPS_SELECT}
                          FROM attendance_schedules a
                          WHERE (a.is_deleted = false OR a.is_deleted IS NULL)`;
        const params: any[] = [];
        if (effectiveAcademicYearId) {
            // Strict: only schedules explicitly for this year (no NULL bleed-through)
            schedQuery += ' AND a.academic_year_id = $1';
            params.push(effectiveAcademicYearId);
        }
        if (isControllerRole(req)) {
            schedQuery += ` AND LOWER(a.class_type) = 'school'`;
        }
        const allScheds = await db.query(schedQuery, params);

        const [counts, linkedGroupStudents] = await Promise.all([
            getMentorStudentCounts(mentor_id as string, effectiveAcademicYearId),
            prefetchLinkedGroupStudentSets(allScheds.rows, mentor_id as string),
        ]);

        // A malformed legacy schedule must not make the entire attendance dashboard unavailable.
        // Use its direct roster count as a safe fallback while the schedule can still be corrected.
        const relevantIds = (await Promise.all(allScheds.rows.map(async (sched: any) => {
            try {
                return {
                    id: sched.id,
                    count: await countStudentsForScheduleWithRules(
                        sched,
                        counts,
                        mentor_id as string,
                        effectiveAcademicYearId || undefined,
                        undefined,
                        null,
                        linkedGroupStudents,
                    ),
                };
            } catch (error) {
                console.warn(`[attendance] Could not evaluate mentor schedule ${sched.id}:`, error);
                return { id: sched.id, count: countStudentsForSchedule(sched, counts) };
            }
        })))
            .filter((sched: any) => sched.count > 0)
            .map((sched: any) => sched.id);

        const linkedMentorStandards = allScheds.rows.flatMap((schedule: any) =>
            parseLinkedGroups(schedule.attendance_groups)
                .filter(group => !group.mentor_id || group.mentor_id === mentor_id)
                .map(group => normalizeScheduleStandard(group.standard)),
        );
        const mentorStandards = Array.from(new Set([...mentorStudentStds, ...linkedMentorStandards]));
        res.json({ success: true, schedule_ids: relevantIds, mentor_standards: mentorStandards });
    } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
    }
};

export const getStudentsForSchedule = async (req: Request, res: Response) => {
    try {
        const { date, academic_year_id } = req.query;
        const schedule_id = req.query.schedule_id || req.params.scheduleId;
        let { mentor_id } = req.query;
        const user = (req as any).user;

        if (!schedule_id) return res.status(400).json({ success: false, error: "schedule_id required" });
        const yearContext = await getAcademicYearContext(db, academic_year_id);
        const effectiveRequestAcademicYearId = yearContext.academicYearId;
        const scheduleParams: any[] = [schedule_id, date || null];
        // Schedule/session revisions belong to the native mobile conflict
        // protocol. Web attendance must remain usable before that optional
        // migration is deployed, so expose neutral revisions without selecting
        // either its added column or its table. The mobile sync API performs its
        // own authoritative revision lookup.
        let scheduleQuery = `SELECT a.id, a.name, a.standards, a.class_type, a.start_time, a.end_time,
                                    a.academic_year_id, a.mentor_id,
                                    '1'::text AS mobile_revision,
                                    '0'::text AS session_revision,
                                    ${SCHEDULE_GROUPS_SELECT},
                                    COALESCE((
                                        SELECT jsonb_agg(jsonb_build_object(
                                            'student_id', sam.student_id,
                                            'status', sam.status
                                        ))
                                        FROM student_attendance_marks sam
                                        WHERE sam.schedule_id = a.id
                                          AND sam.date = $2::date
                                    ), '[]'::jsonb) AS saved_marks,
                                    (
                                        SELECT to_jsonb(cancellation)
                                        FROM attendance_cancellations cancellation
                                        WHERE cancellation.schedule_id = a.id
                                          AND cancellation.date = $2::date
                                        LIMIT 1
                                    ) AS attendance_cancellation
                             FROM attendance_schedules a
                             WHERE a.id = $1`;
        if (effectiveRequestAcademicYearId) {
            scheduleParams.push(effectiveRequestAcademicYearId);
            scheduleQuery += ` AND academic_year_id = $${scheduleParams.length}`;
        }

        // ── Phase 1 (parallel): resolve mentor id + load schedule ──
        // Previously these were sequential awaits even though the schedule
        // lookup doesn't depend on the staff id at all.
        const isMentorRole = MENTOR_ROLES.includes(user?.role);
        const [resolvedMentorId, schedRes] = await Promise.all([
            isMentorRole ? getStaffId(req) : Promise.resolve(null),
            db.query(scheduleQuery, scheduleParams),
        ]);

        if (isMentorRole && resolvedMentorId) {
            mentor_id = resolvedMentorId;
        }

        if (schedRes.rows.length === 0) return res.status(404).json({ success: false, error: "Schedule not found" });

        const schedule = schedRes.rows[0];
        const rawStds: string[] = typeof schedule.standards === 'string'
            ? JSON.parse(schedule.standards || '[]')
            : (schedule.standards || []);
        const classType = (schedule.class_type || '').toLowerCase();
        if (isControllerRole(req) && classType !== 'school') {
            return res.status(403).json({ success: false, error: 'School Controller can only access School attendance.' });
        }
        const sessionStartStr = schedule.start_time; // 'HH:mm:ss'
        const sessionEndStr = schedule.end_time; // 'HH:mm:ss'
        const effectiveAcademicYearId = effectiveRequestAcademicYearId || schedule.academic_year_id || null;
        if (isMentorRole && schedule.mentor_id && schedule.mentor_id !== mentor_id) {
            return res.status(403).json({ success: false, error: 'This timetable slot belongs to another mentor.' });
        }

        // Normalize schedule pill-labels → actual student DB values
            const dbStds = deriveScheduleDbStandards(schedule, rawStds, req.query?.group_id);
        const persistedCancellation = schedule.attendance_cancellation;
        const cancellation = persistedCancellation?.is_restored
            ? null
            : persistedCancellation || (date
                ? await loadInstitutionalLeaveCancellationForSlot(db, schedule, String(date).slice(0, 10))
                : null);
        const savedMarks = Array.isArray(schedule.saved_marks) ? schedule.saved_marks : [];
        const activeDbStds = cancellation
            ? dbStds.filter(std => !isStandardCancelled(cancellation, std))
            : dbStds;

        if (date && cancellation && activeDbStds.length === 0) {
            return res.json({
                success: true,
                students: [],
                marks: savedMarks,
                sessionState: {
                    scheduleRevision: Number(schedule.mobile_revision || 1),
                    sessionRevision: Number(schedule.session_revision || 0),
                    rosterStateHash: attendanceRosterStateHash([]),
                },
                cancellation: {
                    is_cancelled: true,
                    cancelled_standards: cancellationStandards(cancellation),
                    reason: cancellation.reason,
                    resolved_reason: cancellation.resolved_reason || null,
                },
            });
        }

        const mentorCol = MENTOR_COL_MAP[classType];

        let permanentStudents: any[] = [];
        let delegatedStudents: any[] = [];
        const attendanceDepartment =
            classType === 'school' ? 'school'
            : (classType === 'madrasa' || classType === 'madrassa') ? 'madrasa'
            : classType === 'hifz' ? 'hifz'
            : null;

        // Explicit schedule groups are authoritative for this individual slot.
        // Only an ungrouped Hifz slot may fall back to the mentor's full roster.
        const linkedGroups = parseLinkedGroups(schedule.attendance_groups);
        const _allRelevantLinkedGroups = mentor_id
            ? linkedGroups.filter(group => !group.mentor_id || group.mentor_id === mentor_id)
            : linkedGroups;
        const _requestedGroupId = String(req.query?.group_id || '').trim() || null;
        const relevantLinkedGroups = _requestedGroupId
            ? _allRelevantLinkedGroups.filter(group => String(group.id) === _requestedGroupId)
            : _allRelevantLinkedGroups;
        if (isMentorRole && linkedGroups.length > 0 && relevantLinkedGroups.length === 0) {
            return res.status(403).json({ success: false, error: 'This timetable roster belongs to another mentor.' });
        }

        const hifzRosterMentorId = schedule.mentor_id || mentor_id || null;
        const hifzAssignmentRoster = isHifzSchedule(schedule)
            && linkedGroups.length === 0
            && hifzRosterMentorId
            && effectiveAcademicYearId
            ? await getActiveMentorStudents(db, String(hifzRosterMentorId), {
                academicYearId: effectiveAcademicYearId,
            })
            : null;
        let configuredGroupRoster: any[] | null = null;
        if (hifzAssignmentRoster === null && linkedGroups.length > 0 && effectiveAcademicYearId) {
            if (isMentorRole && schedule.mentor_id && schedule.mentor_id !== mentor_id) {
                return res.status(403).json({ success: false, error: 'This timetable slot belongs to another mentor.' });
            }
            const groupIds = relevantLinkedGroups.map(group => group.id);
            const groupRoster = groupIds.length > 0 ? await db.query(
                `WITH configured AS (
                    SELECT id
                    FROM attendance_groups
                    WHERE id = ANY($1::uuid[])
                      AND academic_year_id = $2
                 ),
                 assigned AS (
                    SELECT s.adm_no, s.name, p.standard, s.photo_url
                    FROM configured g
                    JOIN attendance_group_students gs ON gs.group_id = g.id
                      AND (gs.effective_until IS NULL OR ($4::date IS NOT NULL AND gs.effective_until >= $4::date))
                      AND ($4::date IS NULL OR gs.effective_from IS NULL OR gs.effective_from <= $4::date)
                    JOIN students s ON s.adm_no = gs.student_id AND s.status = 'active'
                    JOIN academic_student_placements p
                      ON p.student_id = s.adm_no
                     AND p.academic_year_id = $2
                     AND p.status = 'active'
                    WHERE p.standard = ANY($3::text[])
                 )
                 SELECT EXISTS(SELECT 1 FROM configured) AS configured,
                        COALESCE(jsonb_agg(assigned ORDER BY assigned.standard, assigned.name)
                            FILTER (WHERE assigned.adm_no IS NOT NULL), '[]'::jsonb) AS students
                 FROM assigned`,
                [groupIds, effectiveAcademicYearId, activeDbStds, date || null],
            ) : { rows: [{ students: [] }] };
            configuredGroupRoster = groupRoster.rows[0]?.students || [];
        } else if (hifzAssignmentRoster === null && mentor_id && effectiveAcademicYearId && attendanceDepartment) {
            const groupRoster = await db.query(
                `WITH configured AS (
                    SELECT id
                    FROM attendance_groups
                    WHERE academic_year_id = $2
                      AND mentor_id = $1
                      AND department = $3
                      AND standard = ANY($4::text[])
                 ),
                 assigned AS (
                    SELECT s.adm_no, s.name, p.standard, s.photo_url
                    FROM configured g
                    JOIN attendance_group_students gs ON gs.group_id = g.id
                    JOIN students s ON s.adm_no = gs.student_id AND s.status = 'active'
                    JOIN academic_student_placements p
                      ON p.student_id = s.adm_no
                     AND p.academic_year_id = $2
                     AND p.status = 'active'
                    WHERE p.standard = ANY($4::text[])
                 )
                 SELECT EXISTS(SELECT 1 FROM configured) AS configured,
                        COALESCE(jsonb_agg(assigned ORDER BY assigned.standard, assigned.name)
                            FILTER (WHERE assigned.adm_no IS NOT NULL), '[]'::jsonb) AS students
                 FROM assigned`,
                [mentor_id, effectiveAcademicYearId, attendanceDepartment, activeDbStds],
            );
            if (groupRoster.rows[0]?.configured) {
                configuredGroupRoster = groupRoster.rows[0].students || [];
            }
        }
        const ruleEligible = hifzAssignmentRoster === null && configuredGroupRoster === null
            ? await getEligibleHifzStudentsForSchedule({
                schedule,
                academicYearId: effectiveAcademicYearId,
                date: date as string | undefined,
                mentorId: mentor_id as string | undefined,
            })
            : { usedRules: false, students: null };

        if (hifzAssignmentRoster !== null) {
            permanentStudents = hifzAssignmentRoster
                .filter((student: any) => !cancellation || !isStandardCancelled(cancellation, student.standard))
                .map((student: any) => ({ ...student, is_temp: false }));
        } else if (configuredGroupRoster !== null) {
            permanentStudents = configuredGroupRoster
                .filter((student: any) => !cancellation || !isStandardCancelled(cancellation, student.standard))
                .map((student: any) => ({ ...student, is_temp: false }));
        } else if (ruleEligible.usedRules && ruleEligible.students) {
            permanentStudents = ruleEligible.students
                .filter((student: any) => !cancellation || !isStandardCancelled(cancellation, student.standard))
                .map((student: any) => ({ ...student, is_temp: false }));
        } else if (mentor_id && mentorCol) {
            const [permRes, delRes] = await Promise.all([
                db.query(
                    `SELECT adm_no, name, standard, photo_url
                     FROM students
                     WHERE status = 'active'
                       AND standard = ANY($1)
                       AND ${mentorCol} = $2
                       AND NOT EXISTS (
                           SELECT 1 FROM mentor_delegations d
                           WHERE d.from_staff_id = $2
                             AND d.status = 'approved'
                             AND (d.student_id IS NULL OR d.student_id = students.adm_no)
                       )
                     ORDER BY standard, name`,
                    [activeDbStds, mentor_id],
                ),
                db.query(
                    `WITH incoming_delegations AS (
                        SELECT from_staff_id, student_id
                        FROM mentor_delegations
                        WHERE to_staff_id = $1 AND status = 'approved'
                     )
                     SELECT s.adm_no, s.name, s.standard, s.photo_url
                     FROM incoming_delegations d
                     JOIN students s ON s.${mentorCol} = d.from_staff_id
                     WHERE (d.student_id IS NULL OR d.student_id = s.adm_no)
                       AND s.status = 'active'
                       AND s.standard = ANY($2)
                     ORDER BY s.name`,
                    [mentor_id, activeDbStds],
                ).catch((delErr: any) => {
                    console.warn('Delegation query skipped:', delErr.message);
                    return { rows: [] as any[] };
                }),
            ]);

            permanentStudents = permRes.rows.map((student: any) => ({ ...student, is_temp: false }));
            const permanentIds = new Set(permanentStudents.map((student: any) => student.adm_no));
            delegatedStudents = delRes.rows
                .filter((student: any) => !permanentIds.has(student.adm_no))
                .map((student: any) => ({ ...student, is_temp: true }));
        } else {
            const allRes = effectiveAcademicYearId
                ? await db.query(
                    `SELECT s.adm_no, s.name, p.standard, s.photo_url
                     FROM academic_student_placements p
                     JOIN students s ON s.adm_no = p.student_id AND s.status = 'active'
                     WHERE p.academic_year_id = $2
                       AND p.status = 'active'
                       AND p.standard = ANY($1)
                     ORDER BY p.standard, s.name`,
                    [activeDbStds, effectiveAcademicYearId],
                )
                : await db.query(
                    `SELECT adm_no, name, standard, photo_url
                     FROM students
                     WHERE status = 'active' AND standard = ANY($1)
                     ORDER BY standard, name`,
                    [activeDbStds],
                );
            permanentStudents = allRes.rows.map((student: any) => ({ ...student, is_temp: false }));
        }
        const students = [...permanentStudents, ...delegatedStudents];

        let studentsWithLeave = students;
        if (students.length > 0 && date) {
            try {
                const studentIds = students.map((student: any) => student.adm_no);
                const overlappingLeaves = await getLeavesOverlappingSession(
                    studentIds,
                    String(date),
                    sessionStartStr,
                    sessionEndStr,
                );
                const leaveByStudent = new Map<string, any>(
                    overlappingLeaves.map((leave: any) => [leave.student_id, leave]),
                );
                const exemptStudentIds = new Set(cancellationStudents(cancellation));

                studentsWithLeave = students.map((student: any) => {
                    const leave = leaveByStudent.get(student.adm_no);
                    const isInstitutionalExemption = !leave && exemptStudentIds.has(student.adm_no);
                    const isOnCampusLeave = isInstitutionalExemption || ['on-campus', 'internal'].includes(String(leave?.leave_type || '').toLowerCase());
                    const isUnavailable = !!leave || isInstitutionalExemption;
                    return {
                        ...student,
                        is_locked_outside: isUnavailable,
                        went_outside_later: false,
                        leave_start_time: leave?.start_datetime || null,
                        is_on_leave: isOnCampusLeave,
                        leave_type: leave?.leave_type || (isInstitutionalExemption ? 'on-campus' : null),
                        attendance_status: isOnCampusLeave ? 'on_leave' : isUnavailable ? 'outside' : 'pending',
                    };
                });
            } catch (leaveErr: any) {
                // Never fail open: an unknown outside state must block attendance.
                throw new Error('Could not verify student presence: ' + leaveErr.message);
            }
        }

        res.json({
            success: true,
            students: studentsWithLeave,
            marks: savedMarks,
            sessionState: {
                scheduleRevision: Number(schedule.mobile_revision || 1),
                sessionRevision: Number(schedule.session_revision || 0),
                rosterStateHash: attendanceRosterStateHash(studentsWithLeave),
            },
        });
    } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
    }
};


export const markAttendance = async (req: Request, res: Response) => {
    try {
        // Now handles a bulk payload of student_marks
        const { schedule_id, date, student_marks, on_behalf_of, group_id } = req.body;
        const requestedGroupId = String(group_id || '').trim() || null;
        const userRole = (req as any).user.role;
        const userId = (req as any).user.id;
        const [staffId, schedRes, currentYearContext] = await Promise.all([
            getStaffId(req),
            db.query(
                `SELECT a.*, ${SCHEDULE_GROUPS_SELECT}
                 FROM attendance_schedules a
                 WHERE a.id = $1`,
                [schedule_id],
            ),
            getAcademicYearContext(db),
        ]);

        // If an admin/principal is marking on behalf of a specific mentor,
        // store the mark under the mentor's ID so their portal shows it as "Marked"
        const ADMIN_ROLES = ['admin', 'principal', 'vice_principal', 'controller'];
        const effectiveMarkedBy = ADMIN_ROLES.includes(userRole) && on_behalf_of ? on_behalf_of : (staffId || userId);

        if (schedRes.rows.length === 0) return res.status(404).json({ success: false, error: "Schedule not found" });
        const schedule = schedRes.rows[0];
        if (isControllerRole(req) && !isSchoolClassType(schedule.class_type)) {
            return res.status(403).json({ success: false, error: 'School Controller can only mark School attendance.' });
        }
        if (MENTOR_ROLES.includes(userRole) && schedule.mentor_id && schedule.mentor_id !== staffId) {
            return res.status(403).json({
                success: false,
                error: 'This timetable slot belongs to another mentor.',
            });
        }
        // Do not reject an online web save from the globally cached
        // "current year" pointer. The dated schedules endpoint already scopes
        // the session shown to the mentor, and the transaction below rechecks
        // the schedule's effective dates, weekday, deletion and cancellation
        // state under a lock. Using the cached year pointer here caused valid
        // production sessions to return a false 409 during year-cache drift.

        // Outside status is enforced on the server. This protects against stale
        // attendance modals and removes any earlier mark saved before a leave was
        // registered for the same class date.
        const submittedMarks = Array.isArray(student_marks) ? student_marks : [];
        const [existingMarks, cancelCheck, institutionalCancellation] = await Promise.all([
            db.query(
                `SELECT student_id
                 FROM student_attendance_marks
                 WHERE schedule_id = $1 AND date = $2`,
                [schedule_id, date],
            ),
            db.query(
                'SELECT * FROM attendance_cancellations WHERE schedule_id = $1 AND date = $2',
                [schedule_id, date],
            ),
            loadInstitutionalLeaveCancellationForSlot(db, schedule, String(date).slice(0, 10)),
        ]);
        const persistedCheck = cancelCheck.rows[0];
        const cancellation = persistedCheck?.is_restored
            ? null
            : persistedCheck || institutionalCancellation || null;
        if (isFullCancellation(cancellation)) {
            return res.status(400).json({ success: false, error: "Cannot mark attendance for a cancelled class" });
        }
        const leaveCandidateIds = Array.from(new Set([
            ...submittedMarks.map((mark: any) => mark.student_id),
            ...existingMarks.rows.map((mark: any) => mark.student_id),
        ].filter(Boolean)));
        const unavailableLeaves = await getLeavesOverlappingSession(
            leaveCandidateIds,
            date,
            schedule.start_time,
            schedule.end_time,
        );
        const unavailableByStudent = new Map(
            unavailableLeaves.map((leave: any) => [leave.student_id, leave]),
        );
        const cancelledStudentIds = new Set(cancellationStudents(cancellation));
        const marksToPersist = submittedMarks.map((mark: any) => ({
            ...mark,
            status: cancelledStudentIds.has(mark.student_id)
                ? 'Leave'
                : unavailableByStudent.has(mark.student_id)
                ? ['on-campus', 'internal'].includes(String(unavailableByStudent.get(mark.student_id)?.leave_type || '').toLowerCase())
                    ? 'Leave'
                    : 'Outside'
                : mark.status,
        }));
        const submittedIds: string[] = marksToPersist.map((mark: any) => mark.student_id);
        const linkedGroups = parseLinkedGroups(schedule.attendance_groups);
        const rosterAcademicYearId = currentYearContext.academicYearId || schedule.academic_year_id || null;

        // Enforce the roster attached to this exact timetable slot. This stops
        // a full mentor roster from being submitted to a smaller Hifz session.
        if (linkedGroups.length > 0 && submittedIds.length > 0) {
            if (!rosterAcademicYearId) {
                return res.status(409).json({ success: false, error: 'The timetable roster has no academic-year context.' });
            }
            if (requestedGroupId && !linkedGroups.some(group => String(group.id) === requestedGroupId)) {
                return res.status(403).json({
                    success: false,
                    error: 'Access denied: Division roster is not assigned to this timetable session.',
                });
            }
            const scopedLinkedGroups = requestedGroupId
                ? linkedGroups.filter(group => String(group.id) === requestedGroupId)
                : linkedGroups;
            const rosterMentorId = MENTOR_ROLES.includes(userRole)
                ? staffId
                : (ADMIN_ROLES.includes(userRole) && on_behalf_of ? String(on_behalf_of) : null);
            const relevantGroups = rosterMentorId
                ? scopedLinkedGroups.filter(group => !group.mentor_id || group.mentor_id === rosterMentorId)
                : scopedLinkedGroups;
            const groupIds = relevantGroups.map(group => group.id);
            const authorizedGroupStudents = groupIds.length > 0
                ? await db.query(
                    `SELECT DISTINCT gs.student_id
                     FROM attendance_group_students gs
                     JOIN attendance_groups g ON g.id = gs.group_id
                     WHERE gs.group_id = ANY($1::uuid[])
                       AND g.academic_year_id = $2
                       AND gs.student_id = ANY($3::text[])`,
                    [groupIds, rosterAcademicYearId, submittedIds],
                )
                : { rows: [] as any[] };
            const authorizedIds = new Set(authorizedGroupStudents.rows.map((row: any) => row.student_id));
            const unauthorizedIds = submittedIds.filter(id => !authorizedIds.has(id));
            if (unauthorizedIds.length > 0) {
                return res.status(403).json({
                    success: false,
                    error: `Access denied: Student(s) are not assigned to this timetable session: ${unauthorizedIds.join(', ')}`,
                });
            }
        }
        // ── Security Guard: mentor roles may only mark their own students ──
        if (MENTOR_ROLES.includes(userRole) && marksToPersist.length > 0) {
            if (staffId) {
                const classType = (schedule.class_type || '').toLowerCase();
                const mentorColMap: Record<string, string> = {
                    hifz:     'hifz_mentor_id',
                    school:   'school_mentor_id',
                    madrasa:  'madrasa_mentor_id',
                    madrassa: 'madrasa_mentor_id',
                };
                const mentorCol = mentorColMap[classType];
                if (linkedGroups.length === 0 && isHifzSchedule(schedule) && currentYearContext.academicYearId) {
                    const assignedIds = await getActiveMentorStudentIds(db, staffId, {
                        academicYearId: currentYearContext.academicYearId,
                        studentIds: submittedIds,
                        useCache: false,
                    });
                    const unauthorizedIds = submittedIds.filter(id => !assignedIds.has(id));
                    if (unauthorizedIds.length > 0) {
                        return res.status(403).json({
                            success: false,
                            error: `Access denied: Not assigned to student(s): ${unauthorizedIds.join(', ')}`,
                        });
                    }
                } else if (linkedGroups.length === 0 && mentorCol) {
                    // Fetch permanently assigned students
                    const permRes = await db.query(
                        `SELECT adm_no
                         FROM students
                         WHERE adm_no = ANY($1)
                           AND ${mentorCol} = $2
                           AND NOT EXISTS (
                               SELECT 1 FROM mentor_delegations d
                               WHERE d.from_staff_id = $2
                                 AND d.status = 'approved'
                                 AND (d.student_id IS NULL OR d.student_id = students.adm_no)
                           )`,
                        [submittedIds, staffId]
                    );
                    const permIds = new Set(permRes.rows.map((r: any) => r.adm_no));

                    // Fetch delegated students (from mentors who delegated TO the current mentor)
                    let delegatedIds = new Set<string>();
                    try {
                        const delRes = await db.query(
                            `WITH incoming_delegations AS (
                                SELECT from_staff_id, student_id
                                FROM mentor_delegations
                                WHERE to_staff_id = $1
                                  AND status = 'approved'
                             )
                             SELECT s.adm_no
                             FROM incoming_delegations d
                             JOIN students s ON s.${mentorCol} = d.from_staff_id
                             WHERE (d.student_id IS NULL OR d.student_id = s.adm_no)
                               AND s.adm_no = ANY($2)`,
                            [staffId, submittedIds]
                        );
                        delegatedIds = new Set(delRes.rows.map((r: any) => r.adm_no));
                    } catch (delErr: any) {
                        console.warn('Delegation check skipped:', delErr.message);
                    }

                    const unauthorizedIds = submittedIds.filter(
                        (id: string) => !permIds.has(id) && !delegatedIds.has(id)
                    );

                    if (unauthorizedIds.length > 0) {
                        return res.status(403).json({
                            success: false,
                            error: `Access denied: Not assigned to student(s): ${unauthorizedIds.join(', ')}`
                        });
                    }
                }
            }
        }


        if (cancellation && marksToPersist.length > 0) {
            const submittedIds: string[] = marksToPersist.map((m: any) => m.student_id);
            const submittedStudents = await db.query(
                `SELECT adm_no, standard
                 FROM students
                 WHERE adm_no = ANY($1::text[])`,
                [submittedIds]
            );
            const cancelledStudent = submittedStudents.rows.find((student: any) =>
                isStandardCancelled(cancellation, student.standard)
            );
            if (cancelledStudent) {
                return res.status(400).json({
                    success: false,
                    error: `Cannot mark attendance for cancelled standard: ${cancelledStudent.standard}`,
                });
            }
        }

        const classDateTimeStr = `${date}T${schedule.start_time}+05:30`;
        const classDateObj = new Date(classDateTimeStr);
        const now = new Date();

        if (now < classDateObj) return res.status(400).json({ success: false, error: "Cannot mark attendance before the class starts" });

        if (MENTOR_ROLES.includes(userRole)) {
            const access = await getMentorAccessDecision('attendance', date);
            if (!access.allowed) {
                return res.status(403).json({
                    success: false,
                    error: access.reason || 'Attendance is locked for this date.',
                    access_policy: access,
                });
            }
        }

        // ── Transaction: must use a single client; db.query() goes through the
        // pool and would route BEGIN/COMMIT to different connections than the
        // INSERTs, silently breaking atomicity.
        const client = await db.getClient();
        try {
            await client.query('BEGIN');
            await lockAttendanceSessions(client, [{ scheduleId: String(schedule_id), date: String(date) }]);

            // Re-check the authoritative state while holding the same lock used
            // by cancellation/restore writers. This closes the race where a
            // class was cancelled after the modal loaded but just before save.
            const lockedState = await client.query(
                `SELECT a.id, a.standards, a.start_time, a.end_time,
                        a.is_deleted, a.day_of_week, a.effective_from, a.effective_until,
                        ${SCHEDULE_GROUPS_SELECT},
                        c.schedule_id AS cancellation_schedule_id,
                        c.cancelled_standards, c.cancelled_students, c.reason,
                        c.is_restored AS cancellation_is_restored
                 FROM attendance_schedules a
                 LEFT JOIN attendance_cancellations c
                   ON c.schedule_id = a.id AND c.date = $2::date
                 WHERE a.id = $1
                 FOR UPDATE OF a`,
                [schedule_id, date],
            );
            const currentSchedule = lockedState.rows[0];
            if (!currentSchedule || currentSchedule.is_deleted) {
                await client.query('ROLLBACK');
                return res.status(409).json({ success: false, code: 'SESSION_CHANGED', error: 'This class is no longer available.' });
            }
            const sessionDate = new Date(`${String(date).slice(0, 10)}T12:00:00Z`);
            const isWrongDay = Number.isNaN(sessionDate.getTime()) || sessionDate.getUTCDay() !== Number(currentSchedule.day_of_week);
            const isOutsideWindow = String(date).slice(0, 10) < toDateKey(currentSchedule.effective_from)
                || (currentSchedule.effective_until && String(date).slice(0, 10) > toDateKey(currentSchedule.effective_until));
            if (isWrongDay || isOutsideWindow) {
                await client.query('ROLLBACK');
                return res.status(409).json({ success: false, code: 'SESSION_CHANGED', error: 'This class is not active on the selected date.' });
            }
            // A LEFT JOIN always returns the schedule row. Only treat it as a
            // cancellation when the joined cancellation record actually exists;
            // otherwise null cancellation fields look identical to a full
            // cancellation (whose standards/students arrays are intentionally
            // empty) and every normal web save is rejected with HTTP 409.
            const currentCancellation = currentSchedule.cancellation_schedule_id
                ? (currentSchedule.cancellation_is_restored ? null : currentSchedule)
                : await loadInstitutionalLeaveCancellationForSlot(
                    client,
                    currentSchedule,
                    String(date).slice(0, 10),
                );
            if (currentCancellation && isFullCancellation(currentCancellation)) {
                await client.query('ROLLBACK');
                return res.status(409).json({
                    success: false,
                    code: 'SESSION_CANCELLED',
                    error: currentCancellation.resolved_reason
                        ? `This class is cancelled for ${currentCancellation.resolved_reason}.`
                        : currentCancellation.reason || 'This class was cancelled.',
                });
            }
            if (currentCancellation && !isFullCancellation(currentCancellation) && marksToPersist.length > 0) {
                const markedStudents = await client.query(
                    `SELECT adm_no, standard FROM students WHERE adm_no = ANY($1::text[])`,
                    [marksToPersist.map((mark: any) => mark.student_id)],
                );
                const cancelledStudent = markedStudents.rows.find((student: any) =>
                    isStandardCancelled(currentCancellation, student.standard)
                );
                if (cancelledStudent) {
                    await client.query('ROLLBACK');
                    return res.status(409).json({ success: false, code: 'SESSION_CANCELLED', error: `Attendance was cancelled for ${cancelledStudent.standard}.` });
                }
            }
            const studentIds = marksToPersist.map((mark: any) => mark.student_id);
            const statuses = marksToPersist.map((mark: any) => mark.status);

            // All three upserts are one atomic database statement. This keeps the
            // existing conflict rules while removing two remote round trips.
            const result = await client.query(
                `WITH saved_student_marks AS (
                    INSERT INTO student_attendance_marks
                        (schedule_id, student_id, date, status, marked_by)
                    SELECT $1::uuid, sid, $2::date, st, $3::uuid
                    FROM unnest($4::text[], $5::text[]) AS input(sid, st)
                    ON CONFLICT (schedule_id, student_id, date) DO UPDATE
                    SET status = EXCLUDED.status,
                        marked_by = EXCLUDED.marked_by
                    RETURNING id
                 ),
                 saved_staff_attendance AS (
                    INSERT INTO staff_attendance (staff_id, date, status)
                    VALUES ($6::uuid, $2::date, 'present')
                    ON CONFLICT (staff_id, date) DO UPDATE SET status = 'present'
                    RETURNING staff_id
                 ),
                 saved_class_mark AS (
                    INSERT INTO attendance_marks (schedule_id, date, marked_by, updated_at)
                    VALUES ($1::uuid, $2::date, $3::uuid, NOW())
                    ON CONFLICT (schedule_id, date, marked_by) DO UPDATE
                    SET updated_at = NOW()
                    RETURNING *
                 )
                 SELECT saved_class_mark.*,
                        (SELECT COUNT(*)::int FROM saved_student_marks) AS student_mark_count
                 FROM saved_class_mark`,
                [schedule_id, date, effectiveMarkedBy, studentIds, statuses, staffId || userId],
            );
            await client.query('COMMIT');
            void notifyParentsAttendanceMarked({
                date: String(date),
                scheduleId: String(schedule_id),
                marks: marksToPersist.map((mark: any) => ({ studentId: String(mark.student_id), status: String(mark.status) })),
            }).catch((err) => console.warn('[FCM] Attendance push failed:', err?.message || err));
            // Marks do not change timetable topology or mentor rosters. Keep
            // those safe caches warm and invalidate only mark-derived views.
            invalidateCacheByPrefix('attendance:dashboard');
            invalidateCacheByPrefix('attendance:daily-stats');
            invalidateCacheByPrefix('attendance:student-summaries');
            invalidateCacheByPrefix('reports:management-');
            invalidateCacheByPrefix('reports:mentors');
            invalidateCacheByPrefix('reports:students');
            res.json({ success: true, data: result.rows[0] });
        } catch (txErr) {
            await client.query('ROLLBACK');
            throw txErr;
        } finally {
            client.release();
        }
    } catch (err: any) {
        console.error('[markAttendance Error]', {
            schedule_id: req.body?.schedule_id,
            date: req.body?.date,
            code: err?.code,
            message: err?.message,
        });
        res.status(500).json({ success: false, error: err.message });
    }
};

export const cancelSession = async (req: Request, res: Response) => {
    const client = await db.getClient();
    try {
        const { schedule_id, date, reason, standards } = req.body;
        const userId = (req as any).user.id;
        const userRole = String((req as any).user.role || '').toLowerCase();

        if (!['admin', 'principal', 'vice_principal', 'controller'].includes(userRole)) {
            return res.status(403).json({ success: false, error: "Only Authorities can cancel a class." });
        }

        await client.query('BEGIN');
        await lockAttendanceSessions(client, [{ scheduleId: String(schedule_id), date: String(date) }]);
        const schedRes = await client.query(
            `SELECT a.standards, a.class_type, ${SCHEDULE_GROUPS_SELECT}
             FROM attendance_schedules a
             WHERE a.id = $1 FOR UPDATE OF a`,
            [schedule_id],
        );
        if (schedRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: "Schedule not found" });
        }
        if (isControllerRole(req) && !isSchoolClassType(schedRes.rows[0].class_type)) {
            await client.query('ROLLBACK');
            return res.status(403).json({ success: false, error: 'School Controller can only cancel School sessions.' });
        }

        const scheduleStandards = deriveScheduleDbStandards(schedRes.rows[0], parseStandardList(schedRes.rows[0].standards));
        const standardsProvided = Array.isArray(standards);
        const selectedStandards = normalizeStandardList(standardsProvided ? standards : []);
        const validSelectedStandards = selectedStandards.filter(std => scheduleStandards.includes(std));

        if (standardsProvided && scheduleStandards.length > 0 && validSelectedStandards.length === 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: "Select at least one valid standard to cancel." });
        }

        const cancelledStandards =
            validSelectedStandards.length > 0 && validSelectedStandards.length < scheduleStandards.length
                ? JSON.stringify(validSelectedStandards)
                : null;

        const result = await client.query(
            `INSERT INTO attendance_cancellations (schedule_id, date, reason, cancelled_by, cancelled_standards, is_restored)
             VALUES ($1, $2, $3, $4, $5::jsonb, false)
             ON CONFLICT (schedule_id, date)
             DO UPDATE SET
                reason = EXCLUDED.reason,
                cancelled_by = EXCLUDED.cancelled_by,
                cancelled_standards = EXCLUDED.cancelled_standards,
                is_restored = false
             RETURNING *`,
            [schedule_id, date, reason, userId, cancelledStandards]
        );
        await client.query('COMMIT');

        invalidateCacheByPrefix('attendance:');
        invalidateCacheByPrefix('reports:management-');
        invalidateCacheByPrefix('hifz:monthly');
        invalidateCacheByPrefix('reports:mentors');
        invalidateCacheByPrefix('reports:students');
        res.json({ success: true, data: result.rows[0] });
    } catch (err: any) {
        await client.query('ROLLBACK').catch(() => undefined);
        res.status(500).json({ success: false, error: err.message });
    } finally {
        client.release();
    }
};

export const restoreSession = async (req: Request, res: Response) => {
    const client = await db.getClient();
    try {
        const { schedule_id, date } = req.body;
        const userRole = String((req as any).user.role || '').toLowerCase();

        if (!['admin', 'principal', 'vice_principal', 'controller'].includes(userRole)) {
            return res.status(403).json({ success: false, error: "Only Authorities can restore a class." });
        }

        await client.query('BEGIN');
        const schedRes = await client.query(
            `SELECT a.id, a.class_type, a.standards, a.start_time, a.end_time, ${SCHEDULE_GROUPS_SELECT}
             FROM attendance_schedules a
             WHERE a.id = $1 FOR UPDATE OF a`,
            [schedule_id],
        );
        if (schedRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: "Schedule not found" });
        }
        if (isControllerRole(req) && !isSchoolClassType(schedRes.rows[0].class_type)) {
            await client.query('ROLLBACK');
            return res.status(403).json({ success: false, error: 'School Controller can only restore School sessions.' });
        }
        await lockAttendanceSessions(client, [{ scheduleId: String(schedule_id), date: String(date) }]);
        const dateKey = toDateKey(String(date));
        const userId = (req as any).user?.id || null;
        const overlappingLeave = await loadInstitutionalLeaveCancellationForSlot(client, schedRes.rows[0], dateKey);
        if (overlappingLeave && cancellationStudents(overlappingLeave).length === 0) {
            await client.query(
                `INSERT INTO attendance_cancellations
                    (schedule_id, date, reason, cancelled_by, cancelled_standards, cancelled_students, is_restored)
                 VALUES ($1, $2::date, 'Restored', $3, '[]'::jsonb, '[]'::jsonb, true)
                 ON CONFLICT (schedule_id, date) DO UPDATE SET
                    reason = 'Restored',
                    cancelled_by = COALESCE(EXCLUDED.cancelled_by, attendance_cancellations.cancelled_by),
                    cancelled_standards = '[]'::jsonb,
                    cancelled_students = '[]'::jsonb,
                    is_restored = true`,
                [schedule_id, dateKey, userId],
            );
        } else {
            await client.query(
                `DELETE FROM attendance_cancellations
                 WHERE schedule_id = $1 AND date = $2`,
                [schedule_id, date],
            );
        }
        await client.query('COMMIT');

        invalidateCacheByPrefix('attendance:');
        invalidateCacheByPrefix('reports:management-');
        invalidateCacheByPrefix('hifz:monthly');
        invalidateCacheByPrefix('reports:mentors');
        invalidateCacheByPrefix('reports:students');
        res.json({ success: true });
    } catch (err: any) {
        await client.query('ROLLBACK').catch(() => undefined);
        res.status(500).json({ success: false, error: err.message });
    } finally {
        client.release();
    }
};

export const getStudentMarksForSchedule = async (req: Request, res: Response) => {
    try {
        const { schedule_id, date, student_ids } = req.query;
        if (!schedule_id || !date) return res.status(400).json({ success: false, error: "Missing required parameters" });
        const yearContext = await getAcademicYearContext(db, req.query.academic_year_id);
        const effectiveAcademicYearId = yearContext.academicYearId;

        let query = 'SELECT student_id, status FROM student_attendance_marks WHERE schedule_id = $1 AND date = $2';
        const params: any[] = [schedule_id, date];
        const scheduleRes = await db.query(
            effectiveAcademicYearId
                ? 'SELECT id, class_type FROM attendance_schedules WHERE id = $1 AND academic_year_id = $2'
                : 'SELECT id, class_type FROM attendance_schedules WHERE id = $1',
            effectiveAcademicYearId ? [schedule_id, effectiveAcademicYearId] : [schedule_id]
        );
        if (scheduleRes.rows.length === 0) {
            return res.json({ success: true, data: [] });
        }
        if (isControllerRole(req) && !isSchoolClassType(scheduleRes.rows[0].class_type)) {
            return res.status(403).json({ success: false, error: 'School Controller can only view School attendance marks.' });
        }
        if (student_ids && typeof student_ids === 'string') {
            const ids = student_ids.split(',');
            if (ids.length > 0) {
                const placeholders = ids.map((_, i) => `$${3 + i}`).join(',');
                query += ` AND student_id IN (${placeholders})`;
                params.push(...ids);
            }
        }
        const result = await db.query(query, params);
        res.json({ success: true, data: result.rows });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
};

export const getBreaks = async (req: Request, res: Response) => {
    try {
        const { academic_year_id } = req.query;

        let query = 'SELECT * FROM academic_breaks';
        const params: any[] = [];

        if (academic_year_id) {
            query += ' WHERE academic_year_id = $1';
            params.push(academic_year_id);
        }
        query += ' ORDER BY start_time';

        const result = await db.query(query, params);
        res.json({ success: true, data: result.rows });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
};

export const updateBreak = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { start_time, end_time } = req.body;

        const result = await db.query(
            'UPDATE academic_breaks SET start_time = $1, end_time = $2 WHERE id = $3 RETURNING *',
            [start_time, end_time, id]
        );
        invalidateCacheByPrefix('attendance:');
        invalidateCacheByPrefix('reports:management-');
        res.json({ success: true, data: result.rows[0] });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
};

export const getDailyAttendanceStats = async (req: Request, res: Response) => {
    try {
        const { start_date, end_date } = req.query;
        if (!start_date || !end_date) return res.status(400).json({ success: false, error: "start_date and end_date are required" });
        const controllerOnly = isControllerRole(req);

        const { students, mentors } = await cachedResult(
            makeCacheKey('attendance:daily-stats', {
                start_date,
                end_date,
                scope: controllerOnly ? 'school' : 'all',
            }),
            60_000,
            async () => {
                const [studentRes, mentorRes] = await Promise.all([
                    controllerOnly
                        ? db.query(
                            `SELECT m.status, count(*) as count
                             FROM student_attendance_marks m
                             JOIN attendance_schedules s ON s.id = m.schedule_id
                             WHERE m.date >= $1 AND m.date <= $2
                               AND LOWER(s.class_type) = 'school'
                             GROUP BY m.status`,
                            [start_date, end_date]
                        )
                        : db.query(
                            `SELECT status, count(*) as count
                             FROM student_attendance_marks
                             WHERE date >= $1 AND date <= $2
                             GROUP BY status`,
                            [start_date, end_date]
                        ),
                    controllerOnly
                        ? Promise.resolve({ rows: [] as any[] })
                        : db.query(
                            `SELECT status, count(*) as count
                             FROM staff_attendance
                             WHERE date >= $1 AND date <= $2
                             GROUP BY status`,
                            [start_date, end_date]
                        ),
                ]);

                const students = { present: 0, absent: 0, late: 0, total: 0 };
                studentRes.rows.forEach(r => {
                    const st = r.status.toLowerCase();
                    const cnt = parseInt(r.count, 10);
                    if (st === 'present') students.present += cnt;
                    else if (st === 'absent') students.absent += cnt;
                    else if (st === 'late') students.late += cnt;
                });
                students.total = students.present + students.absent + students.late;

                const mentors = { present: 0, absent: 0, late: 0, total: 0 };
                mentorRes.rows.forEach(r => {
                    const st = r.status.toLowerCase();
                    const cnt = parseInt(r.count, 10);
                    if (st === 'present') mentors.present += cnt;
                    else if (st === 'absent') mentors.absent += cnt;
                    else if (st === 'late') mentors.late += cnt;
                });
                mentors.total = mentors.present + mentors.absent + mentors.late;

                return { students, mentors };
            }
        );

        res.json({ success: true, students, mentors });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
};

export const getSubjects = async (req: Request, res: Response) => {
    try {
        const { academic_year_id, department, mentor_id } = req.query;
        const yearContext = await getAcademicYearContext(db, academic_year_id);
        const effectiveYearId = yearContext.academicYearId || getAcademicYearParam(academic_year_id);
        if (!effectiveYearId) return res.status(400).json({ success: false, error: 'Academic year is required.' });

        let query = `SELECT * FROM attendance_subjects WHERE academic_year_id = $1`;
        const params: any[] = [effectiveYearId];
        let paramIndex = 2;

        if (department && typeof department === 'string') {
            if (isControllerRole(req) && department.trim().toLowerCase() !== 'school') {
                return res.status(403).json({ success: false, error: 'School Controller can only view School subjects.' });
            }
            query += ` AND department = $${paramIndex++}`;
            params.push(department.trim());
        } else if (isControllerRole(req)) {
            query += ` AND department = $${paramIndex++}`;
            params.push('school');
        }

        const validMentorId = getAcademicYearParam(mentor_id);
        if (validMentorId) {
            query += ` AND (mentor_id = $${paramIndex++} OR mentor_id IS NULL)`;
            params.push(validMentorId);
        }

        query += ` ORDER BY name ASC`;

        const result = await db.query(query, params);
        res.json({ success: true, data: result.rows });
    } catch (err: any) {
        console.error('[getSubjects Error]', err);
        const status = err?.code === '22P02' ? 400 : 500;
        res.status(status).json({ success: false, error: err.message });
    }
};

export const getSchoolMentors = async (_req: Request, res: Response) => {
    try {
        const result = await cachedResult(
            'attendance:school-mentors',
            2 * 60_000,
            () => db.query(
                `SELECT id, name, role
                 FROM staff
                 WHERE COALESCE(is_active, true) = true
                   AND LOWER(role) = ANY($1::text[])
                 ORDER BY name`,
                [['usthad', 'mentor', 'staff', 'teacher']],
            ),
        );
        return res.json({ success: true, data: result.rows });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

export const ensureSchoolRosterSession = async (req: Request, res: Response) => {
    const client = await db.getClient();
    try {
        const { group_id, date, academic_year_id } = req.body || {};
        const groupId = String(group_id || '').trim();
        const dateKey = String(date || '').trim().slice(0, 10);
        if (!groupId || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
            return res.status(400).json({ success: false, error: 'group_id and a valid date (YYYY-MM-DD) are required.' });
        }

        const dayOfWeek = dayOfWeekFromDateKey(dateKey);
        await client.query('BEGIN');

        const groupRes = await client.query(
            `SELECT g.id, g.academic_year_id, g.department, g.standard, g.division, g.mentor_id,
                    st.name AS mentor_name
             FROM attendance_groups g
             LEFT JOIN staff st ON st.id = g.mentor_id
             WHERE g.id = $1
             FOR SHARE OF g`,
            [groupId],
        );
        if (!groupRes.rows.length) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: 'School roster not found.' });
        }
        const group = groupRes.rows[0];
        if (String(group.department || '').trim().toLowerCase() !== 'school') {
            await client.query('ROLLBACK');
            return res.status(403).json({ success: false, error: 'Only School department rosters can be opened here.' });
        }
        if (academic_year_id && String(academic_year_id) !== String(group.academic_year_id)) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: 'Selected academic year does not match this roster.' });
        }

        const existingSchedRes = await client.query(
            `SELECT a.*, s.name AS mentor_name, ${SCHEDULE_GROUPS_SELECT}
             FROM attendance_schedules a
             JOIN attendance_schedule_groups asg ON asg.schedule_id = a.id
             LEFT JOIN staff s ON s.id = a.mentor_id
             WHERE asg.group_id = $1
               AND a.academic_year_id = $2
               AND LOWER(a.class_type) = 'school'
               AND a.day_of_week = $3
               AND (a.is_deleted = false OR a.is_deleted IS NULL)
               AND a.effective_from <= $4::date
               AND (a.effective_until IS NULL OR a.effective_until >= $4::date)
               AND (SELECT COUNT(*)::int FROM attendance_schedule_groups x WHERE x.schedule_id = a.id) = 1
             ORDER BY (a.effective_until IS NULL) DESC, a.start_time ASC
             LIMIT 1`,
            [groupId, group.academic_year_id, dayOfWeek, dateKey],
        );

        if (existingSchedRes.rows.length > 0) {
            await client.query('COMMIT');
            return res.json({ success: true, schedule: existingSchedRes.rows[0], created: false });
        }

        const divisionLabel = group.division && group.division !== '__none' ? ` - ${group.division}` : '';
        const sessionName = `School Roster: ${group.standard}${divisionLabel}`;
        const normalizedStd = normalizeScheduleStandard(String(group.standard || ''));

        const insertRes = await client.query(
            `INSERT INTO attendance_schedules
                (academic_year_id, class_type, name, standards, day_of_week,
                 start_time, end_time, duration_mins, effective_from, effective_until, mentor_id)
             VALUES ($1, 'school', $2, $3, $4, '09:30', '15:30', 360, $5::date, $5::date, $6)
             RETURNING *`,
            [
                group.academic_year_id,
                sessionName,
                JSON.stringify([normalizedStd].filter(Boolean)),
                dayOfWeek,
                dateKey,
                group.mentor_id || null,
            ],
        );
        const createdSchedule = insertRes.rows[0];
        await client.query(
            `INSERT INTO attendance_schedule_groups (schedule_id, group_id, academic_year_id, department)
             VALUES ($1, $2, $3, 'school')
             ON CONFLICT (schedule_id, group_id) DO NOTHING`,
            [createdSchedule.id, group.id, group.academic_year_id],
        );

        const fullScheduleRes = await client.query(
            `SELECT a.*, s.name AS mentor_name, ${SCHEDULE_GROUPS_SELECT}
             FROM attendance_schedules a
             LEFT JOIN staff s ON s.id = a.mentor_id
             WHERE a.id = $1`,
            [createdSchedule.id],
        );

        await client.query('COMMIT');
        invalidateCacheByPrefix('attendance:');
        invalidateCacheByPrefix('reports:management-');
        return res.status(201).json({ success: true, schedule: fullScheduleRes.rows[0], created: true });
    } catch (err: any) {
        await client.query('ROLLBACK').catch(() => undefined);
        const status = err?.code === '22P02' ? 400 : 500;
        return res.status(status).json({ success: false, error: err.message });
    } finally {
        client.release();
    }
};
