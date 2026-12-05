/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../config/db';
import {
    AttendanceSessionSummary,
    StudentAttendanceSummary,
    getParentAttendanceSummaries,
} from '../utils/attendance-report';
import { calculatePages, getSurahId, calculateCoveredPagesFromLogs } from '../utils/quran-data';
import { countCompletedJuz } from '../utils/quran-juz';
import { parentPortrait, parentPortraitVerses } from '../utils/parent-portrait';
import { getAcademicYearContext } from '../utils/academic-year';
import { getCalculatedMonthlyReports } from './hifz.controller';
import { getGuardianChildren, getGuardianSession } from './guardian.controller';
import { evaluateStudentResult, hifzGrade } from '../services/exam-result.service';
import { getStudentBadges } from '../services/parent-badges.service';
import { emitParentStudentUpdate } from '../services/parent-realtime.service';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    throw new Error('FATAL: JWT_SECRET environment variable is required. Server cannot start without it.');
}

const INDIA_TIMEZONE = 'Asia/Kolkata';
const FIRST_REPORT_MONTH = '2026-06';
const indiaDateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: INDIA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});
const weekdayFormatter = new Intl.DateTimeFormat('en-US', { weekday: 'short' });

type ParentJwtPayload = {
    studentId?: string;
    student_id?: string;
};

function formatIndiaDate(date: Date): string {
    return indiaDateFormatter.format(date);
}

function getMonthRange(monthKey: string) {
    const [yearText, monthText] = monthKey.split('-');
    const year = Number(yearText);
    const monthNumber = Number(monthText);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

    return {
        startDate: `${monthKey}-01`,
        endDate: `${monthKey}-${String(lastDay).padStart(2, '0')}`,
    };
}

function toDateKey(value: any): string {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);

    return formatIndiaDate(date);
}

function dateRange(startDate: string, endDate: string) {
    const days: string[] = [];
    const current = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);

    while (current <= end) {
        days.push(toDateKey(current));
        current.setDate(current.getDate() + 1);
    }

    return days;
}

function shiftDateKey(dateStr: string, deltaDays: number): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function getParentStudentId(req: Request): string | null {
    const user = (req as Request & { user?: ParentJwtPayload }).user;
    return user?.studentId || user?.student_id || null;
}

function normalizeSessionName(value: string) {
    return String(value || 'Session').trim().replace(/\s+/g, ' ');
}

function formatSessionName(value: string) {
    return normalizeSessionName(value).replace(/^hifz\b/i, 'Hifz');
}

function groupAttendanceSessions(sessions: AttendanceSessionSummary[] = []) {
    const grouped = new Map<string, AttendanceSessionSummary>();

    sessions.forEach((session) => {
        const label = formatSessionName(session.session);
        const classType = String(session.class_type || 'hifz').toLowerCase();
        const key = `${classType}::${label.toLowerCase()}`;
        const existing = grouped.get(key);

        if (!existing) {
            grouped.set(key, {
                ...session,
                schedule_id: key,
                session: label,
                class_type: classType,
            });
            return;
        }

        existing.planned += session.planned || 0;
        existing.cancelled += session.cancelled || 0;
        existing.effective_total += session.effective_total || 0;
        existing.attended += session.attended || 0;
        existing.not_attended += session.not_attended || 0;
        existing.pending += session.pending || 0;
        existing.present += session.present || 0;
        existing.late += session.late || 0;
        existing.absent += session.absent || 0;
        existing.leave += session.leave || 0;
        existing.total += session.total || 0;
    });

    return Array.from(grouped.values());
}

function withGroupedAttendanceSessions(summary: StudentAttendanceSummary | null | undefined) {
    if (!summary) return null;

    const effectiveClasses = Number(summary.effectiveClasses || 0);
    const attendedClasses = Number(summary.attendedClasses || 0);
    const notAttendedClasses = Number(summary.notAttendedClasses || 0);

    return {
        ...summary,
        totalClasses: effectiveClasses,
        attendanceLabel: effectiveClasses
            ? `${attendedClasses} attended, ${notAttendedClasses} not attended, ${summary.lateClasses || 0} late (included in attended), ${summary.pendingClasses || 0} unconfirmed`
            : '-',
        sessions: groupAttendanceSessions(summary.sessions),
        daily: (summary.daily || []).map((day) => ({
            ...day,
            sessions: (day.sessions || []).map((item) => ({
                ...item,
                session: formatSessionName(item.session),
            })),
        })),
    };
}

function getLogPages(log: any) {
    const surahId = getSurahId(log.surah_name || '');
    if (surahId && log.start_v && log.end_v) {
        return calculatePages(surahId, Number(log.start_v), surahId, Number(log.end_v));
    }

    if (log.start_page && log.end_page) {
        return Number(log.start_page) === Number(log.end_page)
            ? 0.5
            : Math.max(Number(log.end_page) - Number(log.start_page) + 1, 0);
    }

    return 0;
}

function getJuzPortionValue(portion?: string | null) {
    if (portion === 'Full') return 1;
    if (portion?.includes('Half')) return 0.5;
    if (portion?.startsWith('Q')) return 0.25;
    return portion ? 1 : 0;
}

function formatHifzEntry(log: any) {
    if (log.mode?.startsWith('Juz Revision') || (log.mode === 'Recent Revision' && log.juz_number)) {
        return `Juz ${log.juz_number || '-'} ${log.juz_portion || log.juz_part || ''}`.trim();
    }

    if (log.surah_name && log.start_v && log.end_v) {
        return `${log.surah_name} ${log.start_v}-${log.end_v}`;
    }

    if (log.start_page && log.end_page) {
        return `Pages ${log.start_page}-${log.end_page}`;
    }

    return 'Recorded';
}

function buildWeeklyHifzReport(logs: any[], startDate: string, endDate: string) {
    const logsByDate = new Map<string, any[]>();
    logs.forEach((log) => {
        const key = toDateKey(log.entry_date);
        logsByDate.set(key, [...(logsByDate.get(key) || []), log]);
    });

    const weeks: any[] = [];
    let weekDays: string[] = [];
    let weekNum = 1;
    const days = dateRange(startDate, endDate);

    days.forEach((dateKey, index) => {
        weekDays.push(dateKey);
        const day = new Date(`${dateKey}T00:00:00`).getDay();
        if (day === 4 || index === days.length - 1) {
            const dayRows = weekDays.map((dayKey) => {
                const dayLogs = logsByDate.get(dayKey) || [];
                const newVerseLogs = dayLogs.filter((log) => log.mode === 'New Verses');
                const recentLogs = dayLogs.filter((log) => log.mode === 'Recent Revision');
                const juzLogs = dayLogs.filter((log) => log.mode === 'Juz Revision');
                const newRevisionLogs = dayLogs.filter((log) => log.mode === 'Juz Revision (New)');
                const oldRevisionLogs = dayLogs.filter((log) => log.mode === 'Juz Revision (Old)');

            return {
                    date: dayKey,
                    day: weekdayFormatter.format(new Date(`${dayKey}T00:00:00`)),
                    new_verses: newVerseLogs.map(formatHifzEntry),
                    recent_revision: recentLogs.map(formatHifzEntry),
                    juz_revision: juzLogs.map(formatHifzEntry),
                    new_revision: newRevisionLogs.map(formatHifzEntry),
                    old_revision: oldRevisionLogs.map(formatHifzEntry),
                    recorded_by: [...new Set(dayLogs.map((l: any) => l.usthad_name).filter(Boolean))],
                };
            });

            const weekLogs = weekDays.flatMap(dayKey => logsByDate.get(dayKey) || []);
            weeks.push({
                week: weekNum,
                days: dayRows,
                summary: summarizeHifzLogs(weekLogs),
            });
            weekNum++;
            weekDays = [];
        }
    });

    return weeks;
}

function summarizeHifzLogs(logs: any[]) {
    const recentDates = new Set<string>();
    let recentPages = 0;
    let juzRevision = 0;
    let newRevision = 0;
    let oldRevision = 0;

    const newVerseLogs = logs.filter((log) => log.mode === 'New Verses');
    const newPages = calculateCoveredPagesFromLogs(newVerseLogs);

    logs.forEach((log) => {
        if (log.mode === 'Recent Revision') {
            recentPages += getLogPages(log);
            recentDates.add(toDateKey(log.entry_date));
        }
        if (log.mode === 'Juz Revision') juzRevision += getJuzPortionValue(log.juz_portion || log.juz_part);
        if (log.mode === 'Juz Revision (New)') newRevision += getJuzPortionValue(log.juz_portion || log.juz_part);
        if (log.mode === 'Juz Revision (Old)') oldRevision += getJuzPortionValue(log.juz_portion || log.juz_part);
    });

    return {
        new_pages: Number(newPages.toFixed(2)),
        recent_pages: Number(recentPages.toFixed(2)),
        recent_days: recentDates.size,
        juz_revision: Number(juzRevision.toFixed(2)),
        new_revision: Number(newRevision.toFixed(2)),
        old_revision: Number(oldRevision.toFixed(2)),
    };
}

function groupExamRows(rows: any[]) {
    const exams = new Map<string, any>();
    const rowsByExamId = new Map<string, any[]>();

    rows.forEach((row) => {
        const groupedRows = rowsByExamId.get(row.exam_id);
        if (groupedRows) groupedRows.push(row);
        else rowsByExamId.set(row.exam_id, [row]);

        const exam = exams.get(row.exam_id) || {
            id: row.exam_id,
            title: row.exam_title,
            department: row.department,
            type: row.type,
            start_date: row.start_date,
            end_date: row.end_date,
            subjects: [],
            total_obtained: 0,
            total_max: 0,
            percentage: 0,
            grade: '-',
        };

        const marks = Number(row.marks_obtained || 0);
        const maxMarks = Number(row.max_marks || 0);
        exam.subjects.push({
            subject_id: row.subject_id,
            subject: row.subject,
            marks_obtained: marks,
            max_marks: maxMarks,
            min_marks: Number(row.min_marks || 0),
            remarks: row.remarks || '',
            percentage: maxMarks > 0 ? Math.round((marks / maxMarks) * 100) : 0,
        });
        exam.total_obtained += marks;
        exam.total_max += maxMarks;
        exams.set(row.exam_id, exam);
    });

    return Array.from(exams.values()).map((exam) => {
        const rawPercentage = exam.total_max > 0 ? (exam.total_obtained / exam.total_max) * 100 : 0;
        const percentage = exam.total_max > 0 ? Math.round(rawPercentage * 10) / 10 : 0;
        const saved = rowsByExamId.get(exam.id) ?? [];
        const first = saved[0];
        const configuredMap = new Map<string, any>();
        for (const row of saved) {
            for (const subject of row.configured_subjects || []) {
                if (subject?.id && !configuredMap.has(subject.id)) configuredMap.set(subject.id, subject);
            }
        }
        const configured = [...configuredMap.values()];
        let grade: string;
        let finalTotalObtained = exam.total_obtained;
        let finalPercentage = percentage;
        if (configured.some((subject: any) => subject.result_group || subject.question_count)) {
            const evaluated = evaluateStudentResult(
                { student_id: first.student_id, standard: first.subject_standard },
                configured,
                saved.map(row => ({ student_id: row.student_id, subject_id: row.subject_id, total: row.marks_obtained, status: 'submitted' })),
                { finalizeRounding: Boolean(first?.results_finalized) },
            );
            grade = evaluated.complete
                ? (evaluated.passed ? (evaluated.grade || hifzGrade(evaluated.percentage) || 'F') : 'F')
                : 'Pending';
            if (evaluated.rounded) {
                finalTotalObtained = evaluated.total;
                finalPercentage = evaluated.percentage != null ? Math.round(evaluated.percentage * 10) / 10 : percentage;
            }
        } else if (exam.total_max > 0) {
            const failedSubject = saved.some(row => Number(row.marks_obtained || 0) < Number(row.min_marks || 0));
            grade = failedSubject ? 'F' : (hifzGrade(rawPercentage) || '-');
        } else {
            grade = '-';
        }
        return {
            ...exam,
            total_obtained: finalTotalObtained,
            percentage: finalPercentage,
            grade,
        };
    });
}

export const parentLogin = async (req: Request, res: Response) => {
    try {
        const admissionNo = String(req.body?.admission_no || req.body?.admissionNo || '').trim();
        const rawDob = String(req.body?.dob || '').trim();

        if (!admissionNo || !rawDob) {
            return res.status(400).json({ success: false, error: 'Admission number and date of birth are required' });
        }

        const slashDobMatch = rawDob.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        const dob = slashDobMatch
            ? `${slashDobMatch[3]}-${slashDobMatch[2]}-${slashDobMatch[1]}`
            : rawDob;

        if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
            return res.status(400).json({ success: false, error: 'Date of birth must be in DD/MM/YYYY format' });
        }

        const [yearText, monthText, dayText] = dob.split('-');
        const parsedDob = new Date(Number(yearText), Number(monthText) - 1, Number(dayText));
        if (
            parsedDob.getFullYear() !== Number(yearText) ||
            parsedDob.getMonth() !== Number(monthText) - 1 ||
            parsedDob.getDate() !== Number(dayText)
        ) {
            return res.status(400).json({ success: false, error: 'Date of birth must be a valid date in DD/MM/YYYY format' });
        }

        const result = await db.query(
            `SELECT adm_no, name, photo_url, batch_year, standard, dob, status
             FROM students
             WHERE LOWER(TRIM(adm_no)) = LOWER(TRIM($1))
               AND dob::date = $2::date
             LIMIT 1`,
            [admissionNo, dob]
        );

        const student = result.rows[0];
        if (!student) {
            return res.status(401).json({ success: false, error: 'Invalid admission number or date of birth' });
        }

        if (String(student.status || '').toLowerCase() !== 'active') {
            return res.status(403).json({ success: false, error: 'This student account is not active. Please contact the administration.' });
        }

        const token = jwt.sign(
            {
                id: `parent:${student.adm_no}`,
                role: 'parent',
                studentId: student.adm_no,
                name: student.name,
            },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.cookie('auth_token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'strict',
            maxAge: 7 * 24 * 60 * 60 * 1000,
            path: '/',
        });

        res.json({
            success: true,
            user: {
                role: 'parent',
                student_id: student.adm_no,
                name: student.name,
            },
        });
    } catch (err) {
        console.error('Parent login error:', err);
        res.status(500).json({ success: false, error: 'Failed to login' });
    }
};

function mapParentLeaveRow(row: any) {
    const leaveType = String(row.leave_type || 'out-campus');
    const status = String(row.status || 'pending');
    const isOnCampusLeave = leaveType === 'on-campus' || leaveType === 'internal';
    const isInstitutional = leaveType === 'institutional';
    const isOutsideActive = status === 'outside';
    const isOnCampusActive = status === 'approved' && isOnCampusLeave;

    return {
        id: String(row.id),
        leave_type: leaveType,
        category_kind: isOnCampusLeave
            ? 'on_campus'
            : isInstitutional
                ? 'institutional'
                : 'outside',
        status,
        is_active: isOutsideActive || isOnCampusActive,
        reason: row.reason || row.reason_category || row.institutional_leave_name || null,
        reason_category: row.reason_category || row.reason || null,
        remarks: row.remarks || null,
        companion_name: row.companion_name || null,
        companion_relationship: row.companion_relationship || null,
        start_datetime: row.start_datetime || null,
        end_datetime: row.end_datetime || null,
        actual_exit_datetime: row.actual_exit_datetime || row.exit_timestamp || row.start_datetime || null,
        actual_return_datetime: row.actual_return_datetime || null,
        return_status: row.return_status || null,
        institutional_leave_name: row.institutional_leave_name || null,
        campus_location: row.campus_location || null,
        created_at: row.created_at || null,
    };
}

async function getParentLeaveData(studentId: string, startDate: string, endDate: string, includeHistory: boolean) {
    const [totalsRes, activeRes, historyRes] = await Promise.all([
        db.query(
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
                    SELECT 1 FROM leave_exceptions ex WHERE ex.institutional_leave_id = il.id AND ex.student_id = s.adm_no
                ) AND CASE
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
                WHERE sl.student_id = $1 AND sl.status IN ('approved', 'outside', 'returned', 'completed')
                  AND sl.institutional_leave_id IS NULL
            )
            SELECT count(DISTINCT days.start_at) FILTER (WHERE kind = 'institutional')::int AS institutional,
                   count(DISTINCT days.start_at) FILTER (WHERE kind = 'outside')::int AS outside,
                   count(DISTINCT days.start_at) FILTER (WHERE kind = 'on_campus')::int AS on_campus
            FROM days
            JOIN applicable_leaves l ON l.start_at < LEAST(days.end_at, now()) AND l.end_at > days.start_at`,
            [studentId, startDate, endDate]
        ),
        db.query(
            `SELECT sl.*, il.name AS institutional_leave_name, il.campus_location,
                    exit_mv.exit_timestamp
             FROM student_leaves sl
             LEFT JOIN institutional_leaves il ON il.id = sl.institutional_leave_id
             LEFT JOIN LATERAL (
                 SELECT sm.timestamp AS exit_timestamp
                 FROM student_movements sm
                 WHERE sm.leave_id = sl.id AND sm.direction = 'out'
                 ORDER BY sm.timestamp DESC
                 LIMIT 1
             ) exit_mv ON true
             WHERE sl.student_id = $1
               AND COALESCE(sl.leave_type, '') <> 'outdoor'
               AND (
                   sl.status = 'outside'
                   OR (sl.status = 'approved' AND sl.leave_type IN ('on-campus', 'internal'))
               )
             ORDER BY CASE WHEN sl.status = 'outside' THEN 0 ELSE 1 END,
                      COALESCE(sl.start_datetime, sl.created_at) DESC
             LIMIT 10`,
            [studentId]
        ),
        includeHistory ? db.query(
            `SELECT sl.*, il.name AS institutional_leave_name, il.campus_location,
                    exit_mv.exit_timestamp
             FROM student_leaves sl
             LEFT JOIN institutional_leaves il ON il.id = sl.institutional_leave_id
             LEFT JOIN LATERAL (
                 SELECT sm.timestamp AS exit_timestamp
                 FROM student_movements sm
                 WHERE sm.leave_id = sl.id AND sm.direction = 'out'
                 ORDER BY sm.timestamp DESC
                 LIMIT 1
             ) exit_mv ON true
             WHERE sl.student_id = $1
               AND COALESCE(sl.leave_type, '') <> 'outdoor'
             ORDER BY COALESCE(sl.start_datetime, sl.created_at) DESC
             LIMIT 100`,
            [studentId]
        ) : Promise.resolve({ rows: [] as any[] }),
    ]);

    const leaveDays = totalsRes.rows[0] ?? { institutional: 0, outside: 0, on_campus: 0 };
    const activeLeaves = activeRes.rows.map(mapParentLeaveRow);
    const isOutside = activeLeaves.some(l => l.status === 'outside');
    const isOnCampusLeave = activeLeaves.some(l => l.status === 'approved' && l.category_kind === 'on_campus');
    const campusStatus = isOutside
        ? 'outside'
        : isOnCampusLeave
            ? 'on_campus_leave'
            : 'on_campus';

    return {
        leave_days: leaveDays,
        leave_status: {
            campus_status: campusStatus,
            is_outside: isOutside,
            is_on_campus_leave: isOnCampusLeave,
            active_leave: activeLeaves[0] || null,
            active_leaves: activeLeaves,
        },
        leaves: historyRes.rows.map(mapParentLeaveRow),
    };
}

export const getParentDashboard = async (req: Request, res: Response) => {
    try {
        const guardian = getGuardianSession(req);
        const children = guardian ? await getGuardianChildren(guardian) : undefined;
        if (children === null) {
            return res.status(401).json({ success: false, error: 'Please sign in again.' });
        }
        if (children?.length === 0) {
            return res.status(403).json({ success: false, error: 'There are no active students linked to this guardian account. Contact the school office.' });
        }
        const requestedStudent = req.query.student_id;
        const studentId = children ? requestedStudent ?? children[0].adm_no : getParentStudentId(req);
        if (!studentId) {
            return res.status(401).json({ success: false, error: 'Unauthorized parent session' });
        }
        if ((requestedStudent !== undefined && requestedStudent !== studentId)
            || (children && !children.some(child => child.adm_no === studentId))) {
            return res.status(403).json({ success: false, error: 'This student is not linked to your account.' });
        }

        const today = formatIndiaDate(new Date());
        const currentMonth = today.slice(0, 7);
        const monthKey = req.query.month ?? currentMonth;
        if (typeof monthKey !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey) || monthKey < FIRST_REPORT_MONTH || monthKey > currentMonth) {
            return res.status(400).json({ success: false, error: 'Choose a report month from June 2026 through the current month.' });
        }
        const fullMonth = getMonthRange(monthKey);
        const { startDate } = fullMonth;
        const endDate = monthKey === currentMonth ? today : fullMonth.endDate;
        const gradeAvailableOn = `${monthKey}-16`;
        const gradeVisible = today >= gradeAvailableOn;
        const day = Number(today.slice(-2));
        const lastDay = Number(fullMonth.endDate.slice(-2));
        const rankVisible = monthKey === currentMonth && [10, 20, lastDay - 1, lastDay].includes(day);
        const view = req.query.view;
        const assessmentOnly = view === 'assessment';
        const quickBundle = view === 'quick';
        const badgesOnly = view === 'badges';
        const section = view === 'home' || view === 'attendance' || view === 'hifz' || view === 'exams' || view === 'leaves' || view === 'profile' || badgesOnly || quickBundle;
        const wantAttendance = !assessmentOnly && !badgesOnly && (!section || view === 'attendance' || quickBundle);
        const wantHifz = !assessmentOnly && !badgesOnly && (!section || view === 'hifz' || quickBundle);
        const wantExams = !assessmentOnly && (!section || view === 'home' || view === 'exams' || badgesOnly || view === 'profile' || quickBundle);
        const wantLeaves = !assessmentOnly && !badgesOnly && (!section || view === 'home' || view === 'leaves' || quickBundle);
        const wantLeaveHistory = !section || view === 'leaves' || quickBundle;
        const wantLifetimeNewLogs = !assessmentOnly && (!section || badgesOnly || view === 'profile' || quickBundle);
        const wantBadges = !section || badgesOnly || view === 'profile';
        const wantStudentDetails = !section || view === 'profile' || assessmentOnly || badgesOnly || quickBundle;
        const academicYearId = wantStudentDetails || wantAttendance || wantBadges
            ? (await getAcademicYearContext(db)).academicYearId : null;
        const studentResult = wantStudentDetails ? db.query(

                `SELECT
                    s.adm_no,
                    s.name,
                    s.photo_url,
                    s.batch_year,
                    s.standard,
                    s.hifz_standard,
                    s.dob,
                    s.admission_date,
                    s.address,
                    s.place,
                    s.post,
                    s.local_body,
                    s.district,
                    s.state,
                    s.pincode,
                    COALESCE(sys.hifz_mentor_id, s.hifz_mentor_id) AS hifz_mentor_id,
                    hm.name AS hifz_mentor,
                    sm.name AS school_mentor,
                    mm.name AS madrasa_mentor,
                    COALESCE(hp.hifz_stage,
                        CASE WHEN COALESCE(hp.completed_hifz, false) THEN 'HAFIZ_REVISION' ELSE 'MEMORIZING' END
                    ) AS hifz_stage,
                    COALESCE(hp.hifz_completed_at::date::text, hp.completed_date::date::text) AS hifz_completed_date
                 FROM students s
                 LEFT JOIN student_year_snapshots sys
                   ON sys.student_id = s.adm_no AND sys.academic_year_id = $2
                 LEFT JOIN staff hm ON COALESCE(sys.hifz_mentor_id, s.hifz_mentor_id) = hm.id
                 LEFT JOIN staff sm ON s.school_mentor_id = sm.id
                 LEFT JOIN staff mm ON s.madrasa_mentor_id = mm.id
                 LEFT JOIN student_hifz_profiles hp ON hp.student_id = s.adm_no
                 WHERE s.adm_no = $1 AND s.status = 'active'
                 LIMIT 1`,
                [studentId, academicYearId]
        ) : db.query(
            `SELECT s.adm_no, s.standard, s.hifz_standard,
                    COALESCE(hp.hifz_stage, CASE WHEN hp.completed_hifz THEN 'HAFIZ_REVISION' ELSE 'MEMORIZING' END) AS hifz_stage
             FROM students s
             LEFT JOIN student_hifz_profiles hp ON hp.student_id = s.adm_no
             WHERE s.adm_no = $1 AND s.status = 'active'`,
            [studentId]
        );
        const assessment = studentResult.then(async ({ rows: [student] }) => {
            const monthlyPoints = student && (assessmentOnly || (!section && view !== 'overview'))
                ? await getCalculatedMonthlyReports(monthKey, student.hifz_mentor_id || undefined, academicYearId)
                : null;
            const points = monthlyPoints?.reports.find(report => report.adm_no === student.adm_no);
            // Match the mentor's point table, including its tie ordering.
            const ranked = rankVisible && student?.hifz_mentor_id && monthlyPoints
                ? [...monthlyPoints.reports].sort((a, b) => b.totalPoints - a.totalPoints || a.name.localeCompare(b.name))
                : [];
            const position = ranked.findIndex(report => report.adm_no === student.adm_no);
            return {
                points,
                grade: gradeVisible ? points?.grade ?? null : null,
                class_rank: position < 0 ? null : {
                    rank: position + 1, total_students: ranked.length, points: ranked[position].totalPoints,
                },
            };
        });
        if (assessmentOnly) {
            const [{ rows: [student] }, result] = await Promise.all([studentResult, assessment]);
            if (!student) return res.status(404).json({ success: false, error: 'Student not found' });
            const { points, grade, class_rank } = result;
            return res.json({
                success: true, month: monthKey, student_id: studentId, as_of: today, class_rank,
                is_hafiz: (points?.hifz_stage ?? student.hifz_stage) === 'HAFIZ_REVISION',
                grade, percentage: points?.percentage ?? null, grade_visible: gradeVisible, grade_available_on: gradeAvailableOn,
                points: points ? {
                    totalPoints: points.totalPoints, bonusPoints: points.bonusPoints,
                    expectedNewPages: points.expectedNewPages, newRevisionTarget: points.newRevisionTarget,
                    oldRevisionTarget: points.oldRevisionTarget,
                } : null,
            });
        }

        const recentStart = shiftDateKey(endDate, -13);
        const [studentProgress, monthLogsResult, lifetimeNewLogsResult, reportsResult, examRowsResult, leaveResult, marks] = await Promise.all([
            studentResult.then(async ({ rows: [student] }) => {
                if (!student) return null;
                const attendancePromise = wantAttendance ? getParentAttendanceSummaries(
                    db,
                    { adm_no: student.adm_no, standard: student.standard, attendance_standard: student.standard },
                    student.hifz_standard || student.standard,
                    startDate,
                    endDate,
                    academicYearId
                ) : Promise.resolve(null);
                const recentPromise = (wantAttendance && recentStart < startDate) ? getParentAttendanceSummaries(
                    db,
                    { adm_no: student.adm_no, standard: student.standard, attendance_standard: student.standard },
                    student.hifz_standard || student.standard,
                    recentStart,
                    endDate,
                    academicYearId
                ) : attendancePromise;
                const [attendance, recentAttendance] = await Promise.all([attendancePromise, recentPromise]);
                return { student, attendance, recentAttendance };
            }),
            wantHifz ? db.query(
                `SELECT hl.id, hl.student_id, hl.mode, hl.entry_date,
                        hl.surah_name, hl.start_v, hl.end_v, hl.start_page, hl.end_page,
                        hl.juz_number, hl.juz_portion, hl.juz_part,
                        st.name AS usthad_name
                 FROM hifz_logs hl
                 LEFT JOIN staff st ON hl.usthad_id = st.id
                 WHERE hl.student_id = $1
                   AND hl.entry_date >= $2::date
                   AND hl.entry_date <= $3::date
                   AND hl.deleted_at IS NULL
                 ORDER BY hl.entry_date ASC, hl.created_at ASC`,
                [studentId, fullMonth.startDate, fullMonth.endDate]
            ) : null,
            wantLifetimeNewLogs ? db.query(
                `SELECT surah_name, start_v, end_v, start_page, end_page, entry_date
                 FROM hifz_logs
                 WHERE student_id = $1 AND mode = 'New Verses'
                   AND deleted_at IS NULL
                 ORDER BY entry_date ASC, created_at ASC`,
                [studentId]
            ) : null,
            wantHifz ? db.query(
                `SELECT report_month, hifz_pages, recent_pages, juz_revision,
                        total_juz, attendance, NULL::text AS grade, updated_at
                 FROM monthly_reports
                 WHERE student_id = $1 AND report_month >= $2::date AND report_month <= $3::date
                 ORDER BY report_month DESC
                 LIMIT 6`,
                [studentId, `${FIRST_REPORT_MONTH}-01`, today]
            ) : null,
            wantExams ? db.query(
                `SELECT
                    e.id AS exam_id,
                    e.title AS exam_title,
                    e.department::text AS department,
                    e.type,
                    e.start_date,
                    e.end_date,
                    COALESCE(e.results_finalized, false) AS results_finalized,
                    es.id AS subject_id,
                    es.name AS subject,
                    es.max_marks,
                    es.min_marks,
                    es.standard AS subject_standard,
                    (SELECT jsonb_agg(to_jsonb(configured)) FROM exam_subjects configured
                     WHERE configured.exam_id=e.id AND configured.standard=es.standard) AS configured_subjects,
                    er.student_id,
                    er.marks_obtained,
                    er.remarks
                 FROM exam_results er
                 JOIN exam_subjects es ON es.id = er.subject_id
                 JOIN exams e ON e.id = er.exam_id
                 WHERE er.student_id = $1
                 ${view === 'home' ? `AND e.id = (
                     SELECT recent.id FROM exams recent
                     JOIN exam_subjects subject ON subject.exam_id = recent.id
                     JOIN exam_results result ON result.subject_id = subject.id AND result.student_id = $1
                     ORDER BY recent.start_date DESC NULLS LAST, recent.created_at DESC, recent.id
                     LIMIT 1
                 )` : ''}
                 ORDER BY e.start_date DESC NULLS LAST, e.created_at DESC, e.id, es.order_index NULLS LAST, es.created_at`,
                [studentId]
            ) : null,
            wantLeaves ? getParentLeaveData(studentId, startDate, endDate, wantLeaveHistory) : null,
            assessment,
        ]);

        if (!studentProgress) {
            return res.status(404).json({ success: false, error: 'Student not found' });
        }
        const { student, attendance, recentAttendance } = studentProgress;

        const period = { month: monthKey, start_date: startDate, end_date: endDate };
        const envelope = { success: true, period, student_id: studentId };
        const hasCompletedHifz = student.hifz_stage === 'HAFIZ_REVISION';
        const groupedExams = groupExamRows(examRowsResult?.rows ?? []);
        const badges = wantBadges
            ? await getStudentBadges({
                studentId,
                todayYmd: today,
                academicYearId,
                hasCompletedHifz,
                completedDate: student.hifz_completed_date || null,
                lifetimeNewLogs: lifetimeNewLogsResult?.rows ?? [],
                exams: groupedExams,
                loadMonthlyReports: getCalculatedMonthlyReports,
                toDateKeyFn: toDateKey,
            })
            : undefined;
        if (badgesOnly) return res.json({ ...envelope, badges });
        if (view === 'profile') return res.json({ ...envelope, student: { ...student, is_hafiz: hasCompletedHifz }, badges });
        if (view === 'leaves') {
            return res.json({
                ...envelope,
                leave_days: leaveResult?.leave_days ?? null,
                leave_status: leaveResult?.leave_status ?? null,
                leaves: leaveResult?.leaves ?? [],
            });
        }
        if (view === 'home') {
            return res.json({
                ...envelope,
                leave_days: leaveResult?.leave_days ?? null,
                leave_status: leaveResult?.leave_status ?? null,
                exams: groupedExams,
            });
        }
        if (view === 'attendance') {
            return res.json({
                ...envelope,
                today,
                month_start_date: startDate,
                month_end_date: endDate,
                overview_start_date: recentStart,
                overview_end_date: endDate,
                attendance: withGroupedAttendanceSessions(attendance?.all),
                hifz_attendance: withGroupedAttendanceSessions(attendance?.hifz),
                school_attendance: withGroupedAttendanceSessions(attendance?.school),
                recent_attendance: withGroupedAttendanceSessions(recentAttendance?.all),
                recent_hifz_attendance: withGroupedAttendanceSessions(recentAttendance?.hifz),
                recent_school_attendance: withGroupedAttendanceSessions(recentAttendance?.school),
            });
        }
        if (view === 'exams') return res.json({ ...envelope, exams: groupedExams });

        const monthLogs = monthLogsResult?.rows ?? [];
        const monthSummary = summarizeHifzLogs(monthLogs);
        const isHafiz = (marks.points?.hifz_stage ?? student.hifz_stage) === 'HAFIZ_REVISION';
        const completedJuz = hasCompletedHifz ? 30 : lifetimeNewLogsResult ? countCompletedJuz(lifetimeNewLogsResult.rows) : undefined;
        const hifzPoints = marks.points;
        const visibleGrade = marks.grade;

        const hifzReport = {
            month: monthKey,
            is_hafiz: isHafiz,
            grade_visible: gradeVisible,
            grade_available_on: gradeAvailableOn,
            summary: {
                ...monthSummary,
                total_recited: Number((monthSummary.new_pages + monthSummary.recent_pages + monthSummary.juz_revision + monthSummary.new_revision + monthSummary.old_revision).toFixed(2)),
                completed_juz: completedJuz,
                grade: visibleGrade,
                percentage: hifzPoints?.percentage ?? null,
                points: hifzPoints ? {
                    detectedClassDays: hifzPoints.detectedClassDays,
                    totalClassDays: hifzPoints.totalClassDays,
                    newVersePoints: hifzPoints.newVersePoints,
                    recentRevisionPoints: hifzPoints.recentRevisionPoints,
                    juzPoints: hifzPoints.juzPoints,
                    juzMax: hifzPoints.juzMax,
                    totalMax: hifzPoints.totalMax,
                    juzEligibleRatio: hifzPoints.juzEligibleRatio,
                    juzEligiblePointDays: hifzPoints.juzEligiblePointDays,
                    firstJuzCompletionDate: hifzPoints.firstJuzCompletionDate,
                    attendancePoints: hifzPoints.attendancePoints,
                    attendanceMax: hifzPoints.attendanceMax,
                    basePoints: hifzPoints.basePoints,
                    bonusPoints: hifzPoints.bonusPoints,
                    bonusMax: hifzPoints.bonusMax,
                    bonusEligible: hifzPoints.bonusEligible,
                    expectedNewPages: hifzPoints.expectedNewPages,
                    newHifzPages: hifzPoints.newHifzPages,
                    extraNewHifzPages: hifzPoints.extraNewHifzPages,
                    newHifzPointRate: hifzPoints.newHifzPointRate,
                    newRevisionPoints: hifzPoints.newRevisionPoints,
                    oldRevisionPoints: hifzPoints.oldRevisionPoints,
                    newRevisionJuz: hifzPoints.newRevisionJuz,
                    oldRevisionJuz: hifzPoints.oldRevisionJuz,
                    newRevisionTarget: hifzPoints.newRevisionTarget,
                    oldRevisionTarget: hifzPoints.oldRevisionTarget,
                    newRevisionPointRate: hifzPoints.newRevisionPointRate,
                    oldRevisionPointRate: hifzPoints.oldRevisionPointRate,
                    attendancePercentage: hifzPoints.attendancePercentage,
                    totalPoints: hifzPoints.totalPoints,
                    percentage: hifzPoints.percentage,
                    grade: visibleGrade,
                } : null,
            },
            weekly: buildWeeklyHifzReport(monthLogs, fullMonth.startDate, fullMonth.endDate),
        };

        const reports = reportsResult?.rows.map((report) => ({
            ...report,
            grade: toDateKey(report.report_month).slice(0, 7) === monthKey ? visibleGrade : null,
        })) ?? [];
        if (view === 'hifz') return res.json({ ...envelope, hifz_report: hifzReport, reports });

        res.json({
            ...envelope,
            today,
            month_start_date: startDate,
            month_end_date: endDate,
            overview_start_date: recentStart,
            overview_end_date: endDate,
            student: { ...student, is_hafiz: hasCompletedHifz },
            children,
            attendance: withGroupedAttendanceSessions(attendance?.all),
            hifz_attendance: withGroupedAttendanceSessions(attendance?.hifz),
            school_attendance: withGroupedAttendanceSessions(attendance?.school),
            recent_attendance: withGroupedAttendanceSessions(recentAttendance?.all),
            recent_hifz_attendance: withGroupedAttendanceSessions(recentAttendance?.hifz),
            recent_school_attendance: withGroupedAttendanceSessions(recentAttendance?.school),
            hifz_report: hifzReport,
            class_rank: marks.class_rank,
            leave_days: leaveResult?.leave_days ?? null,
            leave_status: leaveResult?.leave_status ?? null,
            leaves: leaveResult?.leaves ?? [],
            badges,
            reports,
            exams: groupedExams,
        });
    } catch (err) {
        console.error('Error fetching parent dashboard:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch parent dashboard' });
    }
};

export const getMyChildren = async (req: Request, res: Response) => {
    try {
        const guardian = getGuardianSession(req);
        if (guardian) {
            const students = await getGuardianChildren(guardian, true);
            if (!students) return res.status(401).json({ success: false, error: 'Please sign in again.' });
            return res.json({ success: true, students });
        }
        const studentId = getParentStudentId(req);
        if (!studentId) {
            return res.status(401).json({ success: false, error: 'Unauthorized parent session' });
        }

        const result = await db.query(
            `SELECT s.adm_no, s.name, s.photo_url, s.standard, s.hifz_standard,
                    COALESCE(hp.hifz_stage = 'HAFIZ_REVISION', hp.completed_hifz, false) AS is_hafiz,
                    ${parentPortraitVerses}
             FROM students s
             LEFT JOIN student_hifz_profiles hp ON hp.student_id = s.adm_no
             WHERE s.adm_no = $1 AND s.status = 'active'
             LIMIT 1`,
            [studentId]
        );

        res.json({ success: true, students: result.rows.map(parentPortrait) });
    } catch (err) {
        console.error('Error fetching parent children:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch children' });
    }
};

export const submitLeaveRequest = async (req: Request, res: Response) => {
    try {
        const guardian = getGuardianSession(req);
        const sessionStudentId = getParentStudentId(req);
        const { student_id, leave_type, start_datetime, end_datetime, reason } = req.body ?? {};

        if (!guardian && (!sessionStudentId || student_id !== sessionStudentId)) {
            return res.status(403).json({ success: false, error: 'Not authorized to submit leave for this student' });
        }

        if (typeof student_id !== 'string' || !student_id || leave_type !== 'out-campus') {
            return res.status(400).json({ success: false, error: 'Choose a student and an out-campus leave request.' });
        }

        const start = typeof start_datetime === 'string' ? Date.parse(start_datetime) : NaN;
        const end = typeof end_datetime === 'string' ? Date.parse(end_datetime) : NaN;
        if (!(end > start)) {
            return res.status(400).json({ success: false, error: 'Enter a start time and an expected return after it.' });
        }

        const params = [student_id, leave_type, new Date(start).toISOString(), new Date(end).toISOString(), typeof reason === 'string' ? reason.trim() || null : null, 'pending'];
        const result = guardian ? await db.query(
            `INSERT INTO student_leaves (student_id, leave_type, start_datetime, end_datetime, reason, status)
             SELECT $1, $2, $3, $4, $5, $6
             FROM parent_guardians g
             JOIN parent_guardian_students gs ON gs.guardian_id = g.id
             JOIN students s ON s.adm_no = gs.student_id AND s.status = 'active'
             WHERE g.id = $7 AND g.session_version = $8 AND g.password_hash IS NOT NULL AND gs.student_id = $1
             RETURNING student_leaves.*`,
            [...params, guardian.guardianId, guardian.guardianVersion]
        ) : await db.query(
            `INSERT INTO student_leaves (student_id, leave_type, start_datetime, end_datetime, reason, status)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            params
        );

        if (!result.rows.length) {
            return res.status(403).json({ success: false, error: 'Not authorized to submit leave for this student' });
        }
        emitParentStudentUpdate({
            studentId: student_id,
            type: 'leave',
            screen: 'leaves',
            title: 'Leave Request Submitted',
            body: 'Out-campus leave request submitted.',
        });
        res.json({ success: true, leave: result.rows[0] });
    } catch (err) {
        console.error('Error submitting leave request:', err);
        res.status(500).json({ success: false, error: 'Failed to submit leave request' });
    }
};
