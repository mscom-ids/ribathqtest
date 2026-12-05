/* eslint-disable @typescript-eslint/no-explicit-any */
import { cachedResult, makeCacheKey } from '../utils/server-cache';
import { getAcademicYearContext } from '../utils/academic-year';
import { db } from '../config/db';
import { countCompletedJuz, getJuzMilestoneDates } from '../utils/quran-juz';

export type ParentBadge = {
    id: string;
    category: 'top_10' | 'outstanding' | 'exam' | 'juz_milestone' | 'hafiz';
    style: 'navy_gold' | 'navy_silver' | 'emerald_gold' | 'crimson_gold' | 'bronze_finisher';
    ribbon: string | null;
    short_label: string;
    title: string;
    subtitle: string | null;
    description: string;
    awarded_on: string | null;
    awarded_label: string;
    icon: 'trophy' | 'star' | 'exam' | 'book' | 'crown';
};

export type MonthlyReportLoader = (
    month: string,
    mentorId?: string,
    academicYearId?: unknown,
) => Promise<{ reports: any[] }>;

const FIRST_BADGE_MONTH = '2026-06';
const JUZ_MILESTONES = [5, 10, 15, 20, 25] as const;

const monthFormatter = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
});

const monthLongFormatter = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
});

const dateDisplayFormatter = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
});

/**
 * Computes which past months (from FIRST_BADGE_MONTH onward) have passed the
 * next month's 5th-day verification cutoff (`YYYY-(MM+1)-05`).
 */
export function getEligibleFinalizedMonths(
    todayYmd: string,
    firstReportMonth = FIRST_BADGE_MONTH,
): Array<{ monthKey: string; checkDate: string }> {
    const startMatch = firstReportMonth.match(/^(\d{4})-(\d{2})$/);
    if (!startMatch) return [];

    let year = Number(startMatch[1]);
    let month = Number(startMatch[2]);
    const eligible: Array<{ monthKey: string; checkDate: string }> = [];

    for (let guard = 0; guard < 120; guard++) {
        const nextYear = month === 12 ? year + 1 : year;
        const nextMonth = month === 12 ? 1 : month + 1;
        const monthKey = `${year}-${String(month).padStart(2, '0')}`;
        const checkDate = `${nextYear}-${String(nextMonth).padStart(2, '0')}-05`;
        if (checkDate > todayYmd) break;
        eligible.push({ monthKey, checkDate });
        year = nextYear;
        month = nextMonth;
    }

    return eligible;
}

export function formatBadgeDate(ymd: string | null | undefined, fallback = 'Achieved'): string {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return fallback;
    const parsed = new Date(`${ymd}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return ymd;
    return dateDisplayFormatter.format(parsed);
}

function formatMonthText(monthKey: string, long = false): string {
    const parsed = new Date(`${monthKey}-01T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return monthKey;
    return (long ? monthLongFormatter : monthFormatter).format(parsed);
}

function ordinalRank(rank: number): string {
    const mod100 = rank % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
    const suffixes: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };
    return `${rank}${suffixes[rank % 10] || 'th'}`;
}

export type RankedStudentEntry = {
    adm_no: string;
    name: string;
    totalPoints: number;
    grade: string;
    rank: number;
    tied: boolean;
    totalRanked: number;
};

/**
 * Exact 2-decimal competition ranking matching the Top Performers leaderboard UI (`leaderboard-ranking.ts`).
 */
export function rankMonthlyPerformers(reports: any[]): Map<string, RankedStudentEntry> {
    const eligible = (reports || [])
        .map((r: any) => {
            const raw = r.totalPoints ?? r.total_points ?? r.points;
            if (raw === undefined || raw === null || raw === '') return null;
            const num = Number(raw);
            if (!Number.isFinite(num) || num < 0) return null;
            const totalPoints = Math.round((num + Number.EPSILON) * 100) / 100;
            return {
                adm_no: String(r.adm_no || '').trim().toUpperCase(),
                name: String(r.name || r.adm_no || ''),
                totalPoints,
                grade: String(r.grade || '').trim().toUpperCase(),
            };
        })
        .filter((item): item is { adm_no: string; name: string; totalPoints: number; grade: string } => Boolean(item && item.adm_no));

    const scoreInt = (pts: number) => Math.round((pts + Number.EPSILON) * 100);
    eligible.sort((a, b) => scoreInt(b.totalPoints) - scoreInt(a.totalPoints) || a.name.localeCompare(b.name));

    const scoreCounts = new Map<number, number>();
    for (const item of eligible) {
        const s = scoreInt(item.totalPoints);
        scoreCounts.set(s, (scoreCounts.get(s) || 0) + 1);
    }

    const byStudent = new Map<string, RankedStudentEntry>();
    let rank = 0;
    let previousScore: number | undefined;
    const totalRanked = eligible.length;

    eligible.forEach((item, index) => {
        const val = scoreInt(item.totalPoints);
        if (val !== previousScore) rank = index + 1;
        previousScore = val;
        byStudent.set(item.adm_no, {
            ...item,
            rank,
            tied: (scoreCounts.get(val) || 0) > 1,
            totalRanked,
        });
    });

    return byStudent;
}

export function buildJuzMilestoneBadges(options: {
    hasCompletedHifz: boolean;
    completedJuz: number;
    milestoneDates: Map<number, string>;
    completedDate?: string | null;
}): ParentBadge[] {
    const effectiveJuz = options.hasCompletedHifz ? 30 : options.completedJuz;
    const badges: ParentBadge[] = [];

    for (const milestone of JUZ_MILESTONES) {
        if (effectiveJuz >= milestone) {
            const date = options.milestoneDates.get(milestone) || null;
            badges.push({
                id: `juz-${milestone}`,
                category: 'juz_milestone',
                style: 'navy_gold',
                ribbon: `${milestone} JUZ`,
                short_label: `${milestone} Juz\nCompleted`,
                title: `${milestone} Juz Memorization Milestone`,
                subtitle: `Hifz Progress: ${milestone} / 30 Juz`,
                description: `Completed memorization of ${milestone} Juz of the Holy Quran in the Hifz program.`,
                awarded_on: date,
                awarded_label: formatBadgeDate(date, 'Completed'),
                icon: 'book',
            });
        }
    }

    if (options.hasCompletedHifz || effectiveJuz >= 30) {
        const hafizDate = options.milestoneDates.get(30) || options.completedDate || null;
        badges.push({
            id: 'hafiz-30-juz',
            category: 'hafiz',
            style: 'bronze_finisher',
            ribbon: 'FINISHER',
            short_label: 'Completed\n30 Juz Hifz',
            title: 'Completed Full Hifz (All 30 Juz)',
            subtitle: 'Hafiz Milestone • 30 / 30 Juz',
            description: 'Successfully completed memorization of all 30 Juz of the Holy Quran at Ribathul Quran.',
            awarded_on: hafizDate,
            awarded_label: formatBadgeDate(hafizDate, 'Hifz Completed'),
            icon: 'crown',
        });
    }

    return badges;
}

export function buildExamHonourBadges(
    exams: Array<{
        id: string;
        title: string;
        department?: string | null;
        grade?: string | null;
        total_obtained?: number;
        total_max?: number;
        percentage?: number;
        end_date?: string | Date | null;
        start_date?: string | Date | null;
    }>,
    toDateKeyFn: (value: any) => string,
): ParentBadge[] {
    const badges: ParentBadge[] = [];
    for (const exam of exams || []) {
        const grade = String(exam.grade || '').trim().toUpperCase();
        if (grade !== 'A++' && grade !== 'A+') continue;

        const awardedDate = toDateKeyFn(exam.end_date || exam.start_date) || null;
        const obtained = Number(exam.total_obtained ?? 0);
        const max = Number(exam.total_max ?? 0);
        const pct = Number(exam.percentage ?? 0);

        badges.push({
            id: `exam-${exam.id}`,
            category: 'exam',
            style: grade === 'A++' ? 'emerald_gold' : 'navy_silver',
            ribbon: grade,
            short_label: `Exam ${grade}\nHonour`,
            title: `Exam Excellence — Grade ${grade}`,
            subtitle: `Exam: ${exam.title}`,
            description: `Achieved Grade ${grade} (${pct.toFixed(1)}%, ${obtained.toFixed(1)} / ${max.toFixed(0)} marks) in ${exam.title}.`,
            awarded_on: awardedDate,
            awarded_label: formatBadgeDate(awardedDate, 'Exam Finalized'),
            icon: 'exam',
        });
    }
    return badges;
}

async function loadMonthHonoursMap(
    monthKey: string,
    loadMonthlyReports: MonthlyReportLoader,
    academicYearId: unknown,
): Promise<Record<string, RankedStudentEntry | undefined>> {
    return cachedResult(
        makeCacheKey('hifz:parent-month-honours:v1', { monthKey }),
        1_800_000,
        async () => {
            const monthly = await loadMonthlyReports(monthKey, undefined, academicYearId);
            return Object.fromEntries(rankMonthlyPerformers(monthly?.reports || []));
        },
    ) as Promise<Record<string, RankedStudentEntry | undefined>>;
}

export async function getStudentBadges(options: {
    studentId: string;
    todayYmd: string;
    academicYearId: unknown;
    hasCompletedHifz: boolean;
    completedDate?: string | null;
    lifetimeNewLogs: Array<{
        surah_name: string | null;
        start_v: number | null;
        end_v: number | null;
        entry_date: string | Date;
    }>;
    exams: Array<{
        id: string;
        title: string;
        department?: string | null;
        grade?: string | null;
        total_obtained?: number;
        total_max?: number;
        percentage?: number;
        end_date?: string | Date | null;
        start_date?: string | Date | null;
    }>;
    loadMonthlyReports: MonthlyReportLoader;
    toDateKeyFn: (value: any) => string;
}): Promise<ParentBadge[]> {
    const normalizedStudentId = String(options.studentId || '').trim().toUpperCase();
    if (!normalizedStudentId) return [];

    const finalizedMonths = getEligibleFinalizedMonths(options.todayYmd);

    // Load cached institution-wide monthly honour maps sequentially or with tiny
    // concurrency so we never saturate the PG connection pool when cache is cold.
    const monthHonours: Array<{
        monthKey: string;
        checkDate: string;
        entry?: RankedStudentEntry;
    }> = [];

    for (const { monthKey, checkDate } of finalizedMonths) {
        const rankedMap = await loadMonthHonoursMap(
            monthKey,
            options.loadMonthlyReports,
            options.academicYearId,
        );
        monthHonours.push({
            monthKey,
            checkDate,
            entry: rankedMap[normalizedStudentId],
        });
    }

    const badges: ParentBadge[] = [];

    for (const { monthKey, checkDate, entry } of monthHonours) {
        if (!entry) continue;
        const shortMonth = formatMonthText(monthKey, false);
        const longMonth = formatMonthText(monthKey, true);
        const checkDisplay = formatBadgeDate(checkDate);

        if (entry.rank <= 10) {
            const rankStr = ordinalRank(entry.rank);
            badges.push({
                id: `top10-${monthKey}`,
                category: 'top_10',
                style: entry.rank === 1 ? 'bronze_finisher' : entry.rank <= 3 ? 'navy_gold' : 'navy_silver',
                ribbon: entry.rank === 1 ? 'TOPPER' : 'TOP 10',
                short_label: `Top ${entry.rank <= 3 ? entry.rank : 10}\n${shortMonth}`,
                title: `Top 10 Performer — ${longMonth}`,
                subtitle: `${entry.tied ? 'Joint ' : ''}${rankStr} Place • ${entry.totalPoints.toFixed(2)} pts`,
                description: `Ranked ${entry.tied ? 'joint ' : ''}${rankStr} out of ${entry.totalRanked} students on the Top Performers leaderboard for ${longMonth} with ${entry.totalPoints.toFixed(2)} points (verified on ${checkDisplay}).`,
                awarded_on: checkDate,
                awarded_label: checkDisplay,
                icon: 'trophy',
            });
        }

        if (entry.grade === 'O') {
            badges.push({
                id: `grade-o-${monthKey}`,
                category: 'outstanding',
                style: 'crimson_gold',
                ribbon: 'OUTSTANDING',
                short_label: `Grade O\n${shortMonth}`,
                title: `Outstanding Grade (O) — ${longMonth}`,
                subtitle: `Monthly Grade O • ${entry.totalPoints.toFixed(2)} pts`,
                description: `Earned the highest monthly assessment grade "O" (Outstanding — exceeding 100 points with bonus performance) for ${longMonth} (verified on ${checkDisplay}).`,
                awarded_on: checkDate,
                awarded_label: checkDisplay,
                icon: 'star',
            });
        }
    }

    const examBadges = buildExamHonourBadges(options.exams, options.toDateKeyFn);
    const completedJuz = options.hasCompletedHifz ? 30 : countCompletedJuz(options.lifetimeNewLogs);
    const milestoneDates = getJuzMilestoneDates(options.lifetimeNewLogs, [5, 10, 15, 20, 25, 30]);
    const juzBadges = buildJuzMilestoneBadges({
        hasCompletedHifz: options.hasCompletedHifz,
        completedJuz,
        milestoneDates,
        completedDate: options.completedDate ? options.toDateKeyFn(options.completedDate) : null,
    });

    badges.push(...examBadges, ...juzBadges);

    // Order with newest dated honours first, undated lifetime milestones at the end in ascending milestone order
    const priority: Record<ParentBadge['category'], number> = {
        hafiz: 0,
        top_10: 1,
        outstanding: 2,
        exam: 3,
        juz_milestone: 4,
    };

    badges.sort((a, b) => {
        if (a.category === 'hafiz' && b.category !== 'hafiz') return -1;
        if (b.category === 'hafiz' && a.category !== 'hafiz') return 1;
        if (a.awarded_on && b.awarded_on && a.awarded_on !== b.awarded_on) {
            return b.awarded_on.localeCompare(a.awarded_on);
        }
        if (a.awarded_on && !b.awarded_on) return -1;
        if (!a.awarded_on && b.awarded_on) return 1;
        return priority[a.category] - priority[b.category];
    });

    return badges;
}

/**
 * Warms finalized monthly leaderboard caches in the background after startup so parent badge
 * requests return in <500ms without hitting client HTTP timeouts on a cold server.
 */
export async function warmMonthlyBadgeHonours(loadMonthlyReports: MonthlyReportLoader) {
    try {
        const todayYmd = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
        const finalizedMonths = getEligibleFinalizedMonths(todayYmd);
        const academicYearId = (await getAcademicYearContext(db)).academicYearId;
        for (const { monthKey } of finalizedMonths) {
            await loadMonthHonoursMap(monthKey, loadMonthlyReports, academicYearId);
        }
    } catch (err: any) {
        console.warn('[BADGES] Startup warmup skipped:', err?.message || err);
    }
}
