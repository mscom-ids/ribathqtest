"use client"

import { Suspense, use, useEffect, useRef, useState } from "react"
import { preload } from "react-dom"
import type { TouchEvent } from "react"
import { isAxiosError } from "axios"
import type { LucideIcon } from "lucide-react"
import {
    BarChart3,
    BookOpen,
    CalendarCheck,
    ChevronLeft,
    ChevronRight,
    ClipboardList,
    Download,
    Ellipsis,
    FileText,
    Grid2X2,
    GraduationCap,
    LogOut,
    RefreshCw,
    TrendingUp,
    UserRound,
    WalletCards,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { ProgressRing } from "@/components/parent/progress-ring"
import { LeaveRequestModal } from "./leave-request-modal"
import api from "@/lib/api"
import { SURAH_LIST } from "@/lib/data/surah-list"
import { formatHifzLogLabel, getSurahId, toArabicNum } from "@/lib/hifz-progress"
import { resolveBackendUrl } from "@/lib/utils"

export type StudentProfile = {
    adm_no: string
    name: string
    photo_url?: string | null
    batch_year?: string | null
    standard?: string | null
    hifz_standard?: string | null
    is_hafiz?: boolean
    completed_juz?: number
    dob?: string | null
    hifz_mentor?: string | null
    school_mentor?: string | null
    madrasa_mentor?: string | null
    address?: string | null
    place?: string | null
    post?: string | null
    district?: string | null
    state?: string | null
    pincode?: string | null
}

type AttendanceSession = {
    schedule_id: string
    session: string
    class_type?: string
    effective_total: number
    attended: number
    not_attended: number
    present: number
    late: number
    absent: number
    leave: number
}

type AttendanceDailySession = {
    schedule_id: string
    session: string
    class_type: string
    start_time?: string | null
    end_time?: string | null
    status: "present" | "late" | "absent" | "outside" | "leave" | "pending" | "cancelled"
}

type AttendanceDay = {
    date: string
    sessions: AttendanceDailySession[]
}

type AttendanceSummary = {
    plannedClasses: number
    cancelledClasses: number
    effectiveClasses: number
    totalClasses?: number
    attendedClasses: number
    notAttendedClasses: number
    presentClasses: number
    lateClasses: number
    absentClasses: number
    leaveClasses: number
    attendanceLabel: string
    sessions: AttendanceSession[]
    daily?: AttendanceDay[]
}

type HifzWeek = {
    week: number
    days: {
        date: string
        day: string
        new_verses: string[]
        recent_revision: string[]
        juz_revision: string[]
        new_revision: string[]
        old_revision: string[]
        recorded_by: string[]
    }[]
    summary: HifzSummary
}

type HifzSummary = {
    new_pages: number
    recent_pages: number
    recent_days: number
    juz_revision: number
    new_revision: number
    old_revision: number
    total_recited?: number
    completed_juz?: number
    grade?: string | null
    percentage?: number | null
    points?: {
        totalPoints?: number
        basePoints?: number
        bonusPoints?: number
    } | null
}

type HifzReport = {
    month: string
    is_hafiz?: boolean
    grade_visible?: boolean
    grade_available_on?: string
    summary: HifzSummary
    weekly: HifzWeek[]
}

type HifzEntryLabel = {
    mode?: string
    surah_name?: string
    start_v?: number
    end_v?: number
    start_page?: number
    end_page?: number
    juz_number?: number
    juz_portion?: string
    juz_part?: string
}

type MonthlyReport = {
    report_month: string
    hifz_pages?: number | string | null
    recent_pages?: number | string | null
    juz_revision?: number | string | null
    total_juz?: number | string | null
    attendance?: string | null
    grade?: string | null
}

type ExamReport = {
    id: string
    title: string
    department?: string
    type?: string
    start_date?: string
    end_date?: string
    total_obtained: number
    total_max: number
    percentage: number
    grade: string
    subjects: {
        subject_id: string
        subject: string
        marks_obtained: number
        max_marks: number
        min_marks: number
        percentage: number
    }[]
}

type ClassRank = { rank: number; total_students: number; points: number }
type Assessment = {
    month: string
    student_id: string
    as_of: string
    is_hafiz: boolean
    grade: string | null
    grade_visible: boolean
    grade_available_on: string
    percentage: number | null
    points: HifzSummary["points"]
    class_rank: ClassRank | null
}

type ParentDashboardData = {
    period: {
        month: string
        start_date: string
        end_date: string
    }
    student: StudentProfile
    attendance: AttendanceSummary | null
    hifz_report?: HifzReport
    reports: MonthlyReport[]
    exams: ExamReport[]
}

type ParentFinanceSummary = {
    total_fees: number
    total_paid: number
    total_due: number
    overdue: number
    credit_balance: number
    open_count: number
    overdue_count: number
    last_payment?: {
        amount: number
        date: string
        method: string
        receipt_number?: string | null
        written_receipt_number?: string | null
        fee_receipt_number?: number | string | null
        fee_receipt_book_number?: number | string | null
    } | null
}

type ParentFinanceObligation = {
    id: string
    type: string
    category_name?: string | null
    description: string
    amount: number
    paid_amount: number
    balance: number
    due_date?: string | null
    month?: string | null
    status: string
    is_overdue?: boolean
    is_waived?: boolean
}

type ParentFinancePayment = {
    id: string
    amount: number
    allocated_amount?: number
    unapplied_amount?: number
    refunded_amount?: number
    method: string
    receipt_number?: string | null
    written_receipt_number?: string | null
    fee_receipt_number?: number | string | null
    fee_receipt_book_number?: number | string | null
    date?: string | null
    notes?: string | null
    account_name?: string | null
    splits?: { id?: string; method: string; account_name?: string | null; amount: number; reference_number?: string | null }[]
    allocations?: { id?: string; description?: string | null; amount: number }[]
}

type ParentFinanceDetail = {
    summary: ParentFinanceSummary
    obligations: ParentFinanceObligation[]
    payments: ParentFinancePayment[]
    payment_accounts?: { id: string; account_holder: string; account_type: string; details?: string | null }[]
}

const SECTION_ORDER = ["home", "attendance", "hifz", "exams", "finance", "profile"] as const
type PortalSection = typeof SECTION_ORDER[number]
type SectionData = Partial<ParentDashboardData> & { success: boolean; period: ParentDashboardData["period"]; student_id: string; leave_days?: { institutional: number; outside: number; on_campus: number }; finance_summary?: ParentFinanceSummary | null; finance?: ParentFinanceDetail | null }

function formatDate(value?: string | null) {
    if (!value) return "-"
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10)
    return new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    }).format(date)
}

function formatMonth(value?: string | null) {
    if (!value) return "-"
    const date = new Date(`${String(value).slice(0, 7)}-01T00:00:00`)
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 7)
    return new Intl.DateTimeFormat("en-IN", {
        month: "long",
        year: "numeric",
    }).format(date)
}

const FIRST_REPORT_MONTH = "2026-06"
const indiaDateFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })

const currentMonthKey = () => todayStr().slice(0, 7)

function shiftMonth(monthKey: string, direction: number) {
    const [year, month] = monthKey.split("-").map(Number)
    const date = new Date(year, month - 1 + direction, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}

function formatLogDetail(log: HifzEntryLabel) {
    if (log.mode?.startsWith("Juz Revision") || (log.mode === "Recent Revision" && log.juz_number)) {
        const juzPortion = log.juz_portion || log.juz_part
        const juz = `جزء ${toArabicNum(log.juz_number || "–")}`
        if (!juzPortion) return juz
        if (juzPortion.toLowerCase() === "full") return `${juz} كامل`
        return formatHifzLogLabel({ ...log, mode: "Juz Revision" })
    }

    if (log.surah_name) {
        const surahId = getSurahId(log.surah_name)
        const surahName = SURAH_LIST[surahId - 1]?.name || log.surah_name
        return formatHifzLogLabel({ ...log, surah_name: surahName })
    }

    if (log.start_page && log.end_page) {
        return `ص ${toArabicNum(log.start_page)}–${toArabicNum(log.end_page)}`
    }

    return "مُسجّل"
}

function formatWeeklyHifzEntry(entry: string) {
    // Weekly reports return display strings, while recent entries contain the underlying fields.
    const juz = /^Juz (\d+|-)(?: (.+))?$/.exec(entry)
    if (juz) {
        return formatLogDetail({ mode: "Juz Revision", juz_number: Number(juz[1]) || undefined, juz_portion: juz[2] })
    }

    const pages = /^Pages (\d+)-(\d+)$/.exec(entry)
    if (pages) return formatLogDetail({ start_page: Number(pages[1]), end_page: Number(pages[2]) })

    const verses = /^(.+) (\d+)-(\d+)$/.exec(entry)
    if (verses) {
        return formatLogDetail({ surah_name: verses[1], start_v: Number(verses[2]), end_v: Number(verses[3]) })
    }

    return entry === "Recorded" ? formatLogDetail({}) : entry
}

function percentage(part: number, total: number) {
    if (!total) return 0
    return Math.round((part / total) * 100)
}

function attendanceSessionKey(session: { session: string; class_type?: string | null }) {
    return `${String(session.class_type || "class").toLowerCase()}::${session.session.trim().toLowerCase()}`
}

function formatAttendanceDate(value: string) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    return match ? `${match[3]}/${match[2]}/${match[1]}` : formatDate(value)
}

function attendanceStatusText(status: AttendanceDailySession["status"]) {
    return status === "outside" ? "Outside" : status.charAt(0).toUpperCase() + status.slice(1)
}

function attendanceStatusClass(status: AttendanceDailySession["status"]) {
    if (status === "present") return "text-emerald-600"
    if (status === "late") return "text-amber-600"
    if (status === "cancelled") return "text-slate-500"
    if (status === "pending") return "text-slate-500"
    return "text-rose-600"
}

function valueText(value: string | number | null | undefined, suffix = "") {
    if (value === null || value === undefined || value === "") return "-"
    return `${value}${suffix}`
}

function hifzGradeText(report?: HifzReport) {
    return report?.grade_visible === false ? "Pending" : report?.summary.grade || "-"
}

function hifzGradeDetail(report?: HifzReport) {
    return report?.grade_visible === false
        ? `Available ${formatDate(report.grade_available_on)}`
        : `${valueText(report?.summary.total_recited)} total recited`
}

const pointsNumber = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 })

function isTemporaryDashboardError(error: unknown) {
    if (!isAxiosError(error)) return false
    if (error.response) return [502, 503, 504].includes(error.response.status)
    return error.code === "ECONNABORTED" || error.code === "ERR_NETWORK" || error.code === "ETIMEDOUT"
}

export default function ParentDashboard({ initialPortrait }: { initialPortrait?: Promise<StudentProfile[] | null> }) {
    const [refreshing, setRefreshing] = useState(true)
    const [month, setMonth] = useState(currentMonthKey)
    const [profiles, setProfiles] = useState<StudentProfile[]>([])
    const [serverProfiles, setServerProfiles] = useState<StudentProfile[] | null>()
    const [selectedStudentId, setSelectedStudentId] = useState<string>()
    const [sections, setSections] = useState<Partial<Record<PortalSection, SectionData>>>({})
    const [assessment, setAssessment] = useState<Assessment | null>(null)
    const [assessmentLoading, setAssessmentLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [tab, setTab] = useState("summary")
    const [leaveOpen, setLeaveOpen] = useState(false)
    const dashboardRequest = useRef<AbortController | null>(null)
    const profileRequest = useRef<AbortController | null>(null)
    const sectionLoader = useRef<((view: PortalSection) => Promise<void>) | null>(null)
    const activeTab = useRef("summary")
    const currentMonth = currentMonthKey()
    const student = selectedStudentId ? profiles.find(child => child.adm_no === selectedStudentId) : profiles[0]
    const studentIndex = profiles.findIndex(child => child.adm_no === student?.adm_no)
    const details = sections.profile?.student
    const home = sections.home
    const attendance = sections.attendance?.attendance
    const exams = sections.exams?.exams
    const finance = sections.finance?.finance
    const homeFinance = home?.finance_summary ?? finance?.summary
    const reportDate = todayStr()
    const marks = assessment?.month === month && assessment.student_id === student?.adm_no ? assessment : null
    const rank = marks?.as_of === reportDate ? marks.class_rank : null
    const report = sections.hifz?.hifz_report
    const completedJuz = student?.completed_juz
    const isHafiz = Boolean(student?.is_hafiz || (completedJuz ?? 0) >= 30)
    const hifzReport = report ? {
        ...report,
        is_hafiz: marks?.is_hafiz ?? report.is_hafiz,
        summary: {
            ...report.summary, completed_juz: completedJuz,
            grade: marks?.grade, percentage: marks?.percentage, points: marks?.points,
        },
    } : undefined
    const monthlyReports = (sections.hifz?.reports ?? []).map(row => ({
        ...row,
        grade: (row.report_month.includes("T") ? indiaDateKey(new Date(row.report_month)) : row.report_month).slice(0, 7) === month
            ? marks?.grade ?? null : row.grade,
    }))
    const data = details && sections.profile && sections.attendance && hifzReport && exams && marks ? {
        period: sections.profile.period, student: details, attendance: attendance ?? null,
        hifz_report: hifzReport, reports: monthlyReports, exams,
    } : null
    const lastRequestDate = useRef(reportDate)

    async function loadDashboard(targetMonth = month, studentId = student?.adm_no) {
        if (!studentId) return
        lastRequestDate.current = todayStr()
        dashboardRequest.current?.abort()
        const controller = new AbortController()
        dashboardRequest.current = controller
        const { signal } = controller
        setSections({})
        setAssessment(null)
        setRefreshing(true)
        setAssessmentLoading(true)
        setError(null)
        const fetchSection = <T,>(view: PortalSection | "assessment") => {
            const getSection = () => api.get<T>("/parent/dashboard", {
                params: { month: targetMonth, student_id: studentId, view }, signal, timeout: 30_000,
            })
            return getSection().catch(async (cause: unknown) => {
                if (signal.aborted || !isTemporaryDashboardError(cause)) throw cause
                await new Promise(resolve => setTimeout(resolve, 400))
                return signal.aborted ? null : getSection()
            })
        }
        const onSectionError = (cause: unknown) => {
            if (signal.aborted) return
            if (isAxiosError(cause) && cause.response?.status === 403) {
                controller.abort()
                setSections({})
                setAssessment(null)
                setAssessmentLoading(false)
                setRefreshing(false)
                setProfiles([])
                setSelectedStudentId(undefined)
            }
            setError(isAxiosError(cause) && cause.response?.data?.error || "Some report details could not load. Try again to refresh the report.")
        }
        const pending = new Map<PortalSection, Promise<void>>()
        function loadSection(view: PortalSection) {
            const existing = pending.get(view)
            if (existing) return existing
            if (signal.aborted) return Promise.resolve()
            const request = fetchSection<SectionData>(view).then(res => {
                if (!res || signal.aborted) return
                if (!res.data.success || res.data.student_id !== studentId || res.data.period.month !== targetMonth) throw new Error("Invalid report response")
                setSections(previous => ({ ...previous, [view]: res.data }))
            }).catch(onSectionError)
            pending.set(view, request)
            return request
        }
        sectionLoader.current = loadSection
        const homeRequest = loadSection("home")
        void fetchSection<Assessment>("assessment").then(res => {
            if (res && !signal.aborted) setAssessment(res.data)
        }).catch(onSectionError).finally(() => {
            if (!signal.aborted) setAssessmentLoading(false)
        })

        const visibleSection = SECTION_ORDER.find(view => view === activeTab.current)
        if (visibleSection) void loadSection(visibleSection)
        await homeRequest
        if (!signal.aborted) {
            await Promise.allSettled(SECTION_ORDER.slice(1).map(view => loadSection(view)))
        }
        if (!signal.aborted) setRefreshing(false)
    }

    async function loadPortrait(signal: AbortSignal) {
        setRefreshing(true)
        setError(null)
        try {
            const { data } = await api.get<{ students: StudentProfile[] }>("/parent/children", { signal, timeout: 15_000 })
            if (signal.aborted) return
            if (!Array.isArray(data.students)) throw new Error("Invalid profile response")
            setProfiles(data.students)
            if (!data.students.length) setRefreshing(false)
        } catch {
            if (!signal.aborted) {
                setError("The student profile could not load. Try again to refresh the portal.")
                setRefreshing(false)
            }
        }
    }

    function refreshPortal() {
        if (student) {
            void loadDashboard()
        } else {
            profileRequest.current?.abort()
            const controller = new AbortController()
            profileRequest.current = controller
            void loadPortrait(controller.signal)
        }
    }

    function selectTab(key: string) {
        activeTab.current = key
        setTab(key)
        const section = SECTION_ORDER.find(view => view === key)
        if (section) void sectionLoader.current?.(section)
    }

    useEffect(() => {
        if (initialPortrait && serverProfiles === undefined) return
        if (serverProfiles) {
            setProfiles(serverProfiles)
            if (!serverProfiles.length) setRefreshing(false)
            return
        }
        const controller = new AbortController()
        profileRequest.current = controller
        void loadPortrait(controller.signal)
        return () => {
            controller.abort()
        }
    }, [initialPortrait, serverProfiles])

    useEffect(() => () => {
        profileRequest.current?.abort()
        dashboardRequest.current?.abort()
    }, [])

    // Let React commit the portrait before starting any report queries.
    useEffect(() => {
        if (profiles[0]) void loadDashboard(month, profiles[0].adm_no)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [profiles])

    useEffect(() => {
        function refreshAfterDateChange() {
            const date = todayStr()
            if (date === lastRequestDate.current) return
            const nextMonth = month === lastRequestDate.current.slice(0, 7) ? date.slice(0, 7) : month
            setMonth(nextMonth)
            void loadDashboard(nextMonth)
        }
        const timer = window.setInterval(refreshAfterDateChange, 60_000)
        window.addEventListener("focus", refreshAfterDateChange)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener("focus", refreshAfterDateChange)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [month, student?.adm_no])

    function selectMonth(nextMonth: string) {
        if (nextMonth < FIRST_REPORT_MONTH || nextMonth > currentMonth || nextMonth === month) return
        setMonth(nextMonth)
        void loadDashboard(nextMonth)
    }

    function selectChild(admissionNo: string) {
        if (admissionNo === student?.adm_no) return
        setLeaveOpen(false)
        setSelectedStudentId(admissionNo)
        void loadDashboard(month, admissionNo)
    }

    const totalClasses = attendance?.totalClasses ?? attendance?.effectiveClasses ?? 0
    const attendancePercent = percentage(attendance?.attendedClasses || 0, totalClasses)
    const latestExam = home?.exams?.[0] ?? exams?.[0]
    const homeGrade = marks ? marks.grade_visible ? marks.grade || "—" : "Pending" : assessmentLoading ? "Loading…" : "—"
    const homeGradeDetail = marks && !marks.grade_visible ? "Available " + formatDate(marks.grade_available_on) : hifzReport ? hifzGradeDetail(hifzReport) : ""

    const handleLogout = async () => {
        try {
            await api.post("/auth/logout")
        } catch {
            // Local auth state is cleared below.
        }
        window.location.replace("/login")
    }

    const navItems: { key: string; label: string; icon: LucideIcon }[] = [
        { key: "summary", label: "Home", icon: BarChart3 },
        { key: "attendance", label: "Attendance", icon: CalendarCheck },
        { key: "hifz", label: "Hifz", icon: BookOpen },
        { key: "exams", label: "Exams", icon: FileText },
        { key: "finance", label: "Fees", icon: WalletCards },
        { key: "profile", label: "Profile", icon: UserRound },
    ]

    return (
        <main className="parent-portal min-h-screen overflow-x-hidden bg-[#f8f6f3] text-slate-900">
            {initialPortrait && (
                <Suspense fallback={null}>
                    <InitialPortrait request={initialPortrait} onReady={setServerProfiles} />
                </Suspense>
            )}
            <style>{printStyles}</style>
            <div className="pointer-events-none fixed inset-0 overflow-hidden">
                <div className="absolute -left-24 top-8 h-72 w-72 rounded-full bg-rose-200/40 blur-3xl" />
                <div className="absolute -right-24 top-52 h-80 w-80 rounded-full bg-amber-200/35 blur-3xl" />
                <div className="absolute bottom-0 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-orange-100/60 blur-3xl" />
            </div>

            <div className="parent-shell relative mx-auto w-full max-w-7xl px-3 pb-[calc(5.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-5 lg:px-8 lg:pb-10">
                <header className="no-print mb-3 flex items-center justify-between gap-1 rounded-2xl border border-white/80 bg-white/90 p-2 shadow-sm shadow-stone-200/70 backdrop-blur sm:gap-2 lg:mb-4 lg:rounded-[28px] lg:px-5 lg:py-3">
                    <div className="sr-only lg:not-sr-only">
                        <p className="text-xs font-black uppercase tracking-[0.22em] text-blue-500">Ribathul Quran</p>
                        <h1 className="text-xl font-black text-slate-950 xl:text-2xl">Parent Progress Portal</h1>
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden">
                            <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-stone-100 text-xs font-black text-stone-700 ring-2 ring-stone-200">
                                {student?.photo_url ? (
                                    // eslint-disable-next-line @next/next/no-img-element -- stored student portrait
                                    <img src={resolveBackendUrl(student.photo_url)} alt="" className="size-full object-cover" />
                                ) : student?.name?.slice(0, 2).toUpperCase() || "ST"}
                            </div>
                            <p className="min-w-0 truncate text-sm font-black text-slate-950">{student?.name || "Student"}</p>
                        </div>
                        <Button onClick={() => selectMonth(shiftMonth(month, -1))} disabled={month <= FIRST_REPORT_MONTH} aria-label="Previous month" variant="ghost" size="icon" className="hidden size-8 shrink-0 sm:size-10 lg:inline-flex">
                            <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <div className="min-w-0 flex-1 text-center lg:min-w-36 lg:flex-none">
                            <p className="text-xs font-black sm:text-sm">{formatMonth(month)}</p>
                            {month !== currentMonth && <button type="button" onClick={() => selectMonth(currentMonth)} className="text-[11px] font-semibold text-blue-700 underline underline-offset-2">Current month</button>}
                        </div>
                        <Button onClick={() => selectMonth(shiftMonth(month, 1))} disabled={month >= currentMonth} aria-label="Next month" variant="ghost" size="icon" className="hidden size-8 shrink-0 sm:size-10 lg:inline-flex">
                            <ChevronRight className="h-4 w-4" />
                        </Button>
                        <Button onClick={refreshPortal} disabled={refreshing} aria-label="Refresh" variant="outline" className="size-8 shrink-0 rounded-xl px-0 sm:size-10 lg:w-auto lg:px-3">
                            <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                            <span className="hidden lg:inline">Refresh</span>
                        </Button>
                        <Button onClick={handleLogout} variant="outline" className="hidden h-10 rounded-xl text-red-600 lg:inline-flex">
                            <LogOut className="h-4 w-4" />
                            Logout
                        </Button>
                    </div>
                </header>

                {tab !== "summary" && profiles.length > 1 && (
                    <div className="no-print mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-white/80 bg-white/90 px-3 py-2 shadow-sm sm:px-4">
                        <label htmlFor="parent-child" className="text-sm font-bold text-slate-700">Viewing child</label>
                        <select id="parent-child" value={student?.adm_no ?? ""} onChange={event => selectChild(event.target.value)}
                            className="min-w-0 max-w-full flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 sm:flex-none">
                            {profiles.map(child => <option key={child.adm_no} value={child.adm_no}>{child.name} · {child.adm_no}</option>)}
                        </select>
                    </div>
                )}
                {error && (
                    <div role="alert" className="no-print mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
                        <p className="flex-1">{error}</p>
                        <Button variant="outline" size="sm" onClick={refreshPortal}>Try again</Button>
                    </div>
                )}

                {tab === "summary" && (
                    <section className="no-print grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                        <div className="parent-home-card relative isolate flex min-w-0 flex-col justify-center overflow-hidden rounded-[28px] px-3 py-4 text-white shadow-xl shadow-[#5b2924]/25 sm:rounded-[34px] sm:px-7 sm:py-6">
                            <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_50%,rgba(191,219,254,0.24),transparent_66%)]" />
                            <div className="min-w-0 text-center">
                                {student ? (
                                    <h2 className="text-balance wrap-anywhere text-[clamp(1.25rem,3.3vw,3rem)] leading-tight font-black">{student.name}</h2>
                                ) : refreshing ? (
                                    <div aria-hidden="true" className="mx-auto h-6 w-2/3 animate-pulse rounded-lg bg-white/20 sm:h-9" />
                                ) : <h2 className="text-lg font-bold">No student available</h2>}
                                <p className="mt-1 text-xs font-semibold sm:text-sm">{formatMonth(month)} progress report{isHafiz && " · Hafiz"}</p>
                            </div>

                            <div className="mx-auto mt-3 w-full max-w-sm">
                                <StudentPortrait student={student} students={profiles} studentIndex={studentIndex} isHafiz={isHafiz} onSelect={selectChild} />
                                <div aria-hidden="true" className="opacity-40">
                                    <div className="mx-auto h-2 w-px bg-current" />
                                    <div className="mx-auto h-3 w-1/2 rounded-t-lg border-x border-t border-current" />
                                </div>
                                <dl className="grid grid-cols-2 gap-2 text-center">
                                    <div className="rounded-xl border border-current/20 bg-black/5 px-2 py-2">
                                        <dt className="text-xs font-semibold">Class</dt>
                                        <dd className="wrap-anywhere text-base font-black">{student?.hifz_standard || student?.standard || "—"}</dd>
                                    </div>
                                    <div className="rounded-xl border border-current/20 bg-black/5 px-2 py-2">
                                        <dt className="text-xs font-semibold">Total Juz memorized</dt>
                                        <dd className="text-base font-black">{isHafiz ? 30 : completedJuz ?? "—"} <span className="text-xs font-medium">/ 30</span></dd>
                                    </div>
                                </dl>
                                {rank && <p className="mt-2 rounded-xl bg-black/10 px-3 py-2 text-center text-sm"><strong>Class rank #{rank.rank}</strong> of {rank.total_students} · {pointsNumber.format(rank.points)} points</p>}
                            </div>
                        </div>

                        <aside className="hidden rounded-[34px] border border-white/80 bg-white/85 p-5 shadow-sm shadow-blue-100/70 backdrop-blur lg:block">
                            <p className="text-xs font-black uppercase tracking-[0.22em] text-slate-400">Quick actions</p>
                            <div className="mt-4 grid gap-3">
                                <ActionButton icon={ClipboardList} label="Request leave" onClick={() => setLeaveOpen(true)} disabled={!student} />
                                <ActionButton icon={Download} label="Download report" onClick={() => window.print()} disabled={!data} />
                                <ActionButton icon={RefreshCw} label="Refresh progress" onClick={refreshPortal} loading={refreshing} />
                            </div>
                            <div className="mt-5 rounded-[26px] bg-gradient-to-br from-slate-950 to-slate-800 p-5 text-white">
                                <p className="text-sm font-black">Current mentor</p>
                                <p className="mt-2 text-xl font-black leading-snug">{details ? details.hifz_mentor || "Unassigned" : "—"}</p>
                            </div>
                        </aside>
                    </section>
                )}

                <Tabs value={tab} onValueChange={selectTab} className="no-print mt-5">
                    <div className="hidden rounded-[26px] border border-white/80 bg-white/85 p-2 shadow-sm shadow-blue-100/70 backdrop-blur lg:flex">
                        {navItems.map((item) => {
                            const Icon = item.icon
                            const active = tab === item.key
                            return (
                                <button
                                    key={item.key}
                                    onClick={() => selectTab(item.key)}
                                    className={`flex flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-black transition ${active ? "bg-blue-600 text-white shadow-lg shadow-blue-200" : "text-slate-500 hover:bg-blue-50 hover:text-blue-700"}`}
                                >
                                    <Icon className="h-4 w-4" />
                                    {item.label}
                                </button>
                            )
                        })}
                    </div>

                    <div className="mt-5 rounded-[30px] border border-white/80 bg-white/90 p-3 shadow-sm shadow-blue-100/70 backdrop-blur sm:p-5 lg:p-6">
                        <TabsContent value="summary" className="mt-0 space-y-4">
                            {student ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                <MetricCard icon={CalendarCheck} label="Attendance" value={sections.attendance ? `${attendancePercent}%` : refreshing ? "Loading…" : "—"} detail={sections.attendance ? `${attendance?.attendedClasses || 0}/${totalClasses} attended` : ""} tone="sky" />
                                <MetricCard icon={TrendingUp} label="Monthly Grade" value={homeGrade} detail={homeGradeDetail} tone="emerald" />
                                <MetricCard icon={FileText} label="Latest Exam" value={latestExam ? `${latestExam.percentage}%` : home || sections.exams ? "—" : refreshing ? "Loading…" : "—"} detail={latestExam?.title || (home || sections.exams ? "No exam marks found" : "")} tone="amber" />
                            </div> : <ReportLoading loading={refreshing} compact />}
                            {student && homeFinance && Number(homeFinance.total_due || 0) > 0 && (
                                <button
                                    type="button"
                                    onClick={() => selectTab("finance")}
                                    className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition ${Number(homeFinance.overdue || 0) > 0
                                        ? "border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100"
                                        : "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                        }`}
                                >
                                    <div className="min-w-0">
                                        <p className="text-xs font-black uppercase tracking-wide">
                                            {Number(homeFinance.overdue || 0) > 0 ? "Overdue Fee Notice" : "Fee Balance Due"}
                                        </p>
                                        <p className="mt-0.5 text-sm font-bold">
                                            Pending ₹{Number(homeFinance.total_due).toLocaleString("en-IN")}
                                            {Number(homeFinance.overdue || 0) > 0 ? ` · Overdue ₹${Number(homeFinance.overdue).toLocaleString("en-IN")}` : ""}
                                        </p>
                                    </div>
                                    <span className="shrink-0 text-xs font-black underline underline-offset-2">View Fees →</span>
                                </button>
                            )}
                            {home && (
                                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                                    <h3 className="text-sm font-bold">Leave days</h3>
                                    <dl className="mt-2 grid grid-cols-3 gap-2 text-xs sm:text-sm">
                                        <div><dt>Institutional</dt><dd className="mt-1 text-lg font-black">{home.leave_days?.institutional ?? "—"}</dd></div>
                                        <div><dt>Outside campus</dt><dd className="mt-1 text-lg font-black">{home.leave_days?.outside ?? "—"}</dd></div>
                                        <div><dt>On campus</dt><dd className="mt-1 text-lg font-black">{home.leave_days?.on_campus ?? "—"}</dd></div>
                                    </dl>
                                </div>
                            )}
                        </TabsContent>

                        <TabsContent value="attendance" className="mt-0 space-y-4">
                            {sections.attendance ? <AttendancePanel attendance={attendance} attendancePercent={attendancePercent} totalClasses={totalClasses} /> : <ReportLoading loading={refreshing} />}
                        </TabsContent>

                        <TabsContent value="hifz" className="mt-0 space-y-4">
                            {sections.hifz ? <HifzPanel report={hifzReport} monthlyReports={monthlyReports} /> : <ReportLoading loading={refreshing} />}
                        </TabsContent>

                        <TabsContent value="exams" className="mt-0 space-y-4">
                            {exams ? <ExamsPanel exams={exams} /> : <ReportLoading loading={refreshing} />}
                        </TabsContent>

                        <TabsContent value="finance" className="mt-0 space-y-4">
                            {finance ? <FinancePanel finance={finance} /> : <ReportLoading loading={refreshing} />}
                        </TabsContent>

                        <TabsContent value="profile" className="mt-0 space-y-4">
                            <section className="relative overflow-hidden rounded-[34px] bg-gradient-to-br from-[#6258ef] via-[#5148d2] to-[#302d8f] px-5 pb-5 pt-4 text-white shadow-xl shadow-indigo-200/60 lg:hidden">
                                <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full border-[26px] border-white/10" />
                                <div className="relative flex items-center justify-between">
                                    <Button type="button" variant="ghost" size="icon" onClick={() => selectTab("summary")} aria-label="Back to home" className="size-9 rounded-xl text-white hover:bg-white/15 hover:text-white">
                                        <Grid2X2 className="size-5" />
                                    </Button>
                                    <Button type="button" variant="ghost" size="icon" aria-label="More profile options" className="size-9 rounded-xl text-white hover:bg-white/15 hover:text-white">
                                        <Ellipsis className="size-5" />
                                    </Button>
                                </div>
                                <div className="relative mt-2 flex flex-col items-center text-center">
                                    <StudentPhoto student={student} isHafiz={isHafiz} className="size-28 border-cyan-300 bg-white/15 ring-cyan-300/60 sm:size-36" />
                                    <h2 className="mt-4 max-w-full wrap-anywhere text-2xl font-black leading-tight">{student?.name || "Student"}</h2>
                                    <p className="mt-2 text-sm font-semibold text-indigo-100">Admission Number: {student?.adm_no || "—"}</p>
                                    <p className="mt-4 rounded-full bg-white px-6 py-2 text-sm font-black text-indigo-900">Class: {student?.standard || student?.hifz_standard || "—"}</p>
                                    <p className="mt-3 w-full rounded-full bg-white px-5 py-2 text-sm font-black text-indigo-900">Academic Year: {details?.batch_year || "—"}</p>
                                </div>
                            </section>

                            <section className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm shadow-stone-200/70 lg:hidden">
                                <div className="grid grid-cols-2 gap-x-4 gap-y-4 px-5 py-5 text-sm">
                                    <ProfileFact label="Date of birth" value={formatDate(details?.dob)} />
                                    <ProfileFact label="School mentor" value={details?.school_mentor || "Unassigned"} />
                                    <ProfileFact label="Standard" value={details?.standard || "—"} />
                                    <ProfileFact label="Hifz mentor" value={details?.hifz_mentor || "Unassigned"} />
                                </div>
                                <div className="border-t border-slate-100 px-5 py-4">
                                    <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">Address</p>
                                    <p className="mt-2 wrap-anywhere text-sm font-bold leading-6 text-slate-800">{[details?.address, details?.place, details?.post, details?.district, details?.state, details?.pincode].filter(Boolean).join(", ") || "Address not available"}</p>
                                </div>
                                <div className="grid grid-cols-3 border-t border-slate-100 text-center text-sm font-black text-slate-400">
                                    <span className="border-b-2 border-[#b56a4d] px-2 py-3 text-slate-900">Address</span>
                                    <span className="px-2 py-3">Parent details</span>
                                    <span className="px-2 py-3">Reports</span>
                                </div>
                            </section>

                            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                                <InfoTile icon={UserRound} label="DOB" value={formatDate(details?.dob)} />
                                <InfoTile icon={GraduationCap} label="Batch" value={details?.batch_year || "-"} />
                                <InfoTile icon={BookOpen} label="Hifz Mentor" value={details?.hifz_mentor || (details ? "Unassigned" : "-")} />
                                <InfoTile icon={ClipboardList} label="Report month" value={formatMonth(month)} />
                            </div>

                            <div className="grid gap-2 lg:grid-cols-2">
                                <Button onClick={() => setLeaveOpen(true)} disabled={!student} variant="outline" className="h-12 justify-start gap-3 rounded-2xl">
                                    <ClipboardList className="h-4 w-4 text-blue-700" />
                                    Request leave
                                </Button>
                                <Button onClick={() => window.print()} disabled={!data} className="h-12 justify-start gap-3 rounded-2xl bg-slate-950 text-white hover:bg-slate-800">
                                    <Download className="h-4 w-4" />
                                    Download monthly report PDF
                                </Button>
                                <Button onClick={handleLogout} variant="outline" className="h-12 justify-start gap-3 rounded-2xl text-red-600 lg:hidden">
                                    <LogOut className="h-4 w-4" />
                                    Logout
                                </Button>
                            </div>

                            {data ? <ReportPanel data={data} attendancePercent={attendancePercent} totalClasses={totalClasses} isHafiz={data.hifz_report?.is_hafiz ?? false} /> : <ReportLoading loading={refreshing} />}
                        </TabsContent>
                    </div>
                </Tabs>

                {data && <div className="print-only">
                    <ReportPanel data={data} attendancePercent={attendancePercent} totalClasses={totalClasses} isHafiz={data.hifz_report?.is_hafiz ?? false} />
                </div>}
            </div>

            <nav aria-label="Parent Portal sections" className="no-print fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-1/2 z-40 w-[calc(100%-24px)] max-w-[520px] -translate-x-1/2 rounded-2xl border border-white/80 bg-white/95 px-2 py-1 shadow-2xl shadow-stone-300/70 backdrop-blur lg:hidden">
                <div className="flex items-stretch justify-between">
                    {navItems.map((item) => (
                        <BottomTab key={item.key} active={tab === item.key} onClick={() => selectTab(item.key)} icon={item.icon} label={item.label} />
                    ))}
                </div>
            </nav>

            {student && <LeaveRequestModal key={student.adm_no} open={leaveOpen} onOpenChange={setLeaveOpen} studentId={student.adm_no} studentName={student.name} />}
        </main>
    )
}

function InitialPortrait({ request, onReady }: {
    request: Promise<StudentProfile[] | null>
    onReady: (students: StudentProfile[] | null) => void
}) {
    const students = use(request)
    const photo = resolveBackendUrl(students?.[0]?.photo_url)
    if (photo) preload(photo, { as: "image", fetchPriority: "high" })
    useEffect(() => onReady(students), [students, onReady])
    return null
}

function StudentPortrait({ student, students, studentIndex, isHafiz, onSelect }: {
    student?: StudentProfile
    students: StudentProfile[]
    studentIndex: number
    isHafiz: boolean
    onSelect: (studentId: string) => void
}) {
    const touchStart = useRef<{ x: number; y: number } | null>(null)
    const previous = students[studentIndex - 1]
    const next = students[studentIndex + 1]
    const canSwitch = students.length > 1 && studentIndex >= 0

    function finishSwipe(event: TouchEvent<HTMLDivElement>) {
        const start = touchStart.current
        const end = event.changedTouches[0]
        touchStart.current = null
        if (!canSwitch || !start || !end) return
        const x = end.clientX - start.x
        const y = end.clientY - start.y
        if (Math.abs(x) < 35 || Math.abs(x) <= Math.abs(y)) return
        const target = x > 0 ? previous : next
        if (target) onSelect(target.adm_no)
    }

    return (
        <div className="flex min-w-0 flex-col items-center justify-center gap-1.5 text-center">
            <div className="relative z-10 touch-pan-y select-none"
                onTouchStart={event => {
                    const touch = event.touches[0]
                    touchStart.current = touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null
                }} onTouchEnd={finishSwipe} onTouchCancel={() => { touchStart.current = null }}>
                <StudentPhoto key={student?.photo_url} student={student} isHafiz={isHafiz} />
                {canSwitch && (
                    <>
                        <Button size="icon" variant="ghost" type="button" className="absolute top-1/2 -left-9 size-8 -translate-y-1/2 rounded-full bg-indigo-950/55 text-white hover:bg-indigo-950/80 hover:text-white sm:-left-3 sm:size-7"
                            aria-label="Previous child" disabled={!previous} onClick={() => previous && onSelect(previous.adm_no)}>
                            <ChevronLeft className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" type="button" className="absolute top-1/2 -right-9 size-8 -translate-y-1/2 rounded-full bg-indigo-950/55 text-white hover:bg-indigo-950/80 hover:text-white sm:-right-3 sm:size-7"
                            aria-label="Next child" disabled={!next} onClick={() => next && onSelect(next.adm_no)}>
                            <ChevronRight className="size-4" />
                        </Button>
                    </>
                )}
            </div>
            {canSwitch && <p className="text-[11px]" aria-live="polite">Child {studentIndex + 1} of {students.length}</p>}
        </div>
    )
}

function StudentPhoto({ student, isHafiz, className = "" }: { student?: StudentProfile; isHafiz: boolean; className?: string }) {
    const [failed, setFailed] = useState(false)
    const src = resolveBackendUrl(student?.photo_url)
    return (
        <div className={`relative grid size-20 shrink-0 place-items-center overflow-hidden rounded-full border-4 text-xl font-black ring-4 sm:size-28 ${isHafiz ? "border-emerald-200 bg-emerald-900 ring-emerald-200/35" : "border-white/70 bg-black/15 ring-white/20"} ${className}`}>
            <span aria-hidden="true">{student?.name.slice(0, 2).toUpperCase()}</span>
            {src && !failed && (
                // eslint-disable-next-line @next/next/no-img-element -- request the stored portrait directly
                <img src={src} alt={student?.name ?? ""} fetchPriority="high" decoding="async" onError={() => setFailed(true)} className="absolute inset-0 size-full object-cover" />
            )}
        </div>
    )
}

function ProfileFact({ label, value }: { label: string; value: string }) {
    return (
        <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-400">{label}</p>
            <p className="mt-1 wrap-anywhere font-black text-slate-900">{value}</p>
        </div>
    )
}

function ReportLoading({ loading, compact }: { loading: boolean; compact?: boolean }) {
    if (!loading) return null
    return (
        <div role="status" className={compact ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : "space-y-3"}>
            <span className="sr-only">Loading report details</span>
            {Array.from({ length: 3 }, (_, index) => (
                <div key={index} aria-hidden="true" className={`animate-pulse rounded-xl bg-slate-100 ${compact ? 'h-20' : 'h-12'}`} />
            ))}
        </div>
    )
}

function ActionButton({ icon: Icon, label, onClick, loading, disabled }: {
    icon: LucideIcon
    label: string
    onClick: () => void
    loading?: boolean
    disabled?: boolean
}) {
    return (
        <button
            onClick={onClick}
            disabled={loading || disabled}
            className="flex h-14 w-full items-center justify-between rounded-2xl bg-slate-50 px-4 text-sm font-black text-slate-700 transition hover:bg-blue-50 hover:text-blue-700 disabled:opacity-60"
        >
            <span className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm">
                    <Icon className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                </span>
                {label}
            </span>
            <ChevronRight className="h-4 w-4 text-slate-300" />
        </button>
    )
}
function BottomTab({ active, onClick, icon: Icon, label }: {
    active: boolean
    onClick: () => void
    icon: LucideIcon
    label: string
}) {
    return (
        <button
            onClick={onClick}
            aria-current={active ? "page" : undefined}
            className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-2xl px-0.5 py-1 text-[10px] font-black transition ${active ? "text-[#7a3427]" : "text-slate-500"}`}
        >
            <span className={`flex size-8 items-center justify-center rounded-xl transition ${active ? "bg-[#f1ded4] text-[#7a3427] shadow-md shadow-[#d8b5a5]/60" : "bg-transparent"}`}>
                <Icon className="h-[18px] w-[18px]" />
            </span>
            {label}
        </button>
    )
}

function AttendancePanel({ attendance, attendancePercent, totalClasses }: {
    attendance: AttendanceSummary | null | undefined
    attendancePercent: number
    totalClasses: number
}) {
    const sessions = attendance?.sessions || []
    const [selectedKey, setSelectedKey] = useState(() => sessions[0] ? attendanceSessionKey(sessions[0]) : "")

    useEffect(() => {
        if (!sessions.length) {
            setSelectedKey("")
            return
        }
        if (!sessions.some(session => attendanceSessionKey(session) === selectedKey)) {
            setSelectedKey(attendanceSessionKey(sessions[0]))
        }
    }, [attendance, selectedKey, sessions])

    const selectedSession = sessions.find(session => attendanceSessionKey(session) === selectedKey) || sessions[0]
    const selectedDailyRows = (attendance?.daily || []).flatMap(day => day.sessions
        .filter(item => selectedSession && attendanceSessionKey(item) === attendanceSessionKey(selectedSession))
        .map(item => ({ date: day.date, item })))
    const selectedTotal = selectedSession?.effective_total || 0
    const selectedAttended = selectedSession?.attended || 0
    const selectedAbsent = selectedSession?.not_attended || 0

    return (
        <>
            <div className="space-y-4 lg:hidden">
                <section className="rounded-[28px] border border-[#dfe8f0] bg-white p-4 shadow-sm shadow-slate-200/70">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">Attendance</p>
                            <h2 className="mt-1 text-xl font-black text-slate-950">Choose a session</h2>
                        </div>
                        <CalendarCheck className="mt-1 size-5 text-[#3e7894]" />
                    </div>
                    <label htmlFor="parent-attendance-session" className="sr-only">Attendance session</label>
                    <select
                        id="parent-attendance-session"
                        value={selectedSession ? attendanceSessionKey(selectedSession) : ""}
                        onChange={event => setSelectedKey(event.target.value)}
                        disabled={!sessions.length}
                        className="mt-4 h-12 w-full rounded-2xl border border-[#cfe1eb] bg-[#eef8fc] px-4 text-sm font-black text-[#28546b] outline-none focus:border-[#3e7894] focus:ring-2 focus:ring-[#b8d7e5]"
                    >
                        {sessions.length ? sessions.map(session => (
                            <option key={attendanceSessionKey(session)} value={attendanceSessionKey(session)}>
                                {session.session}
                            </option>
                        )) : <option value="">No sessions found</option>}
                    </select>
                </section>

                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-[24px] bg-gradient-to-br from-[#167ea5] to-[#3b75d6] p-4 text-white shadow-lg shadow-[#a6cbe0]/70">
                        <p className="text-xs font-bold text-white/80">Working days</p>
                        <p className="mt-2 text-3xl font-black tabular-nums">{selectedTotal}</p>
                        <p className="mt-1 text-xs font-semibold text-white/75">{selectedSession?.session || "Selected session"}</p>
                    </div>
                    <div className="rounded-[24px] border border-[#e4e8eb] bg-white p-4 shadow-sm shadow-slate-200/60">
                        <p className="text-xs font-bold text-emerald-600">Present</p>
                        <p className="mt-2 text-3xl font-black tabular-nums text-emerald-600">{selectedAttended}</p>
                        <p className="mt-1 text-xs font-semibold text-slate-400">{percentage(selectedAttended, selectedTotal)}%</p>
                    </div>
                    <div className="col-span-2 rounded-[24px] border border-[#e4e8eb] bg-white p-4 shadow-sm shadow-slate-200/60">
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <p className="text-xs font-bold text-rose-600">Absent / not marked</p>
                                <p className="mt-1 text-2xl font-black tabular-nums text-rose-600">{selectedAbsent}</p>
                            </div>
                            <div className="text-right">
                                <p className="text-xs font-semibold text-slate-400">Overall month</p>
                                <p className="mt-1 text-lg font-black text-slate-900">{selectedSession ? percentage(selectedAttended, selectedTotal) : attendancePercent}%</p>
                            </div>
                        </div>
                    </div>
                </div>

                <section className="space-y-3" aria-label={`${selectedSession?.session || "Session"} attendance by day`}>
                    {selectedDailyRows.length ? selectedDailyRows.map(({ date, item }, index) => (
                        <article key={`${date}-${item.schedule_id}-${index}`} className="overflow-hidden rounded-[24px] border border-[#e6e9ed] bg-white shadow-md shadow-slate-200/70">
                            <div className="grid grid-cols-2 bg-[#dff3fb] px-4 py-3 text-xs font-black uppercase tracking-wide text-[#315a6a]">
                                <span>Date</span>
                                <span className="text-right">{selectedSession?.session || "Session"}</span>
                            </div>
                            <div className="grid grid-cols-2 items-center px-4 py-4 text-sm">
                                <span className="font-black text-slate-800">{formatAttendanceDate(date)}</span>
                                <span className={`text-right font-black ${attendanceStatusClass(item.status)}`}>{attendanceStatusText(item.status)}</span>
                            </div>
                        </article>
                    )) : (
                        <div className="rounded-[24px] border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm font-semibold text-slate-500">
                            No daily attendance records for this session in the selected month.
                        </div>
                    )}
                </section>
            </div>

            <div className="hidden space-y-4 lg:block">
            <Card className="rounded-lg border-slate-200">
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-base">
                        <CalendarCheck className="h-4 w-4 text-sky-600" />
                        Attendance Report
                    </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-[190px_1fr]">
                    <div className="flex justify-center md:justify-start">
                        <ProgressRing percentage={attendancePercent} size={160} strokeWidth={13} color="text-slate-900" />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <CountRow label="Total" value={totalClasses} />
                        <CountRow label="Attended" value={attendance?.attendedClasses || 0} />
                        <CountRow label="Not attended" value={attendance?.notAttendedClasses || 0} />
                    </div>
                </CardContent>
            </Card>

            <Card className="rounded-lg border-slate-200">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Class Attendance Percentages</CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="overflow-x-auto">
                        <table className="min-w-[760px] w-full text-sm">
                            <thead>
                                <tr className="border-b bg-slate-50 text-left text-xs uppercase text-slate-500">
                                    <th className="px-3 py-3">Class</th>
                                    <th className="px-3 py-3 text-right">Total</th>
                                    <th className="px-3 py-3 text-right">Attended</th>
                                    <th className="px-3 py-3 text-right">Not attended</th>
                                    <th className="px-3 py-3 text-right">Late</th>
                                    <th className="px-3 py-3 text-right">Percent</th>
                                </tr>
                            </thead>
                            <tbody>
                                {attendance?.sessions?.length ? attendance.sessions.map((session) => (
                                    <tr key={session.schedule_id} className="border-b last:border-0">
                                        <td className="px-3 py-3 font-bold text-slate-900">{session.session}</td>
                                        <td className="px-3 py-3 text-right">{session.effective_total}</td>
                                        <td className="px-3 py-3 text-right">{session.attended}</td>
                                        <td className="px-3 py-3 text-right">{session.not_attended}</td>
                                        <td className="px-3 py-3 text-right">{session.late}</td>
                                        <td className="px-3 py-3 text-right font-black">{percentage(session.attended, session.effective_total)}%</td>
                                    </tr>
                                )) : (
                                    <tr>
                                        <td colSpan={6} className="px-3 py-8 text-center text-slate-500">No attendance records found.</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>
            </div>
        </>
    )
}

type HifzRangeFilter = 'this_month' | 'year_summary'

type HifzWeekColumn = {
    key: 'new_verses' | 'recent_revision' | 'juz_revision' | 'new_revision' | 'old_revision'
    label: string
    arabic: string
    tone: keyof typeof HIFZ_TONES
    total: (summary: HifzSummary) => string
}

const HIFZ_TONES = {
    blue: 'border-blue-100 bg-blue-50/70 text-blue-700',
    orange: 'border-orange-100 bg-orange-50/70 text-orange-700',
    emerald: 'border-emerald-100 bg-emerald-50/70 text-emerald-700',
    violet: 'border-violet-100 bg-violet-50/70 text-violet-700',
}

const HIFZ_WEEK_COLUMNS: HifzWeekColumn[] = [
    { key: 'new_verses', label: 'New Hifz', arabic: 'حفظ يومي', tone: 'blue', total: (summary) => `${summary.new_pages} pages` },
    {
        key: 'recent_revision', label: 'Revision', arabic: 'تسميع', tone: 'orange',
        total: (summary) => summary.recent_pages ? `${summary.recent_pages} pages` : `${summary.recent_days} days`,
    },
    { key: 'juz_revision', label: 'Juz Rev', arabic: 'مراجعة', tone: 'emerald', total: (summary) => `${summary.juz_revision} juz` },
]

const HAFIZ_WEEK_COLUMNS: HifzWeekColumn[] = [
    { key: 'new_revision', label: 'New Rev', arabic: 'مراجعة جديدة', tone: 'blue', total: (summary) => `${summary.new_revision} juz` },
    { key: 'old_revision', label: 'Old Rev', arabic: 'مراجعة قديمة', tone: 'orange', total: (summary) => `${summary.old_revision} juz` },
]

function todayStr() {
    return indiaDateKey(new Date())
}

function indiaDateKey(date: Date) {
    const parts = indiaDateFormatter.formatToParts(date)
    const part = (type: "year" | "month" | "day") => parts.find(entry => entry.type === type)?.value
    return `${part("year")}-${part("month")}-${part("day")}`
}

function HifzEntryChips({ entries, tone }: { entries: string[]; tone: HifzWeekColumn['tone'] }) {
    return entries.map((entry, index) => (
        <bdi key={index} lang="ar" dir="rtl" className={`max-w-full rounded-md border px-1.5 py-0.5 text-[11px] font-semibold leading-tight wrap-anywhere sm:text-xs ${HIFZ_TONES[tone]}`}>
            {formatWeeklyHifzEntry(entry)}
        </bdi>
    ))
}

function HifzWeekCard({ week, columns }: { week: HifzWeek; columns: HifzWeekColumn[] }) {
    const visibleEntryCount = 3

    return (
        <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <h3 className="bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 sm:px-4">Week {week.week}</h3>
            <table className="w-full table-fixed text-center text-xs">
                <thead className="border-y border-slate-100 bg-slate-50 text-[10px] leading-tight text-slate-600 sm:text-xs">
                    <tr className="h-9">
                        <th scope="col" className="w-[22%] px-2 py-1 text-left font-semibold sm:w-24 sm:px-3">Date</th>
                        {columns.map(({ key, label, arabic }) => (
                            <th key={key} scope="col" className="px-1 py-1 font-semibold">
                                <bdi lang="ar" dir="rtl" className="block sm:inline">{arabic}</bdi>{' '}
                                <span className="inline-block">({label})</span>
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {week.days.map((day) => {
                        const hasEntries = columns.some(({ key }) => day[key].length > 0)
                        const fullDate = formatDate(day.date)
                        const shortDate = (
                            <>
                                <span className="font-bold text-slate-900">{Number(day.date.slice(-2))}</span>{' '}
                                <span className="text-[10px] font-normal text-slate-500 sm:text-xs">{day.day}</span>
                            </>
                        )

                        return (
                            <tr key={day.date} className={`h-9 ${hasEntries ? 'bg-emerald-50/35' : day.day === 'Fri' ? 'bg-amber-50/40' : ''}`}>
                                <th scope="row" className="px-1 py-0.5 text-left sm:px-3">
                                    {day.recorded_by?.length ? (
                                        <Popover>
                                            <PopoverTrigger asChild>
                                                <button type="button" aria-label={`View recorder for ${fullDate}`} className="min-h-8 rounded px-0.5 text-left underline decoration-slate-400 decoration-dotted underline-offset-2 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600">
                                                    {shortDate}
                                                </button>
                                            </PopoverTrigger>
                                            <PopoverContent align="start" className="w-48 max-w-[calc(100vw-2rem)] p-3 text-sm">
                                                <p className="font-semibold">Recorded by</p>
                                                <p className="mt-1 wrap-anywhere text-slate-600">{day.recorded_by.join(', ')}</p>
                                            </PopoverContent>
                                        </Popover>
                                    ) : (
                                        <time dateTime={day.date} title={fullDate} className="px-0.5">{shortDate}</time>
                                    )}
                                </th>
                                {columns.map(({ key, label, tone }) => {
                                    const entries = day[key]
                                    const remaining = entries.length - visibleEntryCount
                                    return (
                                        <td key={key} className="px-1 py-1">
                                            {entries.length ? (
                                                <div className="flex flex-wrap items-center justify-center gap-0.5">
                                                    <HifzEntryChips entries={entries.slice(0, visibleEntryCount)} tone={tone} />
                                                    {remaining > 0 && (
                                                        <Popover>
                                                            <PopoverTrigger asChild>
                                                                <button type="button" aria-label={`Show ${remaining} more ${label.toLowerCase()} entries for ${fullDate}`} className="min-h-6 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600">
                                                                    +{remaining}
                                                                </button>
                                                            </PopoverTrigger>
                                                            <PopoverContent className="w-64 max-w-[calc(100vw-2rem)] p-3">
                                                                <p className="mb-2 text-xs font-semibold text-slate-700">{label} · {fullDate}</p>
                                                                <div className="flex max-h-48 flex-wrap items-start gap-1 overflow-y-auto">
                                                                    <HifzEntryChips entries={entries} tone={tone} />
                                                                </div>
                                                            </PopoverContent>
                                                        </Popover>
                                                    )}
                                                </div>
                                            ) : <span className="text-slate-400">–</span>}
                                        </td>
                                    )
                                })}
                            </tr>
                        )
                    })}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-100/80 text-[10px] font-semibold sm:text-xs">
                    <tr className="h-9">
                        <th scope="row" className="px-1 py-1 text-left text-slate-600 sm:px-3">Summary</th>
                        {columns.map(({ key, tone, total }) => (
                            <td key={key} className="px-1 py-1">
                                <span className={`inline-block rounded px-1 ${HIFZ_TONES[tone]}`}>{total(week.summary)}</span>
                            </td>
                        ))}
                    </tr>
                </tfoot>
            </table>
        </section>
    )
}

function HifzPanel({ report, monthlyReports }: {
    report?: HifzReport
    monthlyReports: MonthlyReport[]
}) {
    const [rangeFilter, setRangeFilter] = useState<HifzRangeFilter>('this_month')
    const isHafiz = report?.is_hafiz ?? false
    const visibleWeeks = report?.weekly ?? []
    const activeSummary = report?.summary
    const grade = hifzGradeText(report)
    const revisionDays = visibleWeeks.flatMap(week => week.days)
        .filter(day => day.new_revision.length || day.old_revision.length).length
    const totalRevised = Number(((activeSummary?.new_revision ?? 0) + (activeSummary?.old_revision ?? 0)).toFixed(2))

    const RANGE_OPTS: { key: HifzRangeFilter; label: string }[] = [
        { key: 'this_month', label: 'Month' },
        { key: 'year_summary', label: 'Year Summary' },
    ]

    return (
        <div className="min-w-0 space-y-4 sm:space-y-5">
            {/* ── Filter bar ── */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm" role="group" aria-label="Hifz report period">
                    {RANGE_OPTS.map(opt => (
                        <button
                            type="button"
                            key={opt.key}
                            onClick={() => setRangeFilter(opt.key)}
                            aria-pressed={rangeFilter === opt.key}
                            className={`min-h-9 rounded-lg px-2.5 py-1.5 text-center text-xs font-semibold transition-colors ${
                                rangeFilter === opt.key
                                    ? 'bg-indigo-600 text-white shadow'
                                    : 'text-slate-500 hover:bg-slate-100'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
                {isHafiz && (
                    <span className="self-start rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700 sm:self-auto">
                        ✦ Hafiz
                    </span>
                )}
            </div>

            {/* ── Year Summary view ── */}
            {rangeFilter === 'year_summary' ? (
                <Card className="min-w-0 gap-4 rounded-xl border-slate-200 py-4 sm:py-6">
                    <CardHeader className="px-3 sm:px-6">
                        <CardTitle className="text-base">Year Summary</CardTitle>
                        <p className="text-xs text-slate-500">Available monthly hifz data</p>
                    </CardHeader>
                    <CardContent className="px-3 sm:px-6">
                        {monthlyReports.length ? (
                            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Year summary table">
                                <table className="min-w-[600px] w-full text-sm">
                                    <thead>
                                        <tr className="border-b text-left text-xs uppercase text-slate-500">
                                            <th className="px-3 py-2">Month</th>
                                            {isHafiz ? (
                                                <>
                                                    <th className="px-3 py-2 text-right">New Rev (juz)</th>
                                                    <th className="px-3 py-2 text-right">Old Rev (juz)</th>
                                                </>
                                            ) : (
                                                <>
                                                    <th className="px-3 py-2 text-right">New (pages)</th>
                                                    <th className="px-3 py-2 text-right">Recent (pages)</th>
                                                    <th className="px-3 py-2 text-right">Juz Rev</th>
                                                </>
                                            )}
                                            <th className="px-3 py-2 text-right">Attendance</th>
                                            <th className="px-3 py-2 text-right">Grade</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {monthlyReports.map((r) => (
                                            <tr key={r.report_month} className="border-b last:border-0 hover:bg-slate-50">
                                                <td className="px-3 py-2.5 font-semibold">{formatMonth(r.report_month)}</td>
                                                {isHafiz ? (
                                                    <>
                                                        <td className="px-3 py-2.5 text-right">{r.juz_revision ?? "-"}</td>
                                                        <td className="px-3 py-2.5 text-right">{r.recent_pages ?? "-"}</td>
                                                    </>
                                                ) : (
                                                    <>
                                                        <td className="px-3 py-2.5 text-right text-indigo-700 font-medium">{r.hifz_pages ?? "-"}</td>
                                                        <td className="px-3 py-2.5 text-right">{r.recent_pages ?? "-"}</td>
                                                        <td className="px-3 py-2.5 text-right">{r.juz_revision ?? "-"}</td>
                                                    </>
                                                )}
                                                <td className="px-3 py-2.5 text-right">{r.attendance ?? "-"}</td>
                                                <td className="px-3 py-2.5 text-right font-bold">{r.grade ?? "-"}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <p className="py-8 text-center text-sm text-slate-500">No historical report data available.</p>
                        )}
                    </CardContent>
                </Card>
            ) : (
                <>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {isHafiz ? (
                            <>
                                <HifzStat label="New revision" value={valueText(activeSummary?.new_revision, " juz")} tone="blue" />
                                <HifzStat label="Old revision" value={valueText(activeSummary?.old_revision, " juz")} tone="orange" />
                                <HifzStat label="Revision days" value={String(revisionDays)} tone="emerald" detail={`${totalRevised} juz revised`} />
                            </>
                        ) : (
                            <>
                                <HifzStat label="New Hifz" value={valueText(activeSummary?.new_pages, " pages")} tone="blue" />
                                <HifzStat label="Recent revision" value={valueText(activeSummary?.recent_pages, " pages")} tone="orange" detail={valueText(activeSummary?.recent_days, " days")} />
                                <HifzStat label="Juz revised" value={valueText(activeSummary?.juz_revision, " juz")} tone="emerald" />
                            </>
                        )}
                        <HifzStat label="Juz completed" value={valueText(report?.summary.completed_juz, " / 30")} tone="violet" />
                    </div>

                    {report && (
                        <div className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-sm ${grade === 'O' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-indigo-100 bg-indigo-50/70 text-indigo-800'}`}>
                            <span className="text-xs font-semibold">Monthly Grade</span>
                            <strong>{grade === 'O' ? '★ O' : grade}</strong>
                            {report.grade_visible === false ? (
                                <span className="text-xs text-slate-600">{hifzGradeDetail(report)}</span>
                            ) : report.summary.percentage != null && (
                                <span className="text-xs text-slate-600">{report.summary.points?.totalPoints ?? report.summary.percentage} points · +{report.summary.points?.bonusPoints ?? 0} bonus</span>
                            )}
                            {grade === 'O' && <span className="text-xs font-semibold">Outstanding performance</span>}
                        </div>
                    )}

                    <section className="min-w-0 space-y-2.5" aria-label="Weekly Hifz report">
                        <h2 className="text-xs font-bold text-slate-600">Weekly Hifz Report</h2>
                        {visibleWeeks.length ? (
                            <div className="space-y-3">
                                {visibleWeeks.map((week) => (
                                    <HifzWeekCard key={week.week} week={week} columns={isHafiz ? HAFIZ_WEEK_COLUMNS : HIFZ_WEEK_COLUMNS} />
                                ))}
                            </div>
                        ) : (
                            <div className="rounded-xl border border-dashed border-slate-200 px-3 py-8 text-center text-sm text-slate-500">
                                No hifz report data for the selected period.
                            </div>
                        )}
                    </section>

                </>
            )}
        </div>
    )
}

function HifzStat({ label, value, tone, detail }: {
    label: string
    value: string
    tone: HifzWeekColumn['tone']
    detail?: string
}) {
    return (
        <div className={`min-w-0 rounded-xl border px-3 py-2 ${HIFZ_TONES[tone]}`}>
            <p className="text-xs font-semibold">{label}</p>
            <p className="mt-0.5 text-lg leading-tight font-bold tabular-nums sm:text-xl">{value}</p>
            {detail && <p className="text-[11px] leading-tight">{detail}</p>}
        </div>
    )
}

function FinancePanel({ finance }: { finance: ParentFinanceDetail }) {
    const s = finance.summary
    const fmtInr = (val: number) => `₹${Number(val || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-rose-100 bg-rose-50/80 p-4">
                    <p className="text-xs font-bold uppercase text-rose-600">Total Due</p>
                    <p className="mt-1 text-2xl font-black text-rose-900">{fmtInr(s.total_due)}</p>
                </div>
                <div className="rounded-2xl border border-amber-100 bg-amber-50/80 p-4">
                    <p className="text-xs font-bold uppercase text-amber-700">Overdue</p>
                    <p className="mt-1 text-2xl font-black text-amber-900">{fmtInr(s.overdue)}</p>
                </div>
                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/80 p-4">
                    <p className="text-xs font-bold uppercase text-emerald-700">Total Paid</p>
                    <p className="mt-1 text-2xl font-black text-emerald-900">{fmtInr(s.total_paid)}</p>
                </div>
                <div className="rounded-2xl border border-blue-100 bg-blue-50/80 p-4">
                    <p className="text-xs font-bold uppercase text-blue-700">Advance Credit</p>
                    <p className="mt-1 text-2xl font-black text-blue-900">{fmtInr(s.credit_balance)}</p>
                </div>
            </div>

            {s.total_due > 0 && Boolean(finance.payment_accounts?.length) && (
                <Card className="rounded-2xl border-emerald-200 bg-emerald-50/60">
                    <CardHeader className="px-4 pb-2 pt-4">
                        <CardTitle className="text-sm font-black text-emerald-950">Fee Payment Accounts</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 px-4 pb-4 text-xs sm:text-sm">
                        {finance.payment_accounts!.map(acc => (
                            <div key={acc.id} className="rounded-xl border border-emerald-200 bg-white px-3 py-2">
                                <p className="font-bold text-slate-900">{acc.account_holder} ({acc.account_type.toUpperCase()})</p>
                                {acc.details && <p className="mt-0.5 text-slate-600">{acc.details}</p>}
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}

            <Card className="rounded-2xl border-slate-200">
                <CardHeader className="px-4 pb-2 pt-4 sm:px-6">
                    <CardTitle className="text-base">Fee Items ({finance.obligations.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 px-4 pb-4 sm:px-6">
                    {!finance.obligations.length ? (
                        <p className="py-6 text-center text-sm text-slate-500">No fee items recorded yet.</p>
                    ) : finance.obligations.map(item => (
                        <div key={item.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-sm">
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="font-bold text-slate-900">{item.description}</p>
                                    {item.type === "opening_balance" && <Badge variant="outline" className="border-amber-200 bg-amber-50 text-[10px] text-amber-800">OPENING BALANCE</Badge>}
                                    {item.is_waived ? <Badge variant="outline" className="border-slate-200 text-[10px] text-slate-600">WAIVED</Badge>
                                        : item.is_overdue ? <Badge variant="destructive" className="text-[10px]">OVERDUE</Badge>
                                            : item.balance <= 0 ? <Badge className="bg-emerald-100 text-[10px] text-emerald-700 hover:bg-emerald-100">PAID</Badge>
                                                : item.paid_amount > 0 ? <Badge className="bg-amber-100 text-[10px] text-amber-800 hover:bg-amber-100">PARTIAL</Badge>
                                                    : <Badge variant="outline" className="text-[10px]">DUE</Badge>}
                                </div>
                                <p className="mt-0.5 text-xs text-slate-500">
                                    {item.month ? `Month: ${formatMonth(item.month)} · ` : ""}
                                    {item.due_date ? `Due: ${formatDate(item.due_date)}` : ""}
                                </p>
                            </div>
                            <div className="shrink-0 text-right">
                                <p className={`font-black ${item.balance > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                                    {item.balance > 0 ? fmtInr(item.balance) : fmtInr(item.amount)}
                                </p>
                                {item.paid_amount > 0 && item.balance > 0 && (
                                    <p className="text-[11px] text-emerald-700">Paid {fmtInr(item.paid_amount)} of {fmtInr(item.amount)}</p>
                                )}
                            </div>
                        </div>
                    ))}
                </CardContent>
            </Card>

            <Card className="rounded-2xl border-slate-200">
                <CardHeader className="px-4 pb-2 pt-4 sm:px-6">
                    <CardTitle className="text-base">Payment Receipts ({finance.payments.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 px-4 pb-4 sm:px-6">
                    {!finance.payments.length ? (
                        <p className="py-6 text-center text-sm text-slate-500">No payments recorded yet.</p>
                    ) : finance.payments.map(payment => (
                        <div key={payment.id} className="rounded-xl border border-slate-100 bg-white p-3 text-sm">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <p className="font-bold uppercase text-slate-900">
                                        {payment.method === "cash" ? "BY HAND (CASH)" : payment.method}
                                        {payment.receipt_number ? ` · #${payment.receipt_number}` : ""}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        {formatDate(payment.date)}{payment.account_name ? ` · ${payment.account_name}` : ""}
                                    </p>
                                    {(payment.fee_receipt_number || payment.written_receipt_number) && (
                                        <p className="mt-0.5 text-xs font-semibold text-amber-800">
                                            {payment.fee_receipt_number && payment.fee_receipt_book_number
                                                ? `Fee Receipt #${payment.fee_receipt_number} · Book #${payment.fee_receipt_book_number}`
                                                : `Fee Receipt Book: ${payment.written_receipt_number}`}
                                        </p>
                                    )}
                                    {Boolean(payment.splits?.length) && (
                                        <div className="mt-1 flex flex-wrap gap-1.5">
                                            {payment.splits!.map((sp, sIdx) => (
                                                <span key={sp.id || sIdx} className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                                    {sp.method === "cash" ? "By hand" : `${sp.method.toUpperCase()}${sp.account_name ? ` (${sp.account_name})` : ""}`}: {fmtInr(sp.amount)}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <p className="font-black text-emerald-700">{fmtInr(payment.amount)}</p>
                            </div>
                            {Boolean(payment.allocations?.length) && (
                                <div className="mt-2 space-y-0.5 border-t border-slate-100 pt-2 text-xs text-slate-600">
                                    {payment.allocations!.map((a, idx) => (
                                        <div key={a.id || idx} className="flex justify-between gap-2">
                                            <span className="truncate">{a.description || "Fee item"}</span>
                                            <span className="font-semibold text-slate-800">{fmtInr(a.amount)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {Number(payment.unapplied_amount || 0) > 0 && (
                                <p className="mt-1.5 text-xs font-semibold text-blue-700">Advance credit stored: {fmtInr(Number(payment.unapplied_amount))}</p>
                            )}
                            {Number(payment.refunded_amount || 0) > 0 && (
                                <p className="mt-1 text-xs font-semibold text-amber-700">Refunded: {fmtInr(Number(payment.refunded_amount))}</p>
                            )}
                            {payment.notes && <p className="mt-1 text-xs text-slate-500">{payment.notes}</p>}
                        </div>
                    ))}
                </CardContent>
            </Card>
        </div>
    )
}

function ExamsPanel({ exams }: { exams: ExamReport[] }) {
    return (
        <Card className="rounded-lg border-slate-200">
            <CardHeader className="px-3 pb-3 sm:px-6">
                <CardTitle className="text-base">Exam Marks</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 px-3 sm:px-6">
                {exams.length ? exams.map((exam) => (
                    <div key={exam.id} className="overflow-hidden rounded-lg border border-slate-200">
                        <div className="flex flex-col gap-2 bg-slate-950 px-4 py-3 text-white md:flex-row md:items-center md:justify-between">
                            <div>
                                <p className="font-black">{exam.title}</p>
                                <p className="text-xs text-slate-300">{exam.department || exam.type || "Exam"} - {formatDate(exam.start_date)}</p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Badge className="bg-white text-slate-950 hover:bg-white">{exam.total_obtained}/{exam.total_max}</Badge>
                                <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">{exam.percentage}%</Badge>
                                <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">{exam.grade}</Badge>
                            </div>
                        </div>
                        <table className="w-full table-fixed text-center text-xs tabular-nums sm:text-sm">
                            <thead>
                                <tr className="bg-slate-50 text-[10px] uppercase text-slate-500 sm:text-xs">
                                    <th scope="col" className="px-2 py-2 text-left sm:px-3">Subject</th>
                                    <th scope="col" className="w-12 px-1 py-2 sm:w-16">Marks</th>
                                    <th scope="col" className="w-11 px-1 py-2 sm:w-14">Max</th>
                                    <th scope="col" className="w-14 px-1 py-2 sm:w-20">Percent</th>
                                </tr>
                            </thead>
                            <tbody>
                                {exam.subjects.map((subject) => (
                                    <tr key={subject.subject_id} className="border-t">
                                        <th scope="row" className="wrap-anywhere px-2 py-2 text-left font-bold sm:px-3">{subject.subject}</th>
                                        <td className="px-1 py-2">{subject.marks_obtained}</td>
                                        <td className="px-1 py-2">{subject.max_marks}</td>
                                        <td className="px-1 py-2 font-black">{subject.percentage}%</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )) : (
                    <p className="py-8 text-center text-sm text-slate-500">No exam marks found.</p>
                )}
            </CardContent>
        </Card>
    )
}

function ReportPanel({ data, attendancePercent, totalClasses, isHafiz }: {
    data: ParentDashboardData
    attendancePercent: number
    totalClasses: number
    isHafiz: boolean
}) {
    const hifz = data.hifz_report?.summary
    const latestExam = data.exams[0]

    return (
        <section className="report-page overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="bg-[#17255f] p-4 text-white sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h2 className="text-2xl font-black tracking-normal text-yellow-300">Ma&apos;din Ribathul Quran</h2>
                        <p className="mt-1 text-lg font-bold">Parent Progress Report</p>
                    </div>
                    <p className="text-sm text-blue-100">Report month · {formatMonth(data.period.month)}</p>
                </div>
            </div>

            <div className="space-y-4 p-3 sm:space-y-6 sm:p-6">
                <div className="grid gap-3 sm:grid-cols-2">
                    <ReportField label="Name of Student" value={data.student.name} />
                    <ReportField label="Admission No." value={data.student.adm_no} />
                    <ReportField label="Standard" value={data.student.hifz_standard || data.student.standard || "-"} />
                    <ReportField label="Hifz Mentor" value={data.student.hifz_mentor || "Unassigned"} />
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                    <ReportBox label="Attendance" value={`${attendancePercent}%`} detail={`${data.attendance?.attendedClasses || 0}/${totalClasses} attended`} />
                    <ReportBox label="Hifz Grade" value={hifzGradeText(data.hifz_report)} detail={hifzGradeDetail(data.hifz_report)} />
                    <ReportBox label="Exam" value={latestExam ? `${latestExam.percentage}%` : "-"} detail={latestExam?.title || "No marks"} />
                </div>

                <div>
                    <table className="w-full table-fixed border text-xs sm:text-sm">
                        <thead>
                            <tr className="bg-[#17255f] text-left text-white">
                                <th scope="col" className="w-[34%] px-2 py-2 sm:px-3">Area</th>
                                <th scope="col" className="w-[24%] px-2 py-2 sm:px-3">Result</th>
                                <th scope="col" className="px-2 py-2 sm:px-3">Details</th>
                            </tr>
                        </thead>
                        <tbody>
                            <ReportRow area="Attendance" result={`${attendancePercent}%`} details={`${data.attendance?.attendedClasses || 0} attended, ${data.attendance?.notAttendedClasses || 0} not attended`} />
                            {isHafiz ? (
                                <>
                                    <ReportRow area="New revision" result={valueText(hifz?.new_revision, " juz")} details="Monthly total" />
                                    <ReportRow area="Old revision" result={valueText(hifz?.old_revision, " juz")} details="Monthly total" />
                                </>
                            ) : (
                                <>
                                    <ReportRow area="New verses" result={valueText(hifz?.new_pages, " pages")} details="Monthly total" />
                                    <ReportRow area="Recent revision" result={valueText(hifz?.recent_pages, " pages")} details={`${hifz?.recent_days || 0} days`} />
                                    <ReportRow area="Juz revision" result={valueText(hifz?.juz_revision, " juz")} details={`New ${hifz?.new_revision || 0}, Old ${hifz?.old_revision || 0}`} />
                                </>
                            )}
                            <ReportRow area="Exam marks" result={latestExam ? `${latestExam.total_obtained}/${latestExam.total_max}` : "-"} details={latestExam ? `${latestExam.title}, Grade ${latestExam.grade}` : "No exam marks"} />
                        </tbody>
                    </table>
                </div>
            </div>
        </section>
    )
}

function InfoTile({ icon: Icon, label, value }: {
    icon: LucideIcon
    label: string
    value: string
}) {
    return (
        <div className="min-w-0 rounded-[24px] border border-white/80 bg-white p-4 shadow-sm shadow-blue-100/60">
            <div className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-400">
                <Icon className="h-3.5 w-3.5" />
                {label}
            </div>
            <p className="truncate text-sm font-black text-slate-950">{value}</p>
        </div>
    )
}

function MetricCard({ icon: Icon, label, value, detail, tone }: {
    icon: LucideIcon
    label: string
    value: string
    detail: string
    tone: "sky" | "emerald" | "amber"
}) {
    const toneClass = {
        sky: "border-sky-100 bg-gradient-to-br from-sky-50 to-white text-sky-700",
        emerald: "border-emerald-100 bg-gradient-to-br from-emerald-50 to-white text-emerald-700",
        amber: "border-amber-100 bg-gradient-to-br from-amber-50 to-white text-amber-700",
    }[tone]

    return (
        <div className={`min-h-[132px] rounded-[26px] border p-5 shadow-sm shadow-blue-100/60 sm:min-h-[144px] ${toneClass}`}>
            <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 text-sm font-bold leading-tight">{label}</p>
                <Icon className="h-5 w-5 shrink-0" />
            </div>
            <p className="mt-4 break-words text-2xl font-black leading-none tracking-normal sm:text-3xl">{value}</p>
            <p className="mt-2 line-clamp-2 text-xs leading-snug opacity-80">{detail}</p>
        </div>
    )
}

function CountRow({ label, value }: { label: string; value: number }) {
    return (
        <div className="flex items-center justify-between rounded-2xl border border-slate-100 bg-white px-4 py-3 shadow-sm shadow-blue-50">
            <span className="text-sm font-medium text-slate-600">{label}</span>
            <span className="text-lg font-black text-slate-950">{value}</span>
        </div>
    )
}

function ReportField({ label, value }: { label: string; value: string }) {
    return (
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] overflow-hidden rounded border border-slate-300 text-sm">
            <div className="wrap-anywhere bg-[#17255f] px-2 py-2 font-bold text-white sm:px-3">{label}</div>
            <div className="wrap-anywhere px-2 py-2 sm:px-3">{value}</div>
        </div>
    )
}

function ReportBox({ label, value, detail }: { label: string; value: string; detail: string }) {
    return (
        <div className="rounded bg-blue-50 p-4">
            <p className="text-xs font-bold uppercase text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-black text-[#17255f]">{value}</p>
            <p className="mt-1 text-xs text-slate-600">{detail}</p>
        </div>
    )
}

function ReportRow({ area, result, details }: { area: string; result: string; details: string }) {
    return (
        <tr className="border-t">
            <th scope="row" className="wrap-anywhere px-2 py-2 text-left font-bold sm:px-3">{area}</th>
            <td className="wrap-anywhere px-2 py-2 sm:px-3">{result}</td>
            <td className="wrap-anywhere px-2 py-2 text-slate-600 sm:px-3">{details}</td>
        </tr>
    )
}

const printStyles = `
    .parent-home-card {
        background: linear-gradient(125deg, #351718 0%, #562522 42%, #7d3e2d 74%, #2c1518 100%);
        background-size: 170% 170%;
        background-position: 68% 50%;
        animation: parent-home-arrival 1.2s ease-out both;
    }
    @keyframes parent-home-arrival {
        from { background-position: 0% 45%; }
        to { background-position: 68% 50%; }
    }
    @media (prefers-reduced-motion: reduce) {
        .parent-home-card { animation: none; }
    }
    .print-only {
        display: none;
    }

    .tab-scroll {
        scrollbar-width: none;
        -ms-overflow-style: none;
    }

    .tab-scroll::-webkit-scrollbar {
        display: none;
    }

    @media print {
        body {
            background: white !important;
        }

        .no-print {
            display: none !important;
        }

        .print-only {
            display: block !important;
        }

        .parent-portal {
            background: white !important;
            padding: 0 !important;
        }

        .parent-shell {
            max-width: none !important;
            padding-bottom: 0 !important;
        }

        .report-root {
            box-shadow: none !important;
            border: 0 !important;
            margin-bottom: 12px !important;
        }

        .report-page {
            box-shadow: none !important;
            border: 1px solid #cbd5e1 !important;
            break-inside: avoid;
        }

        @page {
            size: A4;
            margin: 14mm;
        }
    }
`
