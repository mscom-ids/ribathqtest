"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { format } from "date-fns"
import {
    AlertTriangle,
    ArrowLeft,
    BookOpen,
    CalendarDays,
    CheckCircle2,
    Clock3,
    DoorOpen,
    GraduationCap,
    Loader2,
    MapPin,
    Phone,
    RefreshCw,
    ShieldAlert,
    User,
    Wallet,
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { HifzMonthlyRegister } from "@/components/staff/HifzMonthlyRegister"
import { cachedGet, invalidateCache } from "@/lib/api-cache"
import { resolveBackendUrl } from "@/lib/utils"

type LeaveRecord = {
    id: string
    leave_type: string | null
    status: string
    return_status?: string | null
    start_datetime: string | null
    end_datetime: string | null
    actual_exit_datetime?: string | null
    actual_return_datetime?: string | null
    reason_category?: string | null
    reason?: string | null
    companion_name?: string | null
    institutional_leave_name?: string | null
}

type RecentHifzLog = {
    id: string
    entry_date: string
    mode: string
    surah_name?: string | null
    start_v?: number | null
    end_v?: number | null
    start_page?: number | null
    end_page?: number | null
    juz_number?: number | null
    juz_portion?: string | null
}

type LeadershipStudentResponse = {
    success: boolean
    period: {
        month: string
        start_date: string
        end_date: string
        today: string
    }
    student: {
        adm_no: string
        name: string
        photo_url?: string | null
        status?: string | null
        gender?: string | null
        batch_year?: string | null
        admission_date?: string | null
        father_name?: string | null
        place?: string | null
        phone?: string | null
        standard?: string | null
        division?: string | null
        hifz_stage?: string | null
        hifz_completed_date?: string | null
        hifz_mentor_name?: string | null
        school_mentor_name?: string | null
        madrasa_mentor_name?: string | null
        is_outside: boolean
        active_leave?: LeaveRecord | null
    }
    hifz: {
        completed_juz: number
        total_juz: number
        is_hafiz: boolean
        monthly: {
            new_pages: number
            recent_days: number
            juz_revision: number
            entries_count: number
        }
        recent_logs: RecentHifzLog[]
    }
    leaves: {
        personal_days: number
        outside_days: number
        on_campus_days: number
        institutional_days: number
        requests_count: number
        records: LeaveRecord[]
    }
    attendance: {
        present: number
        absent: number
        on_leave: number
        late: number
        total: number
        percentage: number | null
    }
    finance: {
        pending_balance: number
        overdue_balance: number
    }
    discipline: {
        active_count: number
        total_count: number
    }
}

const IST_TZ = "Asia/Kolkata"

function currentIstMonth(): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: IST_TZ,
        year: "numeric",
        month: "2-digit",
    }).format(new Date())
}

function buildMonthOptions(latestMonth: string): Array<{ value: string; label: string }> {
    const [latestYear, latestMon] = latestMonth.split("-").map(Number)
    const anchor = new Date(Date.UTC(latestYear || 2026, (latestMon || 1) - 1, 1))
    const earliest = new Date(Date.UTC(2026, 5, 1))
    const options: Array<{ value: string; label: string }> = []
    for (let cursor = new Date(anchor); cursor >= earliest; cursor.setUTCMonth(cursor.getUTCMonth() - 1)) {
        const y = cursor.getUTCFullYear()
        const m = String(cursor.getUTCMonth() + 1).padStart(2, "0")
        const label = new Intl.DateTimeFormat("en-IN", {
            month: "short",
            year: "numeric",
            timeZone: "UTC",
        }).format(cursor)
        options.push({ value: `${y}-${m}`, label })
    }
    return options
}

function formatDate(value?: string | null): string {
    if (!value) return "—"
    const trimmed = String(value).trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const dt = new Date(`${trimmed}T00:00:00+05:30`)
        if (!Number.isNaN(dt.getTime())) {
            return new Intl.DateTimeFormat("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
                timeZone: IST_TZ,
            }).format(dt)
        }
    }
    const dt = new Date(trimmed)
    if (Number.isNaN(dt.getTime())) return trimmed
    return new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: IST_TZ,
    }).format(dt)
}

function formatDateTime(value?: string | null): string {
    if (!value) return "—"
    const dt = new Date(value)
    if (Number.isNaN(dt.getTime())) return String(value)
    return new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        timeZone: IST_TZ,
    }).format(dt)
}

function formatMoney(amount: number): string {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(Number.isFinite(amount) ? amount : 0)
}

function leaveStatusBadge(status: string, returnStatus?: string | null) {
    const s = String(status || "").toLowerCase()
    if (s === "outside") {
        return "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900"
    }
    if (s === "returned" || s === "completed") {
        if (returnStatus === "late") {
            return "bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-900"
        }
        return "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900"
    }
    if (s === "pending") {
        return "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-900"
    }
    return "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
}

function formatHifzLogSummary(log: RecentHifzLog): string {
    if (log.surah_name && log.start_v != null && log.end_v != null) {
        return `${log.surah_name} (${log.start_v}–${log.end_v})`
    }
    if (log.juz_number != null) {
        return `Juz ${log.juz_number}${log.juz_portion ? ` · ${log.juz_portion}` : ""}`
    }
    if (log.start_page != null && log.end_page != null) {
        return `Pages ${log.start_page}–${log.end_page}`
    }
    return log.mode
}

export function LeadershipStudentDetail({ studentId }: { studentId: string }) {
    const [month, setMonth] = useState(currentIstMonth)
    const monthOptions = useMemo(() => buildMonthOptions(currentIstMonth()), [])
    const [data, setData] = useState<LeadershipStudentResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [refreshing, setRefreshing] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [registerOpen, setRegisterOpen] = useState(false)

    const endpoint = `/dashboard/leadership/students/${encodeURIComponent(studentId)}`

    const loadOverview = useCallback(async (targetMonth: string, background = false) => {
        if (!studentId) return
        if (background) setRefreshing(true)
        else setLoading(true)
        setError(null)
        try {
            const res = await cachedGet<LeadershipStudentResponse>(
                endpoint,
                { month: targetMonth },
                30_000,
            )
            if (res.data?.success && res.data.student) {
                setData(res.data)
            } else {
                setError("Could not load student details.")
            }
        } catch (err: unknown) {
            const msg =
                err && typeof err === "object" && "response" in err
                    ? (err as { response?: { data?: { error?: string } } }).response?.data?.error
                    : undefined
            setError(msg || "Could not load student details.")
        } finally {
            setLoading(false)
            setRefreshing(false)
        }
    }, [endpoint, studentId])

    useEffect(() => {
        void loadOverview(month, Boolean(data))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [month, studentId])

    const selectedMonthLabel = useMemo(() => {
        const match = monthOptions.find(opt => opt.value === month)
        if (match) return match.label
        const [y, m] = month.split("-").map(Number)
        if (y && m) return format(new Date(y, m - 1, 1), "MMM yyyy")
        return month
    }, [month, monthOptions])

    if (loading && !data) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center p-6">
                <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
                    <p className="text-sm font-medium">Loading student overview…</p>
                </div>
            </div>
        )
    }

    if (error && !data) {
        return (
            <div className="mx-auto max-w-3xl p-6">
                <Link href="/leadership" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
                    <ArrowLeft className="h-4 w-4" /> Back to Overview
                </Link>
                <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                    <p className="font-semibold">{error}</p>
                    <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void loadOverview(month)}>
                        <RefreshCw className="mr-2 h-3.5 w-3.5" /> Retry
                    </Button>
                </div>
            </div>
        )
    }

    if (!data) return null

    const { student, hifz, leaves, attendance, finance, discipline } = data
    const juzPct = Math.min(100, Math.round((hifz.completed_juz / (hifz.total_juz || 30)) * 100))
    const registerStudent = {
        adm_no: student.adm_no,
        name: student.name,
        standard: student.standard ?? null,
        photo_url: student.photo_url ?? null,
    }

    return (
        <div className="mx-auto max-w-6xl space-y-5 p-4 lg:p-6">
            {/* Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Link
                    href="/leadership"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back to Overview
                </Link>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900">
                        <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                        <select
                            aria-label="Select month"
                            value={month}
                            onChange={(e) => setMonth(e.target.value)}
                            className="bg-transparent text-xs font-semibold text-slate-700 outline-none dark:text-slate-200"
                        >
                            {monthOptions.map(opt => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                        </select>
                        {refreshing && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />}
                    </div>

                    <Button
                        type="button"
                        size="sm"
                        onClick={() => setRegisterOpen(true)}
                        className="gap-1.5 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                        <BookOpen className="h-3.5 w-3.5" /> Open Hifz register
                    </Button>
                </div>
            </div>

            {/* Hero Student Identity Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-4">
                        <Avatar className="h-16 w-16 rounded-2xl ring-2 ring-slate-100 dark:ring-slate-800">
                            <AvatarImage src={resolveBackendUrl(student.photo_url)} alt={student.name} className="object-cover" />
                            <AvatarFallback className="rounded-2xl bg-indigo-50 text-lg font-bold text-indigo-600 dark:bg-indigo-950 dark:text-indigo-200">
                                {student.name.charAt(0).toUpperCase()}
                            </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-xl font-bold text-slate-900 dark:text-white">{student.name}</h1>
                                <Badge variant="outline" className="font-mono text-xs">{student.adm_no}</Badge>
                                {(student.standard || student.division) && (
                                    <Badge variant="secondary" className="text-xs">
                                        {[student.standard, student.division].filter(Boolean).join(" ")}
                                    </Badge>
                                )}
                                <Badge
                                    className={hifz.is_hafiz
                                        ? "bg-emerald-100 text-emerald-800 border-none dark:bg-emerald-950/50 dark:text-emerald-300"
                                        : "bg-blue-100 text-blue-800 border-none dark:bg-blue-950/50 dark:text-blue-300"
                                    }
                                >
                                    {hifz.is_hafiz ? "Hafiz" : "Memorizing"}
                                </Badge>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                {student.father_name && (
                                    <span className="inline-flex items-center gap-1">
                                        <User className="h-3.5 w-3.5" /> Father: {student.father_name}
                                    </span>
                                )}
                                {student.phone && (
                                    <span className="inline-flex items-center gap-1">
                                        <Phone className="h-3.5 w-3.5" /> {student.phone}
                                    </span>
                                )}
                                {student.place && (
                                    <span className="inline-flex items-center gap-1">
                                        <MapPin className="h-3.5 w-3.5" /> {student.place}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                        {student.is_outside ? (
                            <div className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                                <DoorOpen className="h-4 w-4 shrink-0" />
                                <span>
                                    Outside Campus
                                    {student.active_leave?.end_datetime
                                        ? ` · Return ${formatDateTime(student.active_leave.end_datetime)}`
                                        : ""}
                                </span>
                            </div>
                        ) : (
                            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                <span>On Campus</span>
                            </div>
                        )}
                    </div>
                </div>

                {(student.hifz_mentor_name || student.school_mentor_name || student.madrasa_mentor_name) && (
                    <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                        {student.hifz_mentor_name && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 dark:bg-slate-800/70">
                                <GraduationCap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                Hifz Mentor: <strong className="font-semibold text-slate-900 dark:text-white">{student.hifz_mentor_name}</strong>
                            </span>
                        )}
                        {student.school_mentor_name && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 dark:bg-slate-800/70">
                                School: <strong className="font-semibold text-slate-900 dark:text-white">{student.school_mentor_name}</strong>
                            </span>
                        )}
                        {student.madrasa_mentor_name && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 dark:bg-slate-800/70">
                                Madrasa: <strong className="font-semibold text-slate-900 dark:text-white">{student.madrasa_mentor_name}</strong>
                            </span>
                        )}
                    </div>
                )}
            </div>

            {/* 4 Key Summary Tiles */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Juz Completed</span>
                        <BookOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                        {hifz.completed_juz} <span className="text-sm font-medium text-slate-400">/ {hifz.total_juz}</span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{juzPct}% of Quran completed</p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${juzPct}%` }} />
                    </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Leaves ({selectedMonthLabel})</span>
                        <DoorOpen className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    </div>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                        {leaves.personal_days} <span className="text-sm font-medium text-slate-400">{leaves.personal_days === 1 ? "day" : "days"}</span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Outside {leaves.outside_days} · Campus {leaves.on_campus_days} · {leaves.requests_count} {leaves.requests_count === 1 ? "request" : "requests"}
                    </p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                            className="h-full rounded-full bg-amber-500"
                            style={{ width: `${Math.min(100, leaves.personal_days * 10)}%` }}
                        />
                    </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Attendance ({selectedMonthLabel})</span>
                        <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                        {attendance.percentage !== null ? `${attendance.percentage}%` : "—"}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {attendance.total > 0
                            ? `${attendance.present + attendance.late} present of ${attendance.total} marks`
                            : "No marks this month"}
                    </p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                            className="h-full rounded-full bg-blue-500"
                            style={{ width: `${attendance.percentage ?? 0}%` }}
                        />
                    </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Hifz ({selectedMonthLabel})</span>
                        <BookOpen className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    </div>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                        {hifz.monthly.new_pages} <span className="text-sm font-medium text-slate-400">pages</span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Rev days: {hifz.monthly.recent_days} · Juz rev: {hifz.monthly.juz_revision}
                    </p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${Math.min(100, hifz.monthly.entries_count * 5)}%` }}
                        />
                    </div>
                </div>
            </div>

            {/* Leaves & Hifz Details */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Monthly Leaves Card */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
                        <div>
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Leaves in {selectedMonthLabel}</h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Personal leaves & campus exits overlapping this month
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                                Outside: {leaves.outside_days}d
                            </span>
                            {leaves.on_campus_days > 0 && (
                                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                                    On-campus: {leaves.on_campus_days}d
                                </span>
                            )}
                            {leaves.institutional_days > 0 && (
                                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    Holiday: {leaves.institutional_days}d
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {leaves.records.length === 0 ? (
                            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                                No personal leaves taken in {selectedMonthLabel}.
                            </div>
                        ) : (
                            leaves.records.map(leave => {
                                const leftAt = formatDateTime(leave.actual_exit_datetime || leave.start_datetime)
                                const returnedAt = formatDateTime(leave.actual_return_datetime || leave.end_datetime)
                                const label = leave.institutional_leave_name
                                    || leave.reason_category
                                    || (leave.leave_type === "on-campus" || leave.leave_type === "internal" ? "On-campus leave" : "Outside leave")
                                return (
                                    <div key={leave.id} className="space-y-1.5 px-5 py-3.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-sm font-semibold text-slate-900 dark:text-white">{label}</p>
                                            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold capitalize ${leaveStatusBadge(leave.status, leave.return_status)}`}>
                                                {leave.status}
                                                {leave.return_status ? ` · ${leave.return_status}` : ""}
                                            </span>
                                        </div>
                                        <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                            <Clock3 className="h-3.5 w-3.5 shrink-0" />
                                            <span>{leftAt} → {returnedAt}</span>
                                        </p>
                                        {(leave.reason || leave.companion_name) && (
                                            <p className="text-xs text-slate-600 dark:text-slate-300">
                                                {[
                                                    leave.reason ? leave.reason : null,
                                                    leave.companion_name ? `Companion: ${leave.companion_name}` : null,
                                                ].filter(Boolean).join(" · ")}
                                            </p>
                                        )}
                                    </div>
                                )
                            })
                        )}
                    </div>
                </div>

                {/* Hifz Progress & Recent Logs Card */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
                        <div>
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Hifz Progress & Recent Entries</h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                {hifz.completed_juz} of {hifz.total_juz} Juz completed
                                {student.hifz_completed_date ? ` · Completed ${formatDate(student.hifz_completed_date)}` : ""}
                            </p>
                        </div>
                        <Button variant="ghost" size="sm" className="h-8 text-xs text-emerald-700 dark:text-emerald-300" onClick={() => setRegisterOpen(true)}>
                            Full register
                        </Button>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {hifz.recent_logs.length === 0 ? (
                            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                                No Hifz entries recorded yet.
                            </div>
                        ) : (
                            hifz.recent_logs.map(log => (
                                <div key={log.id} className="flex items-center justify-between gap-3 px-5 py-3">
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                            {formatHifzLogSummary(log)}
                                        </p>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">{log.mode}</p>
                                    </div>
                                    <span className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400">
                                        {formatDate(log.entry_date)}
                                    </span>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>

            {/* Quick Scalar Context Strip */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                    <div className="flex items-center gap-3">
                        <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${finance.pending_balance > 0 ? "bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300" : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-300"}`}>
                            <Wallet className="h-4 w-4" />
                        </div>
                        <div>
                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Fee Balance</p>
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                                {finance.pending_balance > 0 ? formatMoney(finance.pending_balance) : "All Dues Cleared"}
                            </p>
                        </div>
                    </div>
                    {finance.overdue_balance > 0 && (
                        <Badge className="border-none bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                            Overdue {formatMoney(finance.overdue_balance)}
                        </Badge>
                    )}
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm dark:border-gray-700 dark:bg-[#0f172a]">
                    <div className="flex items-center gap-3">
                        <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${discipline.active_count > 0 ? "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}>
                            {discipline.active_count > 0 ? <AlertTriangle className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
                        </div>
                        <div>
                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Discipline Notices</p>
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                                {discipline.total_count === 0
                                    ? "No incidents recorded"
                                    : `${discipline.active_count} active · ${discipline.total_count} total`}
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            <HifzMonthlyRegister
                open={registerOpen}
                onClose={() => setRegisterOpen(false)}
                student={registerStudent}
                onChange={() => {
                    invalidateCache(endpoint)
                    invalidateCache("/hifz/progress-summary")
                    void loadOverview(month, true)
                }}
            />
        </div>
    )
}
