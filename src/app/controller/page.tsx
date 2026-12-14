"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import {
    CalendarCheck,
    ChevronRight,
    GraduationCap,
    Layers3,
    Loader2,
    ShieldCheck,
    Users,
} from "lucide-react"
import { cachedGet } from "@/lib/api-cache"
import { useControllerIdentity } from "@/components/controller/ControllerShell"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

type AcademicYear = { id: string; name: string; is_current?: boolean }
type ExamSummary = { id: string; title: string; start_date: string; is_active: boolean }
type AttendanceGroup = {
    id: string
    department: string
    standard: string
    division: string
    mentor_name?: string | null
    student_count: number
}
type ScheduleOverview = {
    id: string
    name?: string | null
    class_type?: string | null
    day_of_week?: number | string | null
    start_time?: string | null
    end_time?: string | null
    effective_from?: string | null
    effective_until?: string | null
    mentor_name?: string | null
    attendance_groups?: Array<{ id: string; standard?: string | null; division?: string | null; student_count?: number | null }>
}

function todayDateKey() {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}

function formatSessionTime(value?: string | null) {
    if (!value) return ""
    const [h, m = "00"] = String(value).split(":")
    const hourNum = Number.parseInt(h, 10)
    if (!Number.isFinite(hourNum)) return String(value)
    const ampm = hourNum >= 12 ? "PM" : "AM"
    const displayHour = hourNum % 12 || 12
    return `${String(displayHour).padStart(2, "0")}:${m} ${ampm}`
}

export default function ControllerDashboardPage() {
    const identity = useControllerIdentity()
    const [loading, setLoading] = useState(true)
    const [yearName, setYearName] = useState("")
    const [rosters, setRosters] = useState<AttendanceGroup[]>([])
    const [todayScheduleList, setTodayScheduleList] = useState<ScheduleOverview[]>([])
    const [exams, setExams] = useState<ExamSummary[]>([])
    const [studentTotal, setStudentTotal] = useState(0)
    const [todayMarks, setTodayMarks] = useState({ present: 0, absent: 0, late: 0, total: 0 })
    const [todaySessions, setTodaySessions] = useState({ total: 0, completed: 0, pending: 0, cancelled: 0 })

    useEffect(() => {
        let active = true
        async function loadOverview() {
            try {
                const today = todayDateKey()
                const yearsRes = await cachedGet("/classes/academic-years", undefined, 5 * 60_000)
                const years: AcademicYear[] = yearsRes.data?.data || []
                const currentYear = years.find(y => y.is_current) || years[0]
                if (!active) return
                setYearName(currentYear?.name || "")

                const [groupsRes, schedRes, statsRes, dashRes, examsRes, studentsRes] = await Promise.all([
                    currentYear?.id
                        ? cachedGet("/academic-placements/attendance-groups", { academic_year_id: currentYear.id }, 60_000)
                        : Promise.resolve({ data: { data: [] } }),
                    currentYear?.id
                        ? cachedGet("/attendance/schedules-for-date", { date: today, academic_year_id: currentYear.id }, 30_000)
                        : cachedGet("/attendance/schedules-for-date", { date: today }, 30_000),
                    cachedGet("/attendance/daily-stats", { start_date: today, end_date: today }, 30_000),
                    cachedGet("/attendance/dashboard", { start_date: today, end_date: today, ...(currentYear?.id ? { academic_year_id: currentYear.id } : {}) }, 30_000),
                    cachedGet("/exams", { department: "School" }, 60_000),
                    cachedGet("/students", { light: "true", status: "active", limit: 1, offset: 0, count: "true" }, 60_000),
                ])

                if (!active) return
                const schoolRosters = (groupsRes.data?.data || []).filter(
                    (g: AttendanceGroup) => String(g.department || "").toLowerCase() === "school",
                )
                const dow = new Date().getDay()
                const todaySchoolSchedules = ((schedRes.data?.data || []) as ScheduleOverview[])
                    .filter(s => String(s.class_type || "").toLowerCase() === "school" && Number(s.day_of_week) === dow)
                    .sort((a, b) => String(a.start_time || "").localeCompare(String(b.start_time || "")))
                type CancellationRow = { schedule_id: string; date?: string | null; cancelled_standards?: string[] | null; cancelled_students?: string[] | null }
                type GroupMarkRow = { schedule_id: string; group_id: string; date?: string | null; marked_count?: number }
                type MarkRow = { schedule_id: string; date?: string | null }
                const cancellations = (Array.isArray(dashRes.data?.cancellations) ? dashRes.data.cancellations : []) as CancellationRow[]
                const groupMarks = (Array.isArray(dashRes.data?.group_marks) ? dashRes.data.group_marks : []) as GroupMarkRow[]
                const marks = (Array.isArray(dashRes.data?.marks) ? dashRes.data.marks : []) as MarkRow[]

                let rosterCompleted = 0
                let rosterPending = 0
                let rosterCancelled = 0
                for (const sched of todaySchoolSchedules) {
                    const cancel = cancellations.find(c => c.schedule_id === sched.id && String(c.date || "").slice(0, 10) === today)
                    const cancelledStds = Array.isArray(cancel?.cancelled_standards)
                        ? cancel.cancelled_standards.map((x: string) => String(x).replace(/\s+Standard$/i, "").trim().toLowerCase())
                        : []
                    const isFullCancel = !!cancel && cancelledStds.length === 0 && (!Array.isArray(cancel?.cancelled_students) || cancel.cancelled_students.length === 0)
                    const linked = Array.isArray(sched.attendance_groups) ? sched.attendance_groups : []
                    const sessionMarked = marks.some(m => m.schedule_id === sched.id && String(m.date || "").slice(0, 10) === today)
                    if (linked.length > 0) {
                        for (const grp of linked) {
                            const grpStd = String(grp.standard || "").replace(/\s+Standard$/i, "").trim().toLowerCase()
                            if (isFullCancel || (cancelledStds.length > 0 && cancelledStds.includes(grpStd))) {
                                rosterCancelled += 1
                            } else {
                                const gm = groupMarks.find(g => g.schedule_id === sched.id && g.group_id === grp.id && String(g.date || "").slice(0, 10) === today)
                                if ((gm && Number(gm.marked_count) > 0) || (linked.length === 1 && sessionMarked)) {
                                    rosterCompleted += 1
                                } else {
                                    rosterPending += 1
                                }
                            }
                        }
                    } else if (isFullCancel) {
                        rosterCancelled += 1
                    } else if (sessionMarked) {
                        rosterCompleted += 1
                    } else {
                        rosterPending += 1
                    }
                }

                setRosters(schoolRosters)
                setTodayScheduleList(todaySchoolSchedules)
                setTodayMarks(statsRes.data?.students || { present: 0, absent: 0, late: 0, total: 0 })
                setTodaySessions(
                    todaySchoolSchedules.length > 0
                        ? { total: rosterCompleted + rosterPending + rosterCancelled, completed: rosterCompleted, pending: rosterPending, cancelled: rosterCancelled }
                        : (dashRes.data?.stats || { total: 0, completed: 0, pending: 0, cancelled: 0 }),
                )
                setExams(examsRes.data?.exams || [])
                setStudentTotal(Number(studentsRes.data?.pagination?.total || 0))
            } catch (error) {
                console.error("Failed to load School Controller overview", error)
            } finally {
                if (active) setLoading(false)
            }
        }
        void loadOverview()
        return () => {
            active = false
        }
    }, [])

    const activeExams = exams.filter(exam => exam.is_active)
    const rosterStudentsCount = rosters.reduce((sum, r) => sum + Number(r.student_count || 0), 0)

    if (loading) {
        return (
            <div className="flex min-h-[45vh] items-center justify-center gap-3 text-sm font-medium text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                Loading overview...
            </div>
        )
    }

    return (
        <div className="space-y-6">
            <header className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-700 via-teal-600 to-cyan-600 px-6 py-6 text-white shadow-sm">
                <div
                    className="pointer-events-none absolute inset-0 opacity-15"
                    style={{ backgroundImage: "linear-gradient(to right, rgba(255,255,255,.5) 1px, transparent 1px)", backgroundSize: "76px 100%" }}
                />
                <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <p className="text-xs font-bold uppercase tracking-widest text-emerald-100">
                            School Controller Portal {yearName ? `· ${yearName}` : ""}
                        </p>
                        <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
                            Assalamu Alaikum, {identity.name}
                        </h1>
                        <p className="mt-1 text-sm text-emerald-50">
                            Manage School attendance by roster or timetable, administer School examinations, and view basic student records.
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Button asChild className="bg-white font-bold text-emerald-800 hover:bg-emerald-50">
                            <Link href="/controller/attendance">
                                <CalendarCheck className="mr-2 h-4 w-4" />
                                Mark attendance
                            </Link>
                        </Button>
                        <Button asChild variant="outline" className="border-white/30 bg-white/10 font-bold text-white hover:bg-white/20 hover:text-white">
                            <Link href="/controller/exams">
                                <GraduationCap className="mr-2 h-4 w-4" />
                                School exams
                            </Link>
                        </Button>
                    </div>
                </div>
            </header>

            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="border-slate-200/80 shadow-sm">
                    <CardContent className="p-5">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">School rosters</p>
                        <p className="mt-1 text-3xl font-black text-slate-900 dark:text-white">{rosters.length}</p>
                        <p className="mt-1 text-xs font-medium text-slate-500">{rosterStudentsCount} students assigned across rosters</p>
                    </CardContent>
                </Card>

                <Card className="border-slate-200/80 shadow-sm">
                    <CardContent className="p-5">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Today&apos;s attendance</p>
                        <p className="mt-1 text-3xl font-black text-emerald-600">
                            {todayMarks.present + todayMarks.late}
                            <span className="text-base font-bold text-slate-400"> / {todayMarks.total}</span>
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">
                            {todaySessions.completed} marked · {todaySessions.pending} pending
                            {todaySessions.cancelled > 0 ? ` · ${todaySessions.cancelled} cancelled` : ""} today
                        </p>
                    </CardContent>
                </Card>

                <Card className="border-slate-200/80 shadow-sm">
                    <CardContent className="p-5">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">School exams</p>
                        <p className="mt-1 text-3xl font-black text-blue-600">{activeExams.length}</p>
                        <p className="mt-1 text-xs font-medium text-slate-500">{exams.length} total School examinations</p>
                    </CardContent>
                </Card>

                <Card className="border-slate-200/80 shadow-sm">
                    <CardContent className="p-5">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Active students</p>
                        <p className="mt-1 text-3xl font-black text-violet-600">{studentTotal}</p>
                        <p className="mt-1 text-xs font-medium text-slate-500">Basic academic directory only</p>
                    </CardContent>
                </Card>
            </section>

            <section className="grid gap-4 lg:grid-cols-2">
                <Card className="border-slate-200/80 shadow-sm">
                    <CardContent className="p-5">
                        <div className="mb-4 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                                    <Layers3 className="h-5 w-5" />
                                </span>
                                <div>
                                    <h2 className="text-base font-extrabold">
                                        {todayScheduleList.length > 0 ? "Today's School sessions" : "School division rosters"}
                                    </h2>
                                    <p className="text-xs text-slate-500">
                                        {todayScheduleList.length > 0
                                            ? "Scheduled sessions & linked rosters ready for marking"
                                            : "Ready for daily School attendance marking"}
                                    </p>
                                </div>
                            </div>
                            <Button asChild variant="ghost" size="sm">
                                <Link href="/controller/attendance">
                                    Open attendance
                                    <ChevronRight className="ml-1 h-4 w-4" />
                                </Link>
                            </Button>
                        </div>

                        {todayScheduleList.length > 0 ? (
                            <div className="space-y-2.5">
                                {todayScheduleList.map(sched => {
                                    const groups = Array.isArray(sched.attendance_groups) ? sched.attendance_groups : []
                                    const totalStudents = groups.reduce((sum, g) => sum + Number(g.student_count || 0), 0)
                                    return (
                                        <Link
                                            key={sched.id}
                                            href="/controller/attendance"
                                            className="flex flex-col gap-2 rounded-xl border border-slate-200/80 px-3.5 py-3 transition hover:border-emerald-300 hover:bg-emerald-50/40"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="truncate font-bold text-slate-900 dark:text-white">
                                                        {sched.name || "School Session"}
                                                    </p>
                                                    <p className="text-xs text-slate-500">
                                                        {formatSessionTime(sched.start_time)} – {formatSessionTime(sched.end_time)}
                                                        {sched.mentor_name ? ` · ${sched.mentor_name}` : ""}
                                                    </p>
                                                </div>
                                                <Badge variant="secondary" className="shrink-0">
                                                    {groups.length || 1} roster{groups.length === 1 ? "" : "s"} · {totalStudents} students
                                                </Badge>
                                            </div>
                                            {groups.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5">
                                                    {groups.map(g => (
                                                        <span
                                                            key={g.id}
                                                            className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                                                        >
                                                            {g.standard}{g.division && g.division !== "__none" ? `-${g.division}` : ""}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </Link>
                                    )
                                })}
                            </div>
                        ) : rosters.length === 0 ? (
                            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">
                                No School rosters configured yet.{" "}
                                <Link href="/controller/rosters" className="font-semibold text-emerald-700 underline">
                                    Set up School rosters
                                </Link>
                            </div>
                        ) : (
                            <div className="grid gap-2.5 sm:grid-cols-2">
                                {rosters.slice(0, 6).map(roster => (
                                    <Link
                                        key={roster.id}
                                        href="/controller/attendance"
                                        className="flex items-center justify-between rounded-xl border border-slate-200/80 px-3.5 py-3 transition hover:border-emerald-300 hover:bg-emerald-50/40"
                                    >
                                        <div className="min-w-0">
                                            <p className="truncate font-bold text-slate-900 dark:text-white">
                                                {roster.standard} {roster.division === "__none" ? "(No division)" : `- ${roster.division}`}
                                            </p>
                                            <p className="truncate text-xs text-slate-500">
                                                {roster.mentor_name || "No assigned mentor"}
                                            </p>
                                        </div>
                                        <Badge variant="secondary" className="ml-2 shrink-0">
                                            {roster.student_count} students
                                        </Badge>
                                    </Link>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card className="border-slate-200/80 shadow-sm">
                    <CardContent className="p-5">
                        <div className="mb-4 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                                    <GraduationCap className="h-5 w-5" />
                                </span>
                                <div>
                                    <h2 className="text-base font-extrabold">School examinations</h2>
                                    <p className="text-xs text-slate-500">Active and recent School exams</p>
                                </div>
                            </div>
                            <Button asChild variant="ghost" size="sm">
                                <Link href="/controller/exams">
                                    Manage exams
                                    <ChevronRight className="ml-1 h-4 w-4" />
                                </Link>
                            </Button>
                        </div>

                        {exams.length === 0 ? (
                            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">
                                No School exams created yet.{" "}
                                <Link href="/controller/exams/create" className="font-semibold text-blue-700 underline">
                                    Create School exam
                                </Link>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {exams.slice(0, 4).map(exam => (
                                    <Link
                                        key={exam.id}
                                        href={`/controller/exams/${exam.id}`}
                                        className="flex items-center justify-between rounded-xl border border-slate-200/80 px-3.5 py-3 transition hover:border-blue-300 hover:bg-blue-50/40"
                                    >
                                        <div className="min-w-0">
                                            <p className="truncate font-bold text-slate-900 dark:text-white">{exam.title}</p>
                                            <p className="text-xs text-slate-500">
                                                Starts {new Date(exam.start_date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                                            </p>
                                        </div>
                                        <Badge className={exam.is_active ? "bg-emerald-600" : "bg-slate-400"}>
                                            {exam.is_active ? "Active" : "Completed"}
                                        </Badge>
                                    </Link>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                        Scope boundary active: access is limited strictly to School Attendance, School Rosters, School Exams, and Basic Student Information (no contact numbers, parent info, Hifz/Madrasa logs, leaves, or finance).
                    </span>
                </div>
                <Button asChild variant="outline" size="sm">
                    <Link href="/controller/students">
                        <Users className="mr-1.5 h-3.5 w-3.5" />
                        View basic student list
                    </Link>
                </Button>
            </div>
        </div>
    )
}
