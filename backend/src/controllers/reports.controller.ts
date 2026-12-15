import { Request, Response } from 'express';
import { db } from '../config/db';
import { getStudentAttendanceSummaries } from '../utils/attendance-report';
import { cachedResult, makeCacheKey } from '../utils/server-cache';
import { TEACHING_STAFF_ROLES, staffRoleLabel } from '../utils/staff.utils';
import { applyAcademicSnapshot, getAcademicYearContext, getStudentYearSnapshotMap } from '../utils/academic-year';
import { resolveHifzStandardsForSchedule } from '../utils/hifz-session-eligibility';
import { getAcademicYearBounds, resolveStudentReportWindow } from '../utils/report-window';
import { calculateHifzReportPoints } from '../utils/hifz-calculator';
import { getStaffId, isTeachingStaffRole } from '../utils/staff.utils';
import { calculateCoveredPagesFromLogs } from '../utils/quran-data';
import { countCompletedJuz, getFirstJuzCompletionDate } from '../utils/quran-juz';

const INDIA_TIMEZONE = 'Asia/Kolkata';

type MentorColumn = 'hifz_mentor_id' | 'school_mentor_id' | 'madrasa_mentor_id';

const MENTOR_COL_MAP: Record<string, MentorColumn> = {
  hifz: 'hifz_mentor_id',
  school: 'school_mentor_id',
  madrasa: 'madrasa_mentor_id',
  madrassa: 'madrasa_mentor_id',
};

type MentorReportFilter = 'active' | 'hifz' | 'school' | 'madrasa';
type MentorReportSort =
  | 'highest_percentage'
  | 'lowest_percentage'
  | 'most_marked'
  | 'least_marked'
  | 'missing_desc'
  | 'name';

function clampPaginationValue(value: any, fallback: number, max: number) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.min(parsed, max);
}

function mentorClassTotal(mentor: any, type: 'hifz' | 'school' | 'madrasa') {
  const breakdown = mentor.class_breakdown?.[type];
  if (!breakdown) return 0;
  return Number(breakdown.required || 0) + Number(breakdown.marked || 0) + Number(breakdown.cancelled || 0);
}

function toDateKey(value: any): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: INDIA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function dateRange(startDate: string, endDate: string): string[] {
  const days: string[] = [];
  const current = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);

  while (current <= end) {
    days.push(toDateKey(current));
    current.setDate(current.getDate() + 1);
  }

  return days;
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

function normalizeStandardList(values: any[] = []) {
  return values
    .map(value => normalizeScheduleStandard(String(value || '').trim()))
    .filter(Boolean);
}

function cancellationStandards(row: any): string[] {
  return normalizeStandardList(parseStandardList(row?.cancelled_standards));
}

function isFullCancellation(row: any) {
  return !!row && cancellationStandards(row).length === 0 && parseStandardList(row?.cancelled_students).length === 0;
}

function scheduleAppliesToDate(schedule: any, dateStr: string) {
  const date = new Date(`${dateStr}T00:00:00`);
  if (Number(schedule.day_of_week) !== date.getDay()) return false;

  const effectiveFrom = toDateKey(schedule.effective_from);
  const effectiveUntil = toDateKey(schedule.effective_until);

  if (effectiveFrom && effectiveFrom > dateStr) return false;
  if (effectiveUntil && effectiveUntil < dateStr) return false;

  return true;
}

function scheduleDateTime(dateKey: string, timeValue: string) {
  return new Date(`${dateKey}T${String(timeValue || '00:00:00').slice(0, 8)}+05:30`);
}

function institutionalLeaveCancellationForMentor(schedule: any, mentorStandards: Set<string>, dateKey: string, leaves: any[]) {
  const scheduleStart = scheduleDateTime(dateKey, schedule.start_time);
  const scheduleEnd = scheduleDateTime(dateKey, schedule.end_time);
  const groupStandards = normalizeStandardList(parseStandardList(schedule.group_standards));
  const scheduleStandards = groupStandards.length > 0
    ? groupStandards
    : normalizeStandardList(parseStandardList(schedule.standards));

  for (const leave of leaves) {
    const leaveStart = new Date(leave.start_datetime);
    const leaveEnd = new Date(leave.end_datetime);
    if (!(scheduleStart < leaveEnd && scheduleEnd > leaveStart)) continue;

    if (leave.is_entire_institution) {
      return {
        schedule_id: schedule.id,
        date: dateKey,
        cancelled_standards: null,
      };
    }

    const targetStandards = normalizeStandardList(parseStandardList(leave.target_classes));
    const affectedStandards = Array.from(mentorStandards).filter(std => targetStandards.includes(std));
    if (affectedStandards.length === 0) continue;

    const cancelledStandards = scheduleStandards.length > 0 && affectedStandards.length < scheduleStandards.length
      ? affectedStandards
      : null;

    return {
      schedule_id: schedule.id,
      date: dateKey,
      cancelled_standards: cancelledStandards,
    };
  }

  return null;
}

function monthBounds(month: number, year: number) {
  const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { monthStart, monthEnd };
}

function resolveReportRange(req: Request) {
  const { start_date, end_date, month, year } = req.query;
  if (start_date && end_date) {
    return {
      startDate: String(start_date),
      endDate: String(end_date),
    };
  }

  const targetMonth = month ? parseInt(month as string) : new Date().getMonth() + 1;
  const targetYear = year ? parseInt(year as string) : new Date().getFullYear();
  const { monthStart, monthEnd } = monthBounds(targetMonth, targetYear);
  return { startDate: monthStart, endDate: monthEnd };
}

export const getStudentReports = async (req: Request, res: Response) => {
  try {
    const { month, year } = req.query;
    const academicContext = await getAcademicYearContext(db, req.query.academic_year_id);
    const shouldApplyAcademicSnapshot = Boolean(academicContext.academicYearId);
    const { startDate, endDate } = resolveReportRange(req);
    const targetMonth = month ? parseInt(month as string) : new Date().getMonth() + 1;
    const targetYear = year ? parseInt(year as string) : new Date().getFullYear();

    // All 3 queries are independent — fire in parallel.
    const mapped = await cachedResult(
      makeCacheKey('reports:students', { month: targetMonth, year: targetYear, startDate, endDate, academic_year_id: academicContext.academicYearId || 'legacy' }),
      5 * 60_000,  // 5 min — report data doesn't change second-by-second
      async () => {
    const academicBounds = await getAcademicYearBounds(db, academicContext.academicYearId);
    const studentsQuery = shouldApplyAcademicSnapshot
      ? {
          text: `SELECT s.adm_no, s.name, s.batch_year,
                        COALESCE(sys.school_standard, s.standard) AS standard,
                        COALESCE(sys.status, s.status) AS status,
                        s.photo_url, s.admission_date,
                        hm.name as hifz_mentor,
                        sm.name as school_mentor,
                        mm.name as madrasa_mentor
                 FROM student_year_snapshots sys
                 JOIN students s ON s.adm_no = sys.student_id
                 LEFT JOIN staff hm ON COALESCE(sys.hifz_mentor_id, s.hifz_mentor_id) = hm.id
                 LEFT JOIN staff sm ON s.school_mentor_id = sm.id
                 LEFT JOIN staff mm ON s.madrasa_mentor_id = mm.id
                 WHERE sys.academic_year_id = $1
                   AND COALESCE(sys.status, 'active') IN ('active', 'completed', 'transferred')
                 ORDER BY s.name ASC`,
          params: [academicContext.academicYearId],
        }
      : {
          text: `SELECT s.adm_no, s.name, s.batch_year, s.standard, s.status, s.photo_url,
                        s.admission_date,
                        hm.name as hifz_mentor,
                        sm.name as school_mentor,
                        mm.name as madrasa_mentor
                 FROM students s
                 LEFT JOIN staff hm ON s.hifz_mentor_id = hm.id
                 LEFT JOIN staff sm ON s.school_mentor_id = sm.id
                 LEFT JOIN staff mm ON s.madrasa_mentor_id = mm.id
                 WHERE s.status = 'active'
                 ORDER BY s.name ASC`,
          params: [],
        };
    const [studentsRes, hifzRes] = await Promise.all([
      db.query(studentsQuery.text, studentsQuery.params),
      db.query(
        `SELECT student_id, mode, entry_date, start_v, end_v, start_page, end_page, juz_number
         FROM hifz_logs
         WHERE entry_date >= $1::date
           AND entry_date <= $2::date
           AND deleted_at IS NULL
         ORDER BY student_id, entry_date DESC, created_at DESC`,
        [startDate, endDate]
      ),
    ]);
    const snapshotMap = shouldApplyAcademicSnapshot
      ? await getStudentYearSnapshotMap(
          db,
          studentsRes.rows.map((s: any) => s.adm_no),
          academicContext.academicYearId
        )
      : new Map<string, any>();
    const students = studentsRes.rows
      .map((student: any) => {
        const resolved = applyAcademicSnapshot(student, snapshotMap.get(student.adm_no));
        const reportWindow = resolveStudentReportWindow(resolved, startDate, endDate, academicBounds);
        return {
          ...resolved,
          report_window: reportWindow,
          report_start_date: reportWindow.effective_start_date,
          report_end_date: reportWindow.effective_end_date,
        };
      })
      .filter((student: any) => student.report_window.has_overlap);
    const attendanceSummaries = await getStudentAttendanceSummaries(db, students, startDate, endDate, undefined, academicContext.academicYearId);

    // Build O(1) lookup maps; the previous .find()-per-row was O(N×M).
    const hifzMap = new Map<string, { entries: number; pages: number; verses: number }>();
    const studentWindowMap = new Map(students.map((student: any) => [student.adm_no, student.report_window]));
    hifzRes.rows.forEach((log: any) => {
      const reportWindow = studentWindowMap.get(log.student_id);
      const entryDate = toDateKey(log.entry_date);
      if (!reportWindow || entryDate < reportWindow.effective_start_date || entryDate > reportWindow.effective_end_date) return;

      const current = hifzMap.get(log.student_id) || { entries: 0, pages: 0, verses: 0 };
      current.entries += 1;
      if (log.mode === 'New Verses') {
        if (log.start_page && log.end_page) current.pages += Math.max(0, Number(log.end_page) - Number(log.start_page) + 1);
        if (log.start_v && log.end_v) current.verses += Math.max(0, Number(log.end_v) - Number(log.start_v) + 1);
      }
      hifzMap.set(log.student_id, current);
    });

    return students.map((s: any) => {
       const summary = attendanceSummaries.get(s.adm_no);
       const unmarkedClasses = summary?.pendingClasses || 0;
       const att = summary ? {
         total_classes: summary.effectiveClasses,
         planned_classes: summary.plannedClasses,
         cancelled: summary.cancelledClasses,
         attended: summary.attendedClasses,
         not_attended: summary.notAttendedClasses,
         present: summary.presentClasses,
         absent: summary.absentClasses,
         marked_absent: summary.absentClasses,
         unmarked: unmarkedClasses,
         late: summary.lateClasses,
         leave: summary.leaveClasses,
         label: summary.attendanceLabel,
       } : { total_classes: 0, planned_classes: 0, cancelled: 0, attended: 0, not_attended: 0, present: 0, absent: 0, marked_absent: 0, unmarked: 0, late: 0, leave: 0, label: '-' };
       const hifz = hifzMap.get(s.adm_no);

       return {
         ...s,
         academic_year_mode: academicContext.mode,
         attendance: att,
         hifz_progress: hifz
           ? `${hifz.entries} entries, ${hifz.pages} pages, ${hifz.verses} verses`
           : 'No Hifz activity in valid period',
         latest_exam_score: 'N/A'
       };
    });
      }
    );

    res.json({ success: true, period: { start_date: startDate, end_date: endDate }, data: mapped });
  } catch (error) {
    console.error("Error generating student report:", error);
    res.status(500).json({ success: false, error: "Failed to generate student report" });
  }
};

export const getMentorReports = async (req: Request, res: Response) => {
  try {
     const { startDate, endDate } = resolveReportRange(req);
     if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
       return res.status(400).json({ success: false, error: 'start_date and end_date must be YYYY-MM-DD' });
     }

     const filter = String(req.query.filter || 'active').toLowerCase() as MentorReportFilter;
     const sort = String(req.query.sort || 'lowest_percentage').toLowerCase() as MentorReportSort;
     const search = String(req.query.search || '').trim().toLowerCase();
     const limit = clampPaginationValue(req.query.limit, 50, 100);
     const offset = clampPaginationValue(req.query.offset, 0, 100000);
     const academicContext = await getAcademicYearContext(db, req.query.academic_year_id);

     const basePayload = await cachedResult(
       makeCacheKey('reports:mentors', { startDate, endDate, academic_year_id: academicContext.academicYearId || 'legacy' }),
       5 * 60_000,
       async () => {
     const [mentorsRes, attendanceRangeRes, studentsRes, institutionalLeavesRes] = await Promise.all([
       db.query(
         `WITH responsibility_counts AS (
            SELECT mentor_id,
                   COUNT(DISTINCT adm_no) AS assigned_students,
                   COUNT(DISTINCT adm_no) FILTER (WHERE responsibility = 'hifz') AS hifz_students,
                   COUNT(DISTINCT adm_no) FILTER (WHERE responsibility = 'school') AS school_students,
                   COUNT(DISTINCT adm_no) FILTER (WHERE responsibility = 'madrasa') AS madrasa_students
            FROM (
              SELECT hifz_mentor_id AS mentor_id, adm_no, 'hifz' AS responsibility
              FROM students
              WHERE status = 'active' AND hifz_mentor_id IS NOT NULL
              UNION ALL
              SELECT school_mentor_id AS mentor_id, adm_no, 'school' AS responsibility
              FROM students
              WHERE status = 'active' AND school_mentor_id IS NOT NULL
              UNION ALL
              SELECT madrasa_mentor_id AS mentor_id, adm_no, 'madrasa' AS responsibility
              FROM students
              WHERE status = 'active' AND madrasa_mentor_id IS NOT NULL
            ) assigned
            GROUP BY mentor_id
          )
          SELECT s.id, s.name, s.role, s.phone, s.is_active as active,
                 COALESCE(rc.assigned_students, 0)::int AS assigned_students,
                 COALESCE(rc.hifz_students, 0)::int AS hifz_students,
                 COALESCE(rc.school_students, 0)::int AS school_students,
                 COALESCE(rc.madrasa_students, 0)::int AS madrasa_students
          FROM staff s
          JOIN responsibility_counts rc ON rc.mentor_id = s.id
          WHERE s.is_active = true
            AND lower(s.role) = ANY($1::text[])
          ORDER BY name ASC`
          ,
         [TEACHING_STAFF_ROLES]
       ),
       // Keep the range data in one database snapshot and one pool checkout.
       // The cancellation and mark subqueries intentionally remain unscoped by
       // schedule so historical/orphaned records are never dropped from the
       // report merely because a schedule was later edited or deactivated.
       db.query(
         `SELECT
            COALESCE((
              SELECT jsonb_agg(to_jsonb(schedule_row) ORDER BY schedule_row.day_of_week, schedule_row.start_time)
              FROM (
                SELECT a.id, a.class_type, a.name, a.standards, a.day_of_week, a.start_time, a.end_time,
                       a.effective_from, a.effective_until,
                       COALESCE((
                         SELECT jsonb_agg(DISTINCT ag.standard)
                         FROM attendance_schedule_groups asg
                         JOIN attendance_groups ag ON ag.id = asg.group_id
                         WHERE asg.schedule_id = a.id
                       ), '[]'::jsonb) AS group_standards
                FROM attendance_schedules a
                WHERE a.effective_from <= $2::date
                  AND (a.effective_until IS NULL OR a.effective_until >= $1::date)
              ) schedule_row
            ), '[]'::jsonb) AS schedules,
            COALESCE((
              SELECT jsonb_agg(to_jsonb(cancellation_row))
              FROM (
                SELECT schedule_id, date, cancelled_standards, cancelled_students, COALESCE(is_restored, false) AS is_restored
                FROM attendance_cancellations
                WHERE date >= $1::date AND date <= $2::date
              ) cancellation_row
            ), '[]'::jsonb) AS cancellations,
            COALESCE((
              SELECT jsonb_agg(to_jsonb(mark_row))
              FROM (
                SELECT schedule_id, date, marked_by
                FROM attendance_marks
                WHERE date >= $1::date AND date <= $2::date
              ) mark_row
            ), '[]'::jsonb) AS marks`,
         [startDate, endDate]
       ),
       db.query(
         `SELECT adm_no, standard, hifz_mentor_id, school_mentor_id, madrasa_mentor_id
          FROM students
          WHERE status = 'active'
            AND standard IS NOT NULL`
       ),
       db.query(
         `SELECT id, start_datetime, end_datetime, target_classes, is_entire_institution
          FROM institutional_leaves
          WHERE start_datetime < ($2::date + 1)
            AND end_datetime >= $1::date`,
         [startDate, endDate]
       ),
     ]);

     const attendanceRange = attendanceRangeRes.rows[0] || {};
     const schedules = Array.isArray(attendanceRange.schedules) ? attendanceRange.schedules : [];
     const cancellations = Array.isArray(attendanceRange.cancellations) ? attendanceRange.cancellations : [];
     const marks = Array.isArray(attendanceRange.marks) ? attendanceRange.marks : [];

     const mentorStats = new Map<string, any>();
     for (const mentor of mentorsRes.rows) {
       mentorStats.set(String(mentor.id), {
         ...mentor,
         role_label: staffRoleLabel(mentor.role),
         staff_category: 'teaching',
         planned_classes: 0,
         cancelled_classes: 0,
         required_classes: 0,
         marked_classes: 0,
         not_marked_classes: 0,
         marking_percentage: 0,
         missing_percentage: 0,
         class_breakdown: {
           hifz: { required: 0, marked: 0, not_marked: 0, cancelled: 0 },
           school: { required: 0, marked: 0, not_marked: 0, cancelled: 0 },
           madrasa: { required: 0, marked: 0, not_marked: 0, cancelled: 0 },
         },
       });
     }

     const cancellationMap = new Map<string, any>();
     cancellations.forEach((row: any) => {
       cancellationMap.set(`${row.schedule_id}|${toDateKey(row.date)}`, row);
     });

     const markedSet = new Set<string>();
     marks.forEach((row: any) => {
       markedSet.add(`${row.schedule_id}|${toDateKey(row.date)}|${row.marked_by}`);
     });

     const resolvedHifzBySchedule = new Map<string, any>();
     await Promise.all(schedules.map(async (schedule: any) => {
       if (String(schedule.class_type || '').toLowerCase() !== 'hifz') return;
       const resolved = await resolveHifzStandardsForSchedule(schedule, academicContext.academicYearId, startDate);
       resolvedHifzBySchedule.set(String(schedule.id), resolved);
     }));

     const mentorStandardsBySchedule = new Map<string, Map<string, Set<string>>>();
     for (const schedule of schedules) {
       const classType = String(schedule.class_type || '').toLowerCase();
       const normalizedClassType = classType === 'madrassa' ? 'madrasa' : classType;
       const mentorCol = MENTOR_COL_MAP[normalizedClassType];
       if (!mentorCol) continue;

       const resolvedHifz = resolvedHifzBySchedule.get(String(schedule.id));
       const scheduleStandards = String(schedule.class_type || '').toLowerCase() === 'hifz' && resolvedHifz?.usedRules
         ? resolvedHifz.standards
         : normalizeStandardList(parseStandardList(schedule.standards));
       const mentorStandards = new Map<string, Set<string>>();

       for (const student of studentsRes.rows) {
         const studentStandard = normalizeScheduleStandard(String(student.standard || '').trim());
         if (scheduleStandards.length > 0 && !scheduleStandards.includes(studentStandard)) continue;

         const mentorId = student[mentorCol];
         if (!mentorId) continue;

         const key = String(mentorId);
         if (!mentorStandards.has(key)) mentorStandards.set(key, new Set<string>());
         mentorStandards.get(key)!.add(studentStandard);
       }

       mentorStandardsBySchedule.set(String(schedule.id), mentorStandards);
     }

     const dates = dateRange(startDate, endDate);
     for (const date of dates) {
       for (const schedule of schedules) {
         if (!scheduleAppliesToDate(schedule, date)) continue;

         const scheduleId = String(schedule.id);
         const mentorStandards = mentorStandardsBySchedule.get(scheduleId);
         if (!mentorStandards || mentorStandards.size === 0) continue;

         const classType = String(schedule.class_type || '').toLowerCase() === 'madrassa'
           ? 'madrasa'
           : String(schedule.class_type || '').toLowerCase();
         const persistedCancellation = cancellationMap.get(`${scheduleId}|${date}`);

         for (const [mentorId, standards] of mentorStandards.entries()) {
           const stat = mentorStats.get(mentorId);
           if (!stat) continue;

           stat.planned_classes += 1;
           const cancellation = persistedCancellation?.is_restored
             ? null
             : (persistedCancellation || institutionalLeaveCancellationForMentor(
               schedule,
               standards,
               date,
               institutionalLeavesRes.rows
             ));
           const cancelledStandards = cancellationStandards(cancellation);

           const fullyCancelledForMentor = isFullCancellation(cancellation)
             || (!!cancellation && Array.from(standards).every(std => cancelledStandards.includes(normalizeScheduleStandard(std))));

           if (fullyCancelledForMentor) {
             stat.cancelled_classes += 1;
             if (stat.class_breakdown[classType]) stat.class_breakdown[classType].cancelled += 1;
             continue;
           }

           stat.required_classes += 1;
           if (stat.class_breakdown[classType]) stat.class_breakdown[classType].required += 1;

           if (markedSet.has(`${scheduleId}|${date}|${mentorId}`)) {
             stat.marked_classes += 1;
             if (stat.class_breakdown[classType]) stat.class_breakdown[classType].marked += 1;
           } else {
             stat.not_marked_classes += 1;
             if (stat.class_breakdown[classType]) stat.class_breakdown[classType].not_marked += 1;
           }
         }
       }
     }

     const mapped = Array.from(mentorStats.values()).map((mentor: any) => {
       const required = Number(mentor.required_classes || 0);
       const marked = Number(mentor.marked_classes || 0);
       const notMarked = Number(mentor.not_marked_classes || 0);
       const markingPercentage = required > 0 ? Math.round((marked / required) * 1000) / 10 : 0;
       const missingPercentage = required > 0 ? Math.round((notMarked / required) * 1000) / 10 : 0;

       return {
         ...mentor,
         marking_percentage: markingPercentage,
         missing_percentage: missingPercentage,
         attendance: {
           planned_classes: mentor.planned_classes,
           cancelled_classes: mentor.cancelled_classes,
           required_classes: required,
           marked_classes: marked,
           not_marked_classes: notMarked,
           marking_percentage: markingPercentage,
           missing_percentage: missingPercentage,
         },
       };
     });

     const totals = mapped.reduce((acc: any, mentor: any) => {
       acc.planned_classes += mentor.planned_classes;
       acc.cancelled_classes += mentor.cancelled_classes;
       acc.required_classes += mentor.required_classes;
       acc.marked_classes += mentor.marked_classes;
       acc.not_marked_classes += mentor.not_marked_classes;
       return acc;
     }, { planned_classes: 0, cancelled_classes: 0, required_classes: 0, marked_classes: 0, not_marked_classes: 0 });

     return {
       period: { start_date: startDate, end_date: endDate },
       totals,
       data: mapped,
     };
       }
     );

     let filtered = [...basePayload.data];
     if (filter === 'hifz' || filter === 'school' || filter === 'madrasa') {
       filtered = filtered.filter((mentor: any) => mentorClassTotal(mentor, filter) > 0);
     }
     if (search) {
       filtered = filtered.filter((mentor: any) => {
         return (
           String(mentor.name || '').toLowerCase().includes(search) ||
           String(mentor.role || '').toLowerCase().includes(search) ||
           String(mentor.role_label || '').toLowerCase().includes(search) ||
           String(mentor.phone || '').toLowerCase().includes(search)
         );
       });
     }

     const sorters: Record<MentorReportSort, (a: any, b: any) => number> = {
       highest_percentage: (a, b) => (b.marking_percentage || 0) - (a.marking_percentage || 0),
       lowest_percentage: (a, b) => (a.marking_percentage || 0) - (b.marking_percentage || 0),
       most_marked: (a, b) => (b.marked_classes || 0) - (a.marked_classes || 0),
       least_marked: (a, b) => (a.marked_classes || 0) - (b.marked_classes || 0),
       missing_desc: (a, b) => (b.not_marked_classes || 0) - (a.not_marked_classes || 0),
       name: (a, b) => String(a.name || '').localeCompare(String(b.name || '')),
     };
     filtered.sort(sorters[sort] || sorters.lowest_percentage);

     const filteredTotals = filtered.reduce((acc: any, mentor: any) => {
       acc.planned_classes += Number(mentor.planned_classes || 0);
       acc.cancelled_classes += Number(mentor.cancelled_classes || 0);
       acc.required_classes += Number(mentor.required_classes || 0);
       acc.marked_classes += Number(mentor.marked_classes || 0);
       acc.not_marked_classes += Number(mentor.not_marked_classes || 0);
       return acc;
     }, { planned_classes: 0, cancelled_classes: 0, required_classes: 0, marked_classes: 0, not_marked_classes: 0 });

     const averageReportingRate = filtered.length
       ? Math.round((filtered.reduce((sum: number, mentor: any) => sum + Number(mentor.marking_percentage || 0), 0) / filtered.length) * 10) / 10
       : 0;
     const withRequired = filtered.filter((mentor: any) => Number(mentor.required_classes || 0) > 0);
     const summary = {
       teaching_staff_count: filtered.length,
       best_reporting_mentor: withRequired.length ? [...withRequired].sort(sorters.highest_percentage)[0] : null,
       lowest_reporting_mentor: withRequired.length ? [...withRequired].sort(sorters.lowest_percentage)[0] : null,
       average_reporting_rate: averageReportingRate,
       missing_reports_count: filtered.reduce((sum: number, mentor: any) => sum + Number(mentor.not_marked_classes || 0), 0),
     };

     const total = filtered.length;
     const paged = filtered.slice(offset, offset + limit);

     res.json({
       success: true,
       period: basePayload.period,
       totals: filteredTotals,
       summary,
       pagination: { total, limit, offset, has_more: offset + limit < total },
       filters: { filter, sort, search },
       data: paged,
     });
  } catch (error) {
     console.error("Error generating mentor report:", error);
     res.status(500).json({ success: false, error: "Failed to generate mentor report" });
  }
};

export const getUnifiedStudentProgressReport = async (req: Request, res: Response) => {
    try {
        const { student_id, type, start_date, end_date } = req.query;
        if (!student_id || !type || !start_date || !end_date) {
            return res.status(400).json({ success: false, error: "Missing required parameters" });
        }

        if (type === 'Monthly') {
            const endD = new Date(end_date as string);
            const validationDate = new Date(endD);
            validationDate.setDate(validationDate.getDate() + 2); // 2 days after month end
            
            // To ignore time components
            const now = new Date();
            now.setHours(0,0,0,0);
            validationDate.setHours(0,0,0,0);

            if (now < validationDate) {
                return res.status(403).json({ success: false, error: "Monthly report is only available 2 days after the month ends." });
            }
        }

        // Resolve the caller before querying. Teaching staff can only report on
        // students assigned to them in the selected academic year.
        const academicContext = await getAcademicYearContext(db, req.query.academic_year_id);
        const requesterRole = String((req as any).user?.role || '').toLowerCase();
        const requesterIsTeachingStaff = isTeachingStaffRole(requesterRole);
        const requesterStaffId = requesterIsTeachingStaff ? await getStaffId(req) : null;
        if (requesterIsTeachingStaff && !requesterStaffId) {
            return res.status(403).json({ success: false, error: 'Staff profile not found for this account.' });
        }

        const [studentRes, logsRes, lifetimeLogsRes, pointDaysRes] = await Promise.all([
            db.query(
                `SELECT s.adm_no, s.name, s.batch_year, s.standard, s.status, s.photo_url,
                      s.admission_date, COALESCE(s.phone_number, s.phone) AS parent_phone,
                      (SELECT name FROM staff WHERE id = s.hifz_mentor_id) as hifz_mentor,
                      (SELECT name FROM staff WHERE id = s.school_mentor_id) as school_mentor,
                      (SELECT name FROM staff WHERE id = s.madrasa_mentor_id) as madrasa_mentor
               FROM students s
               WHERE s.adm_no = $1
                 AND (
                   $2::uuid IS NULL
                   OR ($3::uuid IS NOT NULL AND EXISTS (
                     SELECT 1 FROM student_year_snapshots sys
                     WHERE sys.student_id = s.adm_no
                       AND sys.academic_year_id = $3::uuid
                       AND (sys.hifz_mentor_id = $2 OR sys.school_mentor_id = $2 OR sys.madrasa_mentor_id = $2)
                   ))
                   OR ($3::uuid IS NULL AND (s.hifz_mentor_id = $2 OR s.school_mentor_id = $2 OR s.madrasa_mentor_id = $2))
                 )`,
                [student_id, requesterStaffId, academicContext.academicYearId]
            ),
            db.query(
                `SELECT id, student_id, mode, entry_date, surah_name,
                        start_v, end_v, start_page, end_page, juz_number, juz_portion
                 FROM hifz_logs
                 WHERE student_id = $1 AND entry_date >= $2 AND entry_date <= $3
                   AND deleted_at IS NULL
                 ORDER BY entry_date DESC, created_at DESC`,
                 [student_id, start_date, end_date]
            ),
            db.query(
                `SELECT id, student_id, mode, entry_date, surah_name,
                        start_v, end_v, start_page, end_page, juz_number
                 FROM hifz_logs
                 WHERE student_id = $1 AND mode = 'New Verses'
                   AND deleted_at IS NULL
                 ORDER BY entry_date DESC, created_at DESC`,
                 [student_id]
            ),
            type === 'Monthly'
                ? db.query(
                    `SELECT expected_class_days
                     FROM hifz_monthly_report_settings
                     WHERE report_month = date_trunc('month', $1::date)::date
                     LIMIT 1`,
                    [start_date]
                )
                : Promise.resolve({ rows: [] as any[] }),
        ]);

        if (studentRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: "Student not found" });
        }

        const snapshotMap = academicContext.mode === 'historical'
            ? await getStudentYearSnapshotMap(
                db,
                [student_id as string],
                academicContext.academicYearId
            )
            : new Map<string, any>();
        const studentRows = studentRes.rows.map((student: any) => applyAcademicSnapshot(student, snapshotMap.get(student.adm_no)));
        const academicBounds = await getAcademicYearBounds(db, academicContext.academicYearId);
        const reportWindow = resolveStudentReportWindow(studentRows[0], start_date as string, end_date as string, academicBounds);
        if (!reportWindow.has_overlap) {
            return res.status(422).json({
                success: false,
                error: "No report is available for this period because it is outside the student's admission or exit dates.",
                report_window: reportWindow,
            });
        }
        const effectiveStudentRows = studentRows.map((student: any) => ({
            ...student,
            report_window: reportWindow,
            report_start_date: reportWindow.effective_start_date,
            report_end_date: reportWindow.effective_end_date,
        }));
        const periodLogs = logsRes.rows.filter((log: any) => {
            const entryDate = toDateKey(log.entry_date);
            return entryDate >= reportWindow.effective_start_date && entryDate <= reportWindow.effective_end_date;
        });

        const attendanceSummaries = await getStudentAttendanceSummaries(
            db,
            effectiveStudentRows,
            reportWindow.effective_start_date,
            reportWindow.effective_end_date,
            undefined,
            academicContext.academicYearId
        );
        const attendanceSummary = attendanceSummaries.get(student_id as string);
        const savedPointDays = pointDaysRes.rows[0]?.expected_class_days;
        // Was this student a Hafiz at the START of the report window? Uses the
        // same rule as the monthly register (count 'New Verses' logs before the
        // period start). A student who completes their 30th Juz during this
        // period stays on the Memorizing layout until the next report.
        const priorNewVerseLogs = lifetimeLogsRes.rows.filter((log: any) => {
            const key = toDateKey(log.entry_date);
            return key < reportWindow.effective_start_date;
        });
        const isHafiz = countCompletedJuz(priorNewVerseLogs) >= 30;
        const firstJuzCompletionDate = getFirstJuzCompletionDate(lifetimeLogsRes.rows);
        const hifzStage: 'MEMORIZING' | 'HAFIZ_REVISION' = isHafiz ? 'HAFIZ_REVISION' : 'MEMORIZING';
        const performance = calculateHifzReportPoints(periodLogs as any, [], {
            expectedClassDaysOverride: type === 'Monthly' && savedPointDays !== null && savedPointDays !== undefined
                ? Number(savedPointDays)
                : attendanceSummary?.pointClassDays || attendanceSummary?.effectiveClasses || 0,
            attendedClasses: attendanceSummary?.weightedAttendedClasses ?? attendanceSummary?.attendedClasses ?? 0,
            countedClasses: attendanceSummary?.effectiveClasses || 0,
            isHafiz,
            firstJuzCompletionDate,
            periodStartDate: reportWindow.effective_start_date,
            periodEndDate: reportWindow.effective_end_date,
            pointDayWeights: attendanceSummary?.pointDayWeights || {},
        });

        // Portion → Juz-value helper (Full = 1, Half = 0.5, Q1-Q4 = 0.25 each).
        const juzPortionValue = (portion: any) => {
            if (portion === 'Full') return 1;
            if (typeof portion === 'string' && portion.includes('Half')) return 0.5;
            if (typeof portion === 'string' && portion.startsWith('Q')) return 0.25;
            return portion ? 1 : 0;
        };

        // Juz Revision counts must match the scoring rule: for Memorizing
        // students they only count strictly after the first-Juz milestone.
        // Legacy pre-milestone rows (from before the write-time guard existed)
        // are excluded from every aggregate the report card renders next to
        // the score so the numbers stay consistent.
        const isEligibleJuzRevisionLog = (log: any) => {
            if (!log?.mode || !(String(log.mode).startsWith('Juz Revision') || (!isHafiz && log.mode === 'Recent Revision' && !!log.juz_number))) return false;
            if (isHafiz) return true;
            if (!firstJuzCompletionDate) return false;
            return toDateKey(log.entry_date) > firstJuzCompletionDate;
        };

        // Compute aggregations in memory for UI compatibility
        const hifzAggByMode = new Map<string, any>();
        periodLogs.forEach((log: any) => {
            const mode = log.mode || 'Unknown';
            const isJuzRev = typeof log.mode === 'string' && (log.mode.startsWith('Juz Revision') || (!isHafiz && log.mode === 'Recent Revision' && !!log.juz_number));
            if (isJuzRev && !isEligibleJuzRevisionLog(log)) return;
            const metric = hifzAggByMode.get(mode) || { mode, entry_count: 0, verses_recited: 0, pages_recited: 0, juz_recited: 0 };
            metric.entry_count++;
            if (log.mode === 'New Verses') {
                if (log.start_page && log.end_page) metric.pages_recited += (Number(log.end_page) - Number(log.start_page) + 1);
                if (log.start_v && log.end_v) metric.verses_recited += Math.max(0, Number(log.end_v) - Number(log.start_v) + 1);
            }
            if (isJuzRev) {
                metric.juz_recited += juzPortionValue(log.juz_portion);
            }
            hifzAggByMode.set(mode, metric);
        });
        const periodNewVerseLogs = periodLogs.filter((log: any) => log.mode === 'New Verses');
        const exactNewPages = calculateCoveredPagesFromLogs(periodNewVerseLogs);
        const newVersesMetric = hifzAggByMode.get('New Verses');
        if (newVersesMetric) {
            // Count exact Madani Mushaf pages and merge overlapping ranges.
            newVersesMetric.pages_recited = exactNewPages;
        }
        // Round Juz totals to 2 decimals for display.
        for (const metric of hifzAggByMode.values()) {
            metric.juz_recited = Math.round((metric.juz_recited + Number.EPSILON) * 100) / 100;
        }
        const hifz_logs_agg = Array.from(hifzAggByMode.values());

        // Total Juz recited — must match the stage the student is scored on,
        // otherwise the "Juz Revised" tile shows a bigger number than the
        // breakdowns above it (bug: plain "Juz Revision" logs inflated the
        // total for Hafiz students who are only supposed to log New/Old).
        const juzRevisionModesForTotal = isHafiz
            ? ['Juz Revision (New)', 'Juz Revision (Old)']
            : ['Juz Revision', 'Juz Revision (New)', 'Juz Revision (Old)'];
        const totalJuzRecited = Math.round(
            (periodLogs
                .filter((l: any) => l.mode && (juzRevisionModesForTotal.includes(l.mode) || (!isHafiz && l.mode === 'Recent Revision' && !!l.juz_number)) && isEligibleJuzRevisionLog(l))
                .reduce((sum: number, l: any) => sum + juzPortionValue(l.juz_portion), 0)
                + Number.EPSILON) * 100
        ) / 100;

        // Hafiz-only breakdown: New vs Old revision Juz totals (0.25 / 0.5 / 1 per portion).
        // Rendered in the Hafiz layout of the report card and PDF.
        const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
        const newJuzRevision = round2(periodLogs
            .filter((l: any) => l.mode === 'Juz Revision (New)' && isEligibleJuzRevisionLog(l))
            .reduce((sum: number, l: any) => sum + juzPortionValue(l.juz_portion), 0));
        const oldJuzRevision = round2(periodLogs
            .filter((l: any) => l.mode === 'Juz Revision (Old)' && isEligibleJuzRevisionLog(l))
            .reduce((sum: number, l: any) => sum + juzPortionValue(l.juz_portion), 0));

        const revision_days = new Set(
            periodLogs.filter(l => l.mode === 'Recent Revision').map(l => {
                // Ensure date format string consistency for Set uniqueness
                return l.entry_date instanceof Date ? l.entry_date.toISOString().split('T')[0] : l.entry_date;
            })
        ).size;

        res.json({
            success: true,
            data: {
                student: { ...effectiveStudentRows[0], academic_year_mode: academicContext.mode },
                academic_year: academicContext.name || '2025-2026',
                report_window: reportWindow,
                attendance: attendanceSummary?.sessions || [],
                attendance_totals: attendanceSummary || null,
                performance,
                hifz_stage: hifzStage,
                period_logs: periodLogs,
                lifetime_new_logs: lifetimeLogsRes.rows,
                hifz_logs_agg,
                hifz_activity: {
                    new_pages_recited: exactNewPages,
                    completed_lifetime_juz: countCompletedJuz(lifetimeLogsRes.rows),
                    juz_recited: totalJuzRecited,
                    new_juz_revision: newJuzRevision,
                    old_juz_revision: oldJuzRevision,
                },
                revision_days
            }
        });
    } catch (error) {
        console.error("Error generating unified progress report:", error);
        res.status(500).json({ success: false, error: "Failed to generate report" });
    }
};
