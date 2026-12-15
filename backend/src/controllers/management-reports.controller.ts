import { Request, Response } from 'express';
import { db } from '../config/db';
import { getAcademicYearContext } from '../utils/academic-year';
import { getStudentAttendanceSummaries } from '../utils/attendance-report';
import { cachedResult, makeCacheKey } from '../utils/server-cache';

const MAX_DAYS = 62;
type Department = 'school' | 'madrasa' | 'hifz';

function dateKey(value: any) {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date);
    const part = (type: string) => parts.find(item => item.type === type)?.value || '';
    return part('year') + '-' + part('month') + '-' + part('day');
}

function datesBetween(start: string, end: string) {
    const dates: string[] = [];
    const cursor = new Date(start + 'T00:00:00+05:30');
    const last = new Date(end + 'T00:00:00+05:30');
    while (cursor <= last && dates.length <= MAX_DAYS) {
        dates.push(dateKey(cursor));
        cursor.setDate(cursor.getDate() + 1);
    }
    return dates;
}

function dayOfWeekFromDateKey(dateStr: string) {
    const [year, month, day] = dateStr.split('-').map(Number);
    if (!year || !month || !day) return new Date(`${dateStr}T12:00:00Z`).getUTCDay();
    return new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
}

function parseList(value: any): string[] {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value !== 'string') return [];
    try {
        const parsed = JSON.parse(value || '[]');
        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
}

function normalizeStandard(value: any) {
    const label = String(value || '').trim();
    if (label === 'Hifz Only') return 'Hifz';
    if (label === '+1 (Plus One)') return 'Plus One';
    if (label === '+2 (Plus Two)') return 'Plus Two';
    return label.endsWith(' Standard') ? label.replace(' Standard', '') : label;
}

function normalizeDepartment(value: any): Department {
    const raw = String(value || 'school').toLowerCase();
    if (raw === 'madrassa') return 'madrasa';
    return raw === 'hifz' || raw === 'madrasa' ? raw : 'school';
}

function boundedInt(value: any, fallback: number, max: number) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.min(parsed, max) : fallback;
}

function scheduleApplies(schedule: any, day: string) {
    if (Number(schedule.day_of_week) !== dayOfWeekFromDateKey(day)) return false;
    const from = dateKey(schedule.effective_from);
    const until = dateKey(schedule.effective_until);
    return (!from || from <= day) && (!until || until >= day);
}

function studentMatchesSchedule(student: any, schedule: any) {
    const scheduleGroups = (schedule.group_ids || []).map(String);
    const studentGroups = (student.group_ids || []).map(String);
    if (scheduleGroups.length) return studentGroups.some((id: string) => scheduleGroups.includes(id));
    const standards = parseList(schedule.standards).map(normalizeStandard);
    return !standards.length || standards.includes(normalizeStandard(student.standard));
}

function cancellationApplies(row: any, studentStandard: string, studentId?: string) {
    if (!row) return false;
    const standards = parseList(row.cancelled_standards).map(normalizeStandard);
    const students = parseList(row.cancelled_students).map(String);
    return (!!studentId && students.includes(studentId)) || (standards.length === 0 ? students.length === 0 : standards.includes(normalizeStandard(studentStandard)));
}

function leaveApplies(leave: any, schedule: any, day: string, studentStandard: string) {
    const start = new Date(day + 'T' + String(schedule.start_time || '00:00:00').slice(0, 8) + '+05:30');
    const end = new Date(day + 'T' + String(schedule.end_time || '00:00:00').slice(0, 8) + '+05:30');
    if (!(start < new Date(leave.end_datetime) && end > new Date(leave.start_datetime))) return false;
    return leave.is_entire_institution
        || parseList(leave.target_classes).map(normalizeStandard).includes(normalizeStandard(studentStandard));
}

function statusCode(value: any) {
    const status = String(value || '').toLowerCase();
    if (status === 'present') return 'P';
    if (status === 'late') return 'T';
    if (status === 'absent' || status === 'outside') return 'A';
    if (status === 'leave') return 'L';
    return 'N';
}

function dayCode(values: string[]) {
    if (!values.length) return '-';
    if (values.every(value => value === 'C')) return 'C';
    const active = values.filter(value => value !== 'C');
    if (active.includes('N')) return 'N';
    if (active.includes('A')) return 'A';
    if (active.every(value => value === 'L')) return 'L';
    if (active.includes('T')) return 'T';
    return 'P';
}

function normalizeSubjectName(value: any) {
    return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

const ALL_SUBJECT_ID = '__all__';

type SubjectGroup = {
    id: string;
    name: string;
    schedules: any[];
    sourceIds: Set<string>;
    isAll?: boolean;
};

function subjectGroupKey(options: Options, _schedule: any, subjectName: string) {
    return [options.academicYearId, options.department, normalizeSubjectName(subjectName)].join('::');
}

function sortSubjectGroups(a: Pick<SubjectGroup, 'name'>, b: Pick<SubjectGroup, 'name'>) {
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}
type Options = {
    academicYearId: string;
    year: any;
    startDate: string;
    endDate: string;
    department: Department;
    standard: string;
    division: string;
    search: string;
    subjectId: string;
    limit: number;
    offset: number;
};

function cacheParts(options: Options) {
    return {
        academic_year_id: options.academicYearId,
        start_date: options.startDate,
        end_date: options.endDate,
        department: options.department,
        standard: options.standard,
        division: options.division,
        search: options.search,
        subject_id: options.subjectId,
        limit: options.limit,
        offset: options.offset,
    };
}

function scheduleStandardsForScope(schedule: any, groups: any[], fallbackStandards: string[]) {
    const scheduleGroupIds = new Set((schedule.group_ids || []).map(String));
    if (scheduleGroupIds.size) {
        return [...new Set(groups
            .filter(group => scheduleGroupIds.has(String(group.group_id)))
            .map(group => normalizeStandard(group.standard))
            .filter(Boolean))];
    }

    const scheduleStandards = parseList(schedule.standards).map(normalizeStandard).filter(Boolean);
    if (!scheduleStandards.length) return fallbackStandards.length ? fallbackStandards : [''];
    if (!fallbackStandards.length) return scheduleStandards;
    return scheduleStandards.filter(standard => fallbackStandards.includes(standard));
}

async function resolveOptions(req: Request): Promise<Options> {
    const context = await getAcademicYearContext(db, req.query.academic_year_id);
    if (!context.academicYearId) throw new Error('No active academic year is configured.');
    const year = await cachedResult(
        makeCacheKey('academic-year:details', { id: context.academicYearId }),
        10 * 60_000,
        async () => {
            const result = await db.query(
                'SELECT id, name, start_date, end_date FROM academic_years WHERE id = $1 LIMIT 1',
                [context.academicYearId],
            );
            return result.rows[0] || null;
        },
    );
    if (!year) throw new Error('Academic year not found.');
    const today = dateKey(new Date());
    const startDate = String(req.query.start_date || dateKey(year.start_date));
    const endDate = String(req.query.end_date || (today < dateKey(year.end_date) ? today : dateKey(year.end_date)));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) {
        throw new Error('A valid start_date and end_date are required.');
    }
    if (datesBetween(startDate, endDate).length > MAX_DAYS) throw new Error('Report range cannot exceed ' + MAX_DAYS + ' days.');
    return {
        academicYearId: context.academicYearId, year, startDate, endDate,
        department: normalizeDepartment(req.query.department),
        standard: String(req.query.standard || '').trim(),
        division: String(req.query.division || '').trim(),
        search: String(req.query.search || '').trim(),
        subjectId: String(req.query.subject_id || '').trim(),
        limit: boundedInt(req.query.limit, 50, 100),
        offset: boundedInt(req.query.offset, 0, 100000),
    };
}

async function loadFilters(academicYearId: string) {
    return cachedResult(
        makeCacheKey('reports:management-filters', { academic_year_id: academicYearId }),
        5 * 60_000,
        async () => {
            const [years, groups] = await Promise.all([
                db.query('SELECT id, name, start_date, end_date, is_current FROM academic_years ORDER BY start_date DESC'),
                db.query(`
                    SELECT g.id AS group_id, g.department, g.standard, COALESCE(g.division, '') AS division
                    FROM attendance_groups g
                    WHERE g.academic_year_id = $1
                      AND EXISTS (
                          SELECT 1
                          FROM attendance_schedules a
                          LEFT JOIN attendance_schedule_groups asg ON asg.schedule_id = a.id
                          WHERE a.academic_year_id = g.academic_year_id
                            AND (a.is_deleted = false OR a.is_deleted IS NULL)
                            AND (CASE WHEN LOWER(a.class_type) = 'madrassa' THEN 'madrasa' ELSE LOWER(a.class_type) END) =
                                (CASE WHEN LOWER(g.department) = 'madrassa' THEN 'madrasa' ELSE LOWER(g.department) END)
                            AND (
                                asg.group_id = g.id
                                OR (
                                    asg.group_id IS NULL
                                    AND (
                                        a.standards IS NULL
                                        OR a.standards::text = '[]'
                                        OR a.standards::text ILIKE '%' || g.standard || '%'
                                    )
                                )
                            )
                      )
                    ORDER BY g.department, g.standard, division
                `, [academicYearId]),
            ]);
            return { academic_years: years.rows, groups: groups.rows };
        },
    );
}
async function loadRoster(options: Options) {
    const sql = `
        WITH selected_groups AS (
            SELECT g.id, g.standard, COALESCE(g.division, '') AS division
            FROM attendance_groups g
            WHERE g.academic_year_id = $1
              AND (CASE WHEN LOWER(g.department) = 'madrassa' THEN 'madrasa' ELSE LOWER(g.department) END) = $2
              AND ($3 = '' OR g.standard = $3)
              AND ($4 = '' OR COALESCE(g.division, '') = $4)
              AND EXISTS (
                  SELECT 1
                  FROM attendance_schedules a
                  LEFT JOIN attendance_schedule_groups asg ON asg.schedule_id = a.id
                  WHERE a.academic_year_id = g.academic_year_id
                    AND (a.is_deleted = false OR a.is_deleted IS NULL)
                    AND (CASE WHEN LOWER(a.class_type) = 'madrassa' THEN 'madrasa' ELSE LOWER(a.class_type) END) = $2
                    AND (
                        asg.group_id = g.id
                        OR (
                            asg.group_id IS NULL
                            AND (
                                a.standards IS NULL
                                OR a.standards::text = '[]'
                                OR a.standards::text ILIKE '%' || g.standard || '%'
                            )
                        )
                    )
              )
        ),
        grouped AS (
            SELECT s.adm_no, s.name, s.photo_url, p.standard,
                   COALESCE(NULLIF(g.division, ''), p.division, '') AS division,
                   array_agg(DISTINCT g.id) AS group_ids
            FROM selected_groups g
            JOIN attendance_group_students gs ON gs.group_id = g.id
            JOIN students s ON s.adm_no = gs.student_id AND s.status = 'active'
            JOIN academic_student_placements p ON p.student_id = s.adm_no AND p.academic_year_id = $1 AND p.status = 'active'
            GROUP BY s.adm_no, s.name, s.photo_url, p.standard, g.division, p.division
        ),
        fallback AS (
            SELECT s.adm_no, s.name, s.photo_url, p.standard, COALESCE(p.division, '') AS division,
                   ARRAY[]::uuid[] AS group_ids
            FROM academic_student_placements p
            JOIN students s ON s.adm_no = p.student_id AND s.status = 'active'
            WHERE p.academic_year_id = $1
              AND p.status = 'active'
              AND NOT EXISTS (SELECT 1 FROM selected_groups)
              AND ($3 = '' OR p.standard = $3)
              AND ($4 = '' OR COALESCE(p.division, '') = $4)
        ),
        roster AS (SELECT * FROM grouped UNION ALL SELECT * FROM fallback),
        filtered AS (
            SELECT *, COUNT(*) OVER()::int AS total_count
            FROM roster
            WHERE ($5 = '' OR name ILIKE '%' || $5 || '%' OR adm_no ILIKE '%' || $5 || '%')
        )
        SELECT * FROM filtered
        ORDER BY standard, division, name
        LIMIT $6 OFFSET $7
    `;
    return db.query(sql, [options.academicYearId, options.department, options.standard, options.division, options.search, options.limit, options.offset]);
}

function pageInfo(students: any[], options: Options) {
    const total = Number(students[0]?.total_count || 0);
    return { total, limit: options.limit, offset: options.offset, has_more: options.offset + options.limit < total };
}

export const getManagementAttendanceReport = async (req: Request, res: Response) => {
    try {
        const options = await resolveOptions(req);
        const result = await cachedResult(makeCacheKey('reports:management-attendance:v7', cacheParts(options)), 120000, async () => {
            const scheduleSql = `
                SELECT a.id, a.name, a.class_type, a.standards, a.day_of_week, a.start_time, a.end_time, a.effective_from, a.effective_until, 
                       a.mentor_id, sub.id AS subject_id, sub.name AS subject_name, sub.mentor_id AS subject_mentor_id,
                       COALESCE(array_agg(DISTINCT asg.group_id) FILTER (WHERE asg.group_id IS NOT NULL), ARRAY[]::uuid[]) AS group_ids 
                FROM attendance_schedules a 
                LEFT JOIN attendance_subjects sub ON sub.id = a.subject_id
                LEFT JOIN attendance_schedule_groups asg ON asg.schedule_id = a.id 
                WHERE a.academic_year_id = $1 
                  AND (CASE WHEN LOWER(a.class_type) = 'madrassa' THEN 'madrasa' ELSE LOWER(a.class_type) END) = $2 
                  AND a.effective_from <= $4::date 
                  AND (a.effective_until IS NULL OR a.effective_until >= $3::date) 
                  AND (a.is_deleted = false OR a.is_deleted IS NULL)
                GROUP BY a.id, sub.id, sub.name, sub.mentor_id
            `;
            const [filters, rosterResult, schedulesResult, cancellationsResult, leavesResult, classMarksResult, studentLeavesResult] = await Promise.all([
                loadFilters(options.academicYearId),
                loadRoster(options),
                db.query(scheduleSql, [options.academicYearId, options.department, options.startDate, options.endDate]),
                db.query('SELECT schedule_id, date, cancelled_standards, cancelled_students, COALESCE(is_restored, false) AS is_restored FROM attendance_cancellations WHERE date BETWEEN $1::date AND $2::date', [options.startDate, options.endDate]),
                db.query('SELECT start_datetime, end_datetime, target_classes, is_entire_institution FROM institutional_leaves WHERE start_datetime < ($2::date + 1) AND end_datetime >= $1::date', [options.startDate, options.endDate]),
                db.query('SELECT schedule_id, date FROM attendance_marks WHERE date BETWEEN $1::date AND $2::date', [options.startDate, options.endDate]),
                db.query(`SELECT student_id, start_datetime, COALESCE(actual_return_datetime, end_datetime, 'infinity'::timestamptz) as effective_end_datetime 
                          FROM student_leaves 
                          WHERE status = 'outside' AND start_datetime < ($2::date + 1) AND COALESCE(actual_return_datetime, end_datetime, 'infinity'::timestamptz) >= $1::date`, [options.startDate, options.endDate]),
            ]);
            const students = rosterResult.rows;
            const marksResult = students.length
                ? await db.query('SELECT student_id, schedule_id, date, status FROM student_attendance_marks WHERE date BETWEEN $1::date AND $2::date AND student_id = ANY($3::text[])', [options.startDate, options.endDate, students.map((student: any) => student.adm_no)])
                : { rows: [] as any[] };
            const marks = new Map(marksResult.rows.map((row: any) => [row.student_id + '|' + row.schedule_id + '|' + dateKey(row.date), row]));
            const cancellations = new Map(cancellationsResult.rows.map((row: any) => [row.schedule_id + '|' + dateKey(row.date), row]));
            const classMarks = new Set(classMarksResult.rows.map((row: any) => row.schedule_id + '|' + dateKey(row.date)));
            const dates = datesBetween(options.startDate, options.endDate);
            
            const outsideLeaves = studentLeavesResult.rows;
            function wasOutside(studentId: string, day: string) {
                return outsideLeaves.some((l: any) => l.student_id === studentId && dateKey(l.start_datetime) <= day && dateKey(l.effective_end_datetime) >= day);
            }

            const scopedGroups = filters.groups.filter((group: any) =>
                normalizeDepartment(group.department) === options.department
                && (!options.standard || normalizeStandard(group.standard) === normalizeStandard(options.standard))
                && (!options.division || String(group.division || '') === options.division)
            );
            const scopedStandards = [...new Set(scopedGroups.map((group: any) => normalizeStandard(group.standard)).filter(Boolean))] as string[];
            if (!scopedStandards.length && options.standard) scopedStandards.push(normalizeStandard(options.standard));

            // Group schedules by logical subject, not by schedule/batch/division rows.
            const subjectsMap = new Map<string, SubjectGroup>();
            for (const schedule of schedulesResult.rows) {
                const subjectName = String(schedule.subject_name || schedule.name || 'Unnamed Subject').trim();
                const key = subjectGroupKey(options, schedule, subjectName);
                if (!subjectsMap.has(key)) {
                    subjectsMap.set(key, {
                        id: key,
                        name: subjectName,
                        schedules: [],
                        sourceIds: new Set<string>(),
                    });
                }
                const subject = subjectsMap.get(key)!;
                subject.schedules.push(schedule);
                if (schedule.subject_id) subject.sourceIds.add(String(schedule.subject_id));
                subject.sourceIds.add(String(schedule.id));
            }

            const activeSubjectGroups = Array.from(subjectsMap.values())
                .filter(subject => students.some((student: any) =>
                    subject.schedules.some((schedule: any) => studentMatchesSchedule(student, schedule))
                ))
                .sort(sortSubjectGroups);

            if (activeSubjectGroups.length > 1) {
                const allSchedules = activeSubjectGroups.flatMap(subject => subject.schedules);
                const allSourceIds = new Set<string>();
                for (const subject of activeSubjectGroups) {
                    for (const sourceId of subject.sourceIds) allSourceIds.add(sourceId);
                }
                subjectsMap.set(ALL_SUBJECT_ID, {
                    id: ALL_SUBJECT_ID,
                    name: 'All subjects',
                    schedules: allSchedules,
                    sourceIds: allSourceIds,
                    isAll: true,
                });
            }

            const activeSubjects = [
                ...(activeSubjectGroups.length > 1 ? [{ id: ALL_SUBJECT_ID, name: 'All subjects' }] : []),
                ...activeSubjectGroups.map(subject => ({ id: subject.id, name: subject.name })),
            ];

            let selectedSubId = options.subjectId;
            if (selectedSubId && !subjectsMap.has(selectedSubId)) {
                const legacyMatch = activeSubjectGroups.find(subject => subject.sourceIds.has(selectedSubId));
                selectedSubId = legacyMatch?.id || '';
            }
            if (!selectedSubId || !subjectsMap.has(selectedSubId)) {
                selectedSubId = activeSubjects[0]?.id || '';
            }

            const subjectsData = [];
            
            if (selectedSubId && subjectsMap.has(selectedSubId)) {
                const subject = subjectsMap.get(selectedSubId)!;
                const summary = { total_classes: 0, completed: 0, pending: 0, cancelled: 0, present: 0, absent: 0, leave: 0 };
                
                // Get all dates where this subject is scheduled
                const subjectDatesSet = new Set<string>();
                for (const schedule of subject.schedules) {
                    const scheduleDates = dates.filter(day => scheduleApplies(schedule, day));
                    for (const d of scheduleDates) {
                        subjectDatesSet.add(d);
                    }
                }
                const subjectDates = Array.from(subjectDatesSet).sort();
                
                if (subjectDates.length > 0) {
                    // Calculate summary totals across all schedules/sessions in this subject
                    for (const schedule of subject.schedules) {
                        const applicableStandards = scheduleStandardsForScope(schedule, scopedGroups, scopedStandards);
                        if (!applicableStandards.length) continue;
                        
                        const scheduleDates = dates.filter(day => scheduleApplies(schedule, day));
                        for (const day of scheduleDates) {
                            summary.total_classes += 1;
                            const cancellation = cancellations.get(schedule.id + '|' + day);
                            const fullyCancelled = cancellation?.is_restored
                                ? false
                                : applicableStandards.every(standard =>
                                    cancellationApplies(cancellation, standard)
                                    || leavesResult.rows.some((leave: any) => leaveApplies(leave, schedule, day, standard))
                                );
                            if (fullyCancelled) summary.cancelled += 1;
                            else if (classMarks.has(schedule.id + '|' + day)) summary.completed += 1;
                            else summary.pending += 1;
                        }
                    }

                    // Process student rows
                    const rows = students.filter((student: any) =>
                        subject.schedules.some((schedule: any) => studentMatchesSchedule(student, schedule))
                    ).map((student: any) => {
                        const totals = { present: 0, late: 0, absent: 0, leave: 0, pending: 0, cancelled: 0, total: 0 };
                        const cells: Record<string, string> = {};
                        
                        for (const day of subjectDates) {
                            // Find all schedules of this subject that apply to this student on this day
                            const studentSchedules = subject.schedules.filter((schedule: any) =>
                                scheduleApplies(schedule, day) && studentMatchesSchedule(student, schedule)
                            );
                            
                            if (studentSchedules.length === 0) {
                                continue;
                            }
                            
                            const dayCodes: string[] = [];
                            for (const schedule of studentSchedules) {
                                const slotCancel = cancellations.get(schedule.id + '|' + day);
                                const cancelled = slotCancel?.is_restored
                                    ? false
                                    : (cancellationApplies(slotCancel, student.standard, student.adm_no)
                                        || leavesResult.rows.some((leave: any) => leaveApplies(leave, schedule, day, student.standard)));
                                if (cancelled) {
                                    dayCodes.push('C');
                                    continue;
                                }
                                
                                let code = statusCode(marks.get(student.adm_no + '|' + schedule.id + '|' + day)?.status);
                                if (code === 'N' && wasOutside(student.adm_no, day)) {
                                    code = 'A';
                                }
                                dayCodes.push(code);
                            }
                            
                            const resolvedCode = dayCode(dayCodes);
                            cells[day] = resolvedCode;
                            
                            // Cells summarize a day; totals must count every session,
                            // including multiple occurrences of the same subject.
                            const totalCodes = dayCodes;
                            for (const totalCode of totalCodes) {
                                if (totalCode === 'C') {
                                    totals.cancelled += 1;
                                } else {
                                    totals.total += 1;
                                    if (totalCode === 'N') totals.pending += 1;
                                    if (totalCode === 'T') totals.late += 1;
                                    if (totalCode === 'P') { totals.present += 1; summary.present += 1; }
                                    if (totalCode === 'A') { totals.absent += 1; summary.absent += 1; }
                                    if (totalCode === 'L') { totals.leave += 1; summary.leave += 1; }
                                }
                            }
                        }
                        
                        const denominator = totals.total;
                        return {
                            adm_no: student.adm_no, name: student.name, photo_url: student.photo_url,
                            standard: student.standard, division: student.division, cells, ...totals,
                            percentage: denominator ? Math.min(totals.pending > 0 ? 99.9 : 100, Math.round((totals.present + totals.late) / denominator * 1000) / 10) : 0,
                        };
                    });
                    
                    subjectsData.push({
                        id: subject.id,
                        name: subject.name,
                        dates: subjectDates,
                        summary,
                        data: rows
                    });
                }
            }

            return {
                academic_year: options.year,
                period: { start_date: options.startDate, end_date: options.endDate },
                filters, dates, pagination: pageInfo(students, options), subjects: activeSubjects, schedules: subjectsData,
            };
        });
        return res.json({ success: true, ...result });
    } catch (error: any) {
        const message = error?.message || 'Failed to generate attendance report.';
        return res.status(message.includes('required') || message.includes('exceed') ? 400 : 500).json({ success: false, error: message });
    }
};
/**
 * GET /reports/leaderboard
 * Top-performing students for the leadership portal home.
 * Returns top N students ranked by a composite score:
 *   score = attendance_pct * 0.5 + min(recited_days / 25, 1) * 50
 * Period: current calendar month (or ?start_date / ?end_date override).
 * Leadership roles only.
 */
export const getTopPerformanceLeaderboard = async (req: Request, res: Response) => {
    try {
        const now = new Date();
        const defaultStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
        const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const defaultEnd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

        const startDate: string = typeof req.query.start_date === 'string' ? req.query.start_date : defaultStart;
        const endDate: string = typeof req.query.end_date === 'string' ? req.query.end_date : defaultEnd;
        const limit = Math.min(50, Math.max(5, parseInt(String(req.query.limit ?? '20'), 10)));

        const cacheKey = makeCacheKey('reports:leaderboard:v1', { startDate, endDate, limit });
        const result = await cachedResult(cacheKey, 120000, async () => {
            // Single SQL: join students with attendance marks and hifz logs, compute score
            const sql = `
                WITH att AS (
                    SELECT
                        sam.student_id,
                        COUNT(*) FILTER (WHERE sam.status = 'Present')::numeric AS present_classes,
                        COUNT(*) FILTER (WHERE sam.status IN ('Present','Absent'))::numeric AS marked_classes
                    FROM student_attendance_marks sam
                    JOIN attendance_schedules sch ON sch.id = sam.schedule_id
                    WHERE sam.date BETWEEN $1::date AND $2::date
                      AND sch.deleted_at IS NULL
                    GROUP BY sam.student_id
                ),
                hifz AS (
                    SELECT
                        student_id,
                        COUNT(DISTINCT entry_date)::int AS recited_days,
                        COUNT(*) FILTER (WHERE mode = 'New Verses')::int AS new_entries
                    FROM hifz_logs
                    WHERE entry_date BETWEEN $1::date AND $2::date
                      AND deleted_at IS NULL
                    GROUP BY student_id
                )
                SELECT
                    s.adm_no,
                    s.name,
                    s.photo_url,
                    s.standard,
                    s.division,
                    COALESCE(att.present_classes, 0) AS present,
                    COALESCE(att.marked_classes, 0) AS marked,
                    CASE WHEN COALESCE(att.marked_classes, 0) > 0
                         THEN ROUND(COALESCE(att.present_classes, 0) / att.marked_classes * 100, 1)
                         ELSE 0 END AS attendance_pct,
                    COALESCE(hifz.recited_days, 0) AS recited_days,
                    COALESCE(hifz.new_entries, 0) AS new_entries,
                    ROUND(
                        CASE WHEN COALESCE(att.marked_classes, 0) > 0
                             THEN COALESCE(att.present_classes, 0) / att.marked_classes * 100
                             ELSE 0 END * 0.5
                        + LEAST(COALESCE(hifz.recited_days, 0)::numeric / 25, 1) * 50
                    , 1) AS score
                FROM students s
                LEFT JOIN att ON att.student_id = s.adm_no
                LEFT JOIN hifz ON hifz.student_id = s.adm_no
                WHERE s.status = 'active'
                ORDER BY score DESC, s.name ASC
                LIMIT $3
            `;
            const { rows } = await db.query(sql, [startDate, endDate, limit]);
            return {
                period: { start_date: startDate, end_date: endDate },
                data: rows.map((r: any, i: number) => ({
                    rank: i + 1,
                    adm_no: r.adm_no,
                    name: r.name,
                    photo_url: r.photo_url,
                    standard: r.standard,
                    division: r.division,
                    present: Number(r.present),
                    marked: Number(r.marked),
                    attendance_pct: Number(r.attendance_pct),
                    recited_days: Number(r.recited_days),
                    new_entries: Number(r.new_entries),
                    score: Number(r.score),
                })),
            };
        });
        return res.json({ success: true, ...result });
    } catch (error: any) {
        return res.status(500).json({ success: false, error: error?.message || 'Failed to load leaderboard.' });
    }
};

export const getManagementProgressReport = async (req: Request, res: Response) => {
    try {
        const options = await resolveOptions(req);
        const result = await cachedResult(makeCacheKey('reports:management-progress:v3', cacheParts(options)), 120000, async () => {
            const [filters, rosterResult] = await Promise.all([loadFilters(options.academicYearId), loadRoster(options)]);
            const students = rosterResult.rows.map((student: any) => ({
                ...student, attendance_standard: student.standard,
                report_start_date: options.startDate, report_end_date: options.endDate,
            }));
            const hifzSql = "SELECT student_id, COUNT(DISTINCT entry_date)::int AS recited_days, COUNT(*) FILTER (WHERE mode = 'New Verses')::int AS new_entries, COUNT(*) FILTER (WHERE mode = 'Recent Revision')::int AS recent_entries, COUNT(*) FILTER (WHERE mode IN ('Juz Revision', 'Juz Revision New', 'Juz Revision Old'))::int AS juz_entries FROM hifz_logs WHERE student_id = ANY($1::text[]) AND entry_date BETWEEN $2::date AND $3::date AND deleted_at IS NULL GROUP BY student_id";
            const [attendance, hifzResult] = await Promise.all([
                getStudentAttendanceSummaries(db, students, options.startDate, options.endDate, options.department, options.academicYearId),
                students.length ? db.query(hifzSql, [students.map((student: any) => student.adm_no), options.startDate, options.endDate]) : Promise.resolve({ rows: [] as any[] }),
            ]);
            const hifz = new Map(hifzResult.rows.map((row: any) => [row.student_id, row]));
            const rows = students.map((student: any) => {
                const a = attendance.get(student.adm_no);
                const h: any = hifz.get(student.adm_no) || {};
                const denominator = Number(a?.effectiveClasses || 0);
                return {
                    adm_no: student.adm_no, name: student.name, photo_url: student.photo_url,
                    standard: student.standard, division: student.division,
                    present: a?.presentClasses || 0, late: a?.lateClasses || 0, absent: a?.absentClasses || 0,
                    leave: a?.leaveClasses || 0, cancelled: a?.cancelledClasses || 0,
                    pending: a?.pendingClasses || 0,
                    attendance_percentage: denominator ? Math.min(a?.pendingClasses ? 99.9 : 100, Math.round(Number(a?.attendedClasses || 0) / denominator * 1000) / 10) : 0,
                    recited_days: Number(h.recited_days || 0), new_entries: Number(h.new_entries || 0),
                    recent_entries: Number(h.recent_entries || 0), juz_entries: Number(h.juz_entries || 0),
                };
            });
            return {
                academic_year: options.year, period: { start_date: options.startDate, end_date: options.endDate }, filters,
                summary: {
                    students: Number(students[0]?.total_count || 0),
                    present: rows.reduce((sum: number, row: any) => sum + row.present, 0),
                    absent: rows.reduce((sum: number, row: any) => sum + row.absent, 0),
                    recited_days: rows.reduce((sum: number, row: any) => sum + row.recited_days, 0),
                },
                pagination: pageInfo(students, options), data: rows,
            };
        });
        return res.json({ success: true, ...result });
    } catch (error: any) {
        const message = error?.message || 'Failed to generate progress report.';
        return res.status(message.includes('required') || message.includes('exceed') ? 400 : 500).json({ success: false, error: message });
    }
};
