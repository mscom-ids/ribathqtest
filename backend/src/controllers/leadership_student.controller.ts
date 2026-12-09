import { Request, Response } from 'express';
import { db } from '../config/db';
import { getAcademicYearContext } from '../utils/academic-year';
import { calculateCoveredPagesFromLogs } from '../utils/quran-data';
import { countCompletedJuz } from '../utils/quran-juz';
import { cachedResult, makeCacheKey } from '../utils/server-cache';

const INDIA_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

function currentIndiaDate(): string {
    return INDIA_DATE_FORMATTER.format(new Date());
}

export function resolveLeadershipMonthPeriod(rawMonth: unknown) {
    const today = currentIndiaDate();
    const fallbackMonth = today.slice(0, 7);
    const candidate = typeof rawMonth === 'string' && /^\d{4}-\d{2}$/.test(rawMonth.trim())
        ? rawMonth.trim()
        : fallbackMonth;
    const [yearText, monthText] = candidate.split('-');
    const year = Number(yearText);
    const monthNumber = Number(monthText);
    if (!Number.isInteger(year) || !Number.isInteger(monthNumber) || monthNumber < 1 || monthNumber > 12) {
        const [fy, fm] = fallbackMonth.split('-');
        const last = new Date(Date.UTC(Number(fy), Number(fm), 0)).getUTCDate();
        return {
            month: fallbackMonth,
            startDate: `${fallbackMonth}-01`,
            endDate: `${fallbackMonth}-${String(last).padStart(2, '0')}`,
            today,
        };
    }
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    return {
        month: candidate,
        startDate: `${candidate}-01`,
        endDate: `${candidate}-${String(lastDay).padStart(2, '0')}`,
        today,
    };
}

function juzPortionWeight(portion: unknown): number {
    if (!portion) return 0;
    const text = String(portion);
    if (text.includes('Half')) return 0.5;
    if (text.startsWith('Q')) return 0.25;
    return 1;
}

export function summarizeLeadershipMonthlyHifz(
    monthLogs: Array<{
        entry_date?: string | null;
        mode?: string | null;
        surah_name?: string | null;
        start_v?: number | null;
        end_v?: number | null;
        start_page?: number | null;
        end_page?: number | null;
        juz_number?: number | null;
        juz_portion?: string | null;
    }>,
) {
    const newLogs = monthLogs.filter(log => log.mode === 'New Verses');
    const newPages = parseFloat(calculateCoveredPagesFromLogs(newLogs).toFixed(1));
    const recentDates = new Set<string>();
    let juzRevision = 0;

    for (const log of monthLogs) {
        if (log.mode === 'Recent Revision' && log.entry_date) {
            recentDates.add(String(log.entry_date).slice(0, 10));
        }
        if (
            log.mode === 'Juz Revision'
            || log.mode === 'Juz Revision (New)'
            || log.mode === 'Juz Revision (Old)'
            || (log.mode === 'Recent Revision' && log.juz_number)
        ) {
            juzRevision += juzPortionWeight(log.juz_portion);
        }
    }

    return {
        new_pages: newPages,
        recent_days: recentDates.size,
        juz_revision: parseFloat(juzRevision.toFixed(2)),
        entries_count: monthLogs.length,
    };
}

export const getLeadershipStudentOverview = async (req: Request, res: Response) => {
    try {
        const studentId = String(req.params.studentId || '').trim();
        if (!studentId) {
            return res.status(400).json({ success: false, error: 'Student admission number is required' });
        }

        const { month, startDate, endDate, today } = resolveLeadershipMonthPeriod(req.query.month);
        const academicContext = await getAcademicYearContext(db, req.query.academic_year_id);

        const payload = await cachedResult(
            makeCacheKey('leadership:student-overview', {
                studentId,
                month,
                academicYearId: academicContext.academicYearId || 'default',
            }),
            30_000,
            async () => {
                const studentPromise = db.query(
                    `SELECT s.adm_no, s.name, s.photo_url, s.status, s.gender, s.batch_year,
                            s.admission_date::text AS admission_date, s.father_name, s.place,
                            COALESCE(NULLIF(TRIM(s.phone_number), ''), NULLIF(TRIM(s.phone), '')) AS phone,
                            COALESCE(placement.standard, snapshot.school_standard, s.standard) AS standard,
                            COALESCE(placement.division, snapshot.school_section) AS division,
                            COALESCE(
                                hp.hifz_stage,
                                CASE WHEN COALESCE(hp.completed_hifz, false) THEN 'HAFIZ_REVISION' ELSE 'MEMORIZING' END
                            ) AS hifz_stage,
                            hp.completed_date::text AS hifz_completed_date,
                            hm.name AS hifz_mentor_name,
                            sm.name AS school_mentor_name,
                            mm.name AS madrasa_mentor_name
                     FROM students s
                     LEFT JOIN academic_years ay ON ay.is_current = true
                     LEFT JOIN academic_student_placements placement
                       ON placement.student_id = s.adm_no
                      AND placement.academic_year_id = COALESCE($2::uuid, ay.id)
                      AND placement.status = 'active'
                     LEFT JOIN student_year_snapshots snapshot
                       ON snapshot.student_id = s.adm_no
                      AND snapshot.academic_year_id = COALESCE($2::uuid, ay.id)
                     LEFT JOIN student_hifz_profiles hp ON hp.student_id = s.adm_no
                     LEFT JOIN staff hm ON hm.id = COALESCE(snapshot.hifz_mentor_id, hp.mentor_id, s.hifz_mentor_id)
                     LEFT JOIN staff sm ON sm.id = COALESCE(snapshot.school_mentor_id, s.school_mentor_id)
                     LEFT JOIN staff mm ON mm.id = COALESCE(snapshot.madrasa_mentor_id, s.madrasa_mentor_id)
                     WHERE s.adm_no = $1
                     LIMIT 1`,
                    [studentId, academicContext.academicYearId],
                );

                const lifetimeNewLogsPromise = db.query(
                    `SELECT surah_name, start_v, end_v
                     FROM hifz_logs
                     WHERE student_id = $1
                       AND mode = 'New Verses'
                       AND deleted_at IS NULL
                       AND surah_name IS NOT NULL
                       AND start_v IS NOT NULL
                       AND end_v IS NOT NULL`,
                    [studentId],
                );

                const monthLogsPromise = db.query(
                    `SELECT id, entry_date::text AS entry_date, mode, surah_name,
                            start_v, end_v, start_page, end_page, juz_number, juz_portion
                     FROM hifz_logs
                     WHERE student_id = $1
                       AND entry_date >= $2::date
                       AND entry_date <= $3::date
                       AND deleted_at IS NULL
                     ORDER BY entry_date DESC, created_at DESC`,
                    [studentId, startDate, endDate],
                );

                const recentLogsPromise = db.query(
                    `SELECT id, entry_date::text AS entry_date, mode, surah_name,
                            start_v, end_v, start_page, end_page, juz_number, juz_portion
                     FROM hifz_logs
                     WHERE student_id = $1
                       AND deleted_at IS NULL
                     ORDER BY entry_date DESC, created_at DESC
                     LIMIT 8`,
                    [studentId],
                );

                const leaveTotalsPromise = db.query(
                    `WITH days AS (
                        SELECT day AT TIME ZONE 'Asia/Kolkata' AS start_at,
                               (day + interval '1 day') AT TIME ZONE 'Asia/Kolkata' AS end_at
                        FROM generate_series($2::date::timestamp, $3::date::timestamp, interval '1 day') AS days(day)
                    ), applicable_leaves AS (
                        SELECT il.start_datetime AS start_at, il.end_datetime AS end_at, 'institutional' AS kind
                        FROM institutional_leaves il
                        JOIN students s ON s.adm_no = $1
                        WHERE il.start_datetime < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
                          AND il.end_datetime > ($2::date::timestamp AT TIME ZONE 'Asia/Kolkata')
                          AND NOT EXISTS (
                              SELECT 1 FROM leave_exceptions ex
                              WHERE ex.institutional_leave_id = il.id AND ex.student_id = s.adm_no
                          )
                          AND CASE
                              WHEN jsonb_array_length(il.target_student_ids) > 0 THEN il.target_student_ids ? s.adm_no
                              ELSE il.is_entire_institution OR to_jsonb(il.target_classes) ?| ARRAY[s.standard, s.school_standard, s.hifz_standard, s.madrassa_standard]
                          END
                        UNION ALL
                        SELECT sl.start_datetime,
                               COALESCE(sl.actual_return_datetime, CASE WHEN sl.status = 'outside' THEN now() ELSE sl.end_datetime END, now()),
                               CASE WHEN sl.leave_type IN ('on-campus', 'internal') THEN 'on_campus'
                                    WHEN sl.leave_type = 'institutional' THEN 'institutional'
                                    ELSE 'outside' END
                        FROM student_leaves sl
                        WHERE sl.student_id = $1
                          AND sl.status IN ('approved', 'outside', 'returned', 'completed')
                          AND sl.institutional_leave_id IS NULL
                    )
                    SELECT COUNT(DISTINCT days.start_at) FILTER (WHERE kind = 'outside')::int AS outside_days,
                           COUNT(DISTINCT days.start_at) FILTER (WHERE kind = 'on_campus')::int AS on_campus_days,
                           COUNT(DISTINCT days.start_at) FILTER (WHERE kind = 'institutional')::int AS institutional_days
                    FROM days
                    JOIN applicable_leaves l
                      ON l.start_at < LEAST(days.end_at, now())
                     AND l.end_at > days.start_at`,
                    [studentId, startDate, endDate],
                );

                const monthlyLeavesPromise = db.query(
                    `SELECT sl.id, sl.leave_type, sl.status, sl.return_status,
                            sl.start_datetime, sl.end_datetime, sl.actual_exit_datetime,
                            sl.actual_return_datetime, sl.reason_category, sl.reason,
                            sl.companion_name, il.name AS institutional_leave_name
                     FROM student_leaves sl
                     LEFT JOIN institutional_leaves il ON il.id = sl.institutional_leave_id
                     WHERE sl.student_id = $1
                       AND COALESCE(sl.leave_type, '') <> 'outdoor'
                       AND sl.institutional_leave_id IS NULL
                       AND sl.status IN ('approved', 'outside', 'returned', 'completed', 'pending')
                       AND sl.start_datetime < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
                       AND COALESCE(sl.actual_return_datetime, CASE WHEN sl.status = 'outside' THEN now() ELSE sl.end_datetime END, sl.start_datetime)
                           >= ($2::date::timestamp AT TIME ZONE 'Asia/Kolkata')
                     ORDER BY COALESCE(sl.start_datetime, sl.created_at) DESC
                     LIMIT 25`,
                    [studentId, startDate, endDate],
                );

                const activeOutsidePromise = db.query(
                    `SELECT sl.id, sl.leave_type, sl.status, sl.start_datetime, sl.end_datetime,
                            sl.actual_exit_datetime, sl.reason_category, sl.reason,
                            sl.companion_name, il.name AS institutional_leave_name
                     FROM student_leaves sl
                     LEFT JOIN institutional_leaves il ON il.id = sl.institutional_leave_id
                     WHERE sl.student_id = $1
                       AND sl.status = 'outside'
                     ORDER BY COALESCE(sl.start_datetime, sl.created_at) DESC
                     LIMIT 1`,
                    [studentId],
                );

                const attendancePromise = db.query(
                    `SELECT COUNT(*) FILTER (WHERE UPPER(status) = 'PRESENT')::int AS present,
                            COUNT(*) FILTER (WHERE UPPER(status) = 'ABSENT')::int AS absent,
                            COUNT(*) FILTER (WHERE UPPER(status) = 'LEAVE')::int AS on_leave,
                            COUNT(*) FILTER (WHERE UPPER(status) = 'LATE')::int AS late,
                            COUNT(*)::int AS total
                     FROM student_attendance_marks
                     WHERE student_id = $1
                       AND date >= $2::date
                       AND date <= $3::date`,
                    [studentId, startDate, endDate],
                );

                const financePromise = db.query(
                    `SELECT COALESCE(SUM(balance), 0)::numeric(12,2) AS pending_balance,
                            COALESCE(SUM(balance) FILTER (WHERE due_date < $2::date), 0)::numeric(12,2) AS overdue_balance
                     FROM finance_obligations
                     WHERE student_id = $1
                       AND voided_at IS NULL
                       AND approval_status = 'approved'
                       AND balance > 0`,
                    [studentId, today],
                ).catch((err: any) => (err?.code === '42P01'
                    ? { rows: [{ pending_balance: 0, overdue_balance: 0 }] }
                    : Promise.reject(err)));

                const disciplinePromise = db.query(
                    `SELECT COUNT(*) FILTER (WHERE status NOT IN ('closed', 'cancelled'))::int AS active_count,
                            COUNT(*)::int AS total_count
                     FROM discipline_incidents
                     WHERE student_id = $1
                       AND deleted_at IS NULL
                       AND cancelled_at IS NULL`,
                    [studentId],
                ).catch((err: any) => (err?.code === '42P01'
                    ? { rows: [{ active_count: 0, total_count: 0 }] }
                    : Promise.reject(err)));

                const [
                    studentRes,
                    lifetimeNewRes,
                    monthLogsRes,
                    recentLogsRes,
                    leaveTotalsRes,
                    monthlyLeavesRes,
                    activeOutsideRes,
                    attendanceRes,
                    financeRes,
                    disciplineRes,
                ] = await Promise.all([
                    studentPromise,
                    lifetimeNewLogsPromise,
                    monthLogsPromise,
                    recentLogsPromise,
                    leaveTotalsPromise,
                    monthlyLeavesPromise,
                    activeOutsidePromise,
                    attendancePromise,
                    financePromise,
                    disciplinePromise,
                ]);

                const student = studentRes.rows[0];
                if (!student) return null;

                const isHafiz = student.hifz_stage === 'HAFIZ_REVISION';
                const completedJuz = isHafiz ? 30 : countCompletedJuz(lifetimeNewRes.rows);
                const monthHifz = summarizeLeadershipMonthlyHifz(monthLogsRes.rows);
                const leaveTotals = leaveTotalsRes.rows[0] ?? {};
                const outsideDays = Number(leaveTotals.outside_days || 0);
                const onCampusDays = Number(leaveTotals.on_campus_days || 0);
                const institutionalDays = Number(leaveTotals.institutional_days || 0);
                const att = attendanceRes.rows[0] ?? {};
                const present = Number(att.present || 0);
                const late = Number(att.late || 0);
                const totalAtt = Number(att.total || 0);
                const attendancePct = totalAtt > 0 ? Math.round(((present + late) / totalAtt) * 100) : null;
                const fin = financeRes.rows[0] ?? {};
                const disc = disciplineRes.rows[0] ?? {};

                return {
                    period: { month, start_date: startDate, end_date: endDate, today },
                    student: {
                        ...student,
                        is_outside: activeOutsideRes.rows.length > 0,
                        active_leave: activeOutsideRes.rows[0] || null,
                    },
                    hifz: {
                        completed_juz: completedJuz,
                        total_juz: 30,
                        is_hafiz: isHafiz,
                        monthly: monthHifz,
                        recent_logs: recentLogsRes.rows,
                    },
                    leaves: {
                        personal_days: outsideDays + onCampusDays,
                        outside_days: outsideDays,
                        on_campus_days: onCampusDays,
                        institutional_days: institutionalDays,
                        requests_count: monthlyLeavesRes.rows.length,
                        records: monthlyLeavesRes.rows,
                    },
                    attendance: {
                        present,
                        absent: Number(att.absent || 0),
                        on_leave: Number(att.on_leave || 0),
                        late,
                        total: totalAtt,
                        percentage: attendancePct,
                    },
                    finance: {
                        pending_balance: Number(fin.pending_balance || 0),
                        overdue_balance: Number(fin.overdue_balance || 0),
                    },
                    discipline: {
                        active_count: Number(disc.active_count || 0),
                        total_count: Number(disc.total_count || 0),
                    },
                };
            },
        );

        if (!payload) {
            return res.status(404).json({ success: false, error: 'Student not found' });
        }
        res.json({ success: true, ...payload });
    } catch (err: any) {
        console.error('Error loading leadership student overview:', err);
        res.status(500).json({ success: false, error: 'Failed to load student overview' });
    }
};
