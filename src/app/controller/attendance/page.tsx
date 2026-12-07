"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
    AlertCircle,
    Calendar,
    Check,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Layers3,
    Loader2,
    Settings2,
    UserCheck,
    UserX,
    Users,
    X,
} from "lucide-react"
import api from "@/lib/api"
import { cachedGet, invalidateCache } from "@/lib/api-cache"
import { DepartmentAttendance } from "@/components/admin/department-attendance"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { resolveBackendUrl } from "@/lib/utils"

type AcademicYear = { id: string; name: string; is_current?: boolean }
type SchoolRoster = {
    id: string
    department: string
    standard: string
    division: string
    mentor_id?: string | null
    mentor_name?: string | null
    student_count: number
}
type AttendanceGroupLink = { id: string; standard?: string }
type ScheduleItem = {
    id: string
    class_type?: string | null
    day_of_week?: number | string | null
    effective_from?: string | null
    effective_until?: string | null
    attendance_groups?: AttendanceGroupLink[]
}
type AttendanceMarkRow = { schedule_id: string; date?: string | null }
type CancellationRow = { schedule_id: string; date?: string | null; cancelled_standards?: string[] }
type StudentApiRow = {
    adm_no: string
    name: string
    standard: string
    photo_url?: string | null
    attendance_status?: string | null
    is_outside?: boolean
}
type StudentSavedMarkRow = { student_id: string; status?: string | null }
type RosterStudent = {
    adm_no: string
    name: string
    standard: string
    photo_url?: string | null
    status: string
    is_on_leave?: boolean
    is_locked_outside?: boolean
}

function toLocalDateStr(d: Date) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function toAttendanceDateKey(value: unknown) {
    if (!value) return ""
    const raw = String(value)
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
    const parsed = new Date(raw)
    return Number.isNaN(parsed.getTime()) ? raw.slice(0, 10) : toLocalDateStr(parsed)
}

function normalizeStd(s: string) {
    return String(s || "").replace(/\s+Standard$/i, "").trim().toLowerCase()
}

function readErrorMessage(err: unknown, fallback: string) {
    const candidate = err as { response?: { data?: { error?: string } }; message?: string } | undefined
    return candidate?.response?.data?.error || candidate?.message || fallback
}

export default function ControllerAttendancePage() {
    const [tab, setTab] = useState<"rosters" | "sessions">("rosters")
    const [academicYears, setAcademicYears] = useState<AcademicYear[]>([])
    const [selectedYearId, setSelectedYearId] = useState("")
    const [viewDate, setViewDate] = useState<Date>(() => new Date())

    const [rosters, setRosters] = useState<SchoolRoster[]>([])
    const [schedules, setSchedules] = useState<ScheduleItem[]>([])
    const [marks, setMarks] = useState<AttendanceMarkRow[]>([])
    const [cancellations, setCancellations] = useState<CancellationRow[]>([])
    const [loading, setLoading] = useState(true)
    const [openingGroupId, setOpeningGroupId] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)

    const [modalState, setModalState] = useState<{
        schedule: ScheduleItem
        roster: SchoolRoster
        dateStr: string
        students: RosterStudent[]
    } | null>(null)

    const viewDateStr = toLocalDateStr(viewDate)
    const todayStr = toLocalDateStr(new Date())
    const isToday = viewDateStr === todayStr
    const diffDays = Math.round((new Date(todayStr + "T00:00:00").getTime() - new Date(viewDateStr + "T00:00:00").getTime()) / 86_400_000)

    useEffect(() => {
        cachedGet("/classes/academic-years", undefined, 5 * 60_000)
            .then(res => {
                const list: AcademicYear[] = res.data?.data || []
                setAcademicYears(list)
                const current = list.find(y => y.is_current) || list[0]
                if (current) setSelectedYearId(current.id)
            })
            .catch(err => console.error("Failed to load academic years", err))
    }, [])

    const loadRosterOverview = useCallback(async () => {
        if (!selectedYearId) return
        setLoading(true)
        try {
            const [groupsRes, schedRes, dashRes] = await Promise.all([
                cachedGet("/academic-placements/attendance-groups", { academic_year_id: selectedYearId }, 60_000),
                cachedGet("/attendance/schedules-for-date", { academic_year_id: selectedYearId, date: viewDateStr }, 30_000),
                cachedGet("/attendance/dashboard", { start_date: viewDateStr, end_date: viewDateStr, academic_year_id: selectedYearId }, 15_000),
            ])
            const schoolOnly = ((groupsRes.data?.data || []) as SchoolRoster[]).filter(
                g => String(g.department || "").toLowerCase() === "school",
            )
            setRosters(schoolOnly)
            setSchedules((schedRes.data?.data || []) as ScheduleItem[])
            setMarks((dashRes.data?.marks || []) as AttendanceMarkRow[])
            setCancellations((dashRes.data?.cancellations || []) as CancellationRow[])
        } catch (err) {
            console.error("Failed to load school rosters", err)
        } finally {
            setLoading(false)
        }
    }, [selectedYearId, viewDateStr])

    useEffect(() => {
        void loadRosterOverview()
    }, [loadRosterOverview])

    const rosterStatusMap = useMemo(() => {
        const dow = viewDate.getDay()
        const statusByGroupId = new Map<string, { state: "completed" | "cancelled" | "pending"; schedule: ScheduleItem | null }>()
        for (const roster of rosters) {
            const matchingSchedules = schedules.filter(sched => {
                if (String(sched.class_type || "").toLowerCase() !== "school") return false
                if (Number(sched.day_of_week) !== dow) return false
                const effFrom = sched.effective_from ? toAttendanceDateKey(sched.effective_from) : ""
                const effUntil = sched.effective_until ? toAttendanceDateKey(sched.effective_until) : null
                if (effFrom && viewDateStr < effFrom) return false
                if (effUntil && viewDateStr > effUntil) return false
                const linkedGroups = Array.isArray(sched.attendance_groups) ? sched.attendance_groups : []
                return linkedGroups.some(g => g.id === roster.id)
            })
            let state: "completed" | "cancelled" | "pending" = "pending"
            for (const sched of matchingSchedules) {
                const cancelled = cancellations.find(c => {
                    if (c.schedule_id !== sched.id) return false
                    return toAttendanceDateKey(c.date) === viewDateStr
                })
                const cancelledStds = Array.isArray(cancelled?.cancelled_standards) ? cancelled.cancelled_standards : []
                if (cancelled && (cancelledStds.length === 0 || cancelledStds.some(s => normalizeStd(s) === normalizeStd(roster.standard)))) {
                    state = "cancelled"
                    continue
                }
                const marked = marks.some(m => {
                    if (m.schedule_id !== sched.id) return false
                    return toAttendanceDateKey(m.date) === viewDateStr
                })
                if (marked) {
                    state = "completed"
                    break
                }
            }
            statusByGroupId.set(roster.id, { state, schedule: matchingSchedules[0] || null })
        }
        return statusByGroupId
    }, [rosters, schedules, marks, cancellations, viewDate, viewDateStr])

    async function openRosterModal(roster: SchoolRoster) {
        if (!selectedYearId) return
        setOpeningGroupId(roster.id)
        try {
            const sessionRes = await api.post("/attendance/school-roster-session", {
                group_id: roster.id,
                date: viewDateStr,
                academic_year_id: selectedYearId,
            })
            const schedule = sessionRes.data?.schedule as ScheduleItem | undefined
            if (!schedule?.id) throw new Error("Unable to initialize School roster session.")

            const mentorQuery = roster.mentor_id ? `&mentor_id=${roster.mentor_id}` : ""
            const studRes = await api.get(
                `/attendance/students?schedule_id=${schedule.id}&group_id=${roster.id}&date=${viewDateStr}${mentorQuery}&academic_year_id=${selectedYearId}`,
            )
            const savedMarks = new Map<string, string>(
                ((studRes.data?.marks || []) as StudentSavedMarkRow[]).map(m => [m.student_id, String(m.status || "").toLowerCase()]),
            )
            const rosterStudents: RosterStudent[] = ((studRes.data?.students || []) as StudentApiRow[]).map(st => {
                const locked = st.attendance_status === "on_leave"
                    ? "on_leave"
                    : (st.is_outside || st.attendance_status === "outside")
                    ? "outside"
                    : null
                const saved = savedMarks.get(st.adm_no)
                const initialStatus = locked || (["present", "absent", "late"].includes(saved || "") ? saved! : "present")
                return {
                    ...st,
                    status: initialStatus,
                    is_on_leave: locked === "on_leave",
                    is_locked_outside: locked !== null,
                }
            })
            setModalState({ schedule, roster, dateStr: viewDateStr, students: rosterStudents })
        } catch (err: unknown) {
            alert(readErrorMessage(err, "Could not open School roster attendance."))
        } finally {
            setOpeningGroupId(null)
        }
    }

    function toggleStatus(idx: number) {
        if (!modalState) return
        const student = modalState.students[idx]
        if (student.is_locked_outside) return
        const next = student.status === "present" ? "late" : student.status === "late" ? "absent" : "present"
        const updated = [...modalState.students]
        updated[idx] = { ...student, status: next }
        setModalState({ ...modalState, students: updated })
    }

    function markAllPresent() {
        if (!modalState) return
        setModalState({
            ...modalState,
            students: modalState.students.map(s => (s.is_locked_outside ? s : { ...s, status: "present" })),
        })
    }

    async function submitAttendance() {
        if (!modalState) return
        setSaving(true)
        try {
            const payload: {
                schedule_id: string
                date: string
                student_marks: Array<{ student_id: string; status: string }>
                on_behalf_of?: string
            } = {
                schedule_id: modalState.schedule.id,
                date: modalState.dateStr,
                student_marks: modalState.students.map(s => ({
                    student_id: s.adm_no,
                    status: s.is_on_leave ? "Leave" : s.is_locked_outside ? "Outside" : s.status,
                })),
            }
            if (modalState.roster.mentor_id) {
                payload.on_behalf_of = modalState.roster.mentor_id
            }
            const res = await api.post("/attendance/mark", payload)
            if (res.data?.success) {
                const savedScheduleId = modalState.schedule.id
                const savedDate = modalState.dateStr
                setMarks(current => [
                    ...current.filter(mark => !(mark.schedule_id === savedScheduleId && toAttendanceDateKey(mark.date) === savedDate)),
                    { schedule_id: savedScheduleId, date: savedDate },
                ])
                invalidateCache("/attendance/dashboard")
                invalidateCache("/attendance/schedules-for-date")
                setModalState(null)
                await loadRosterOverview()
            }
        } catch (err: unknown) {
            alert(readErrorMessage(err, "Failed to save School attendance."))
        } finally {
            setSaving(false)
        }
    }

    function shiftDate(days: number) {
        const next = new Date(viewDate)
        next.setDate(next.getDate() + days)
        const nextStr = toLocalDateStr(next)
        const diff = Math.round((new Date(todayStr + "T00:00:00").getTime() - new Date(nextStr + "T00:00:00").getTime()) / 86_400_000)
        if (diff >= 0 && diff <= 30) setViewDate(next)
    }

    return (
        <div className="space-y-6">
            <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-600">School department attendance</p>
                    <h1 className="mt-0.5 text-2xl font-extrabold text-slate-900 dark:text-white">School Attendance</h1>
                    <p className="mt-1 text-sm text-slate-500">
                        Mark attendance directly for School division rosters set up in Roster Setup, or review scheduled School timetable sessions.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    {academicYears.length > 0 && (
                        <select
                            aria-label="Academic year"
                            value={selectedYearId}
                            onChange={e => setSelectedYearId(e.target.value)}
                            className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                            {academicYears.map(y => (
                                <option key={y.id} value={y.id}>{y.name}</option>
                            ))}
                        </select>
                    )}
                    <Button asChild variant="outline">
                        <Link href="/controller/rosters">
                            <Settings2 className="mr-2 h-4 w-4" />
                            Manage School Rosters
                        </Link>
                    </Button>
                </div>
            </header>

            <div className="inline-flex rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800">
                <button
                    type="button"
                    onClick={() => setTab("rosters")}
                    className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
                        tab === "rosters" ? "bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-400" : "text-slate-600 dark:text-slate-300"
                    }`}
                >
                    <Layers3 className="h-4 w-4" />
                    Mark by School Roster
                    <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        {rosters.length}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => setTab("sessions")}
                    className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
                        tab === "sessions" ? "bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-400" : "text-slate-600 dark:text-slate-300"
                    }`}
                >
                    <Calendar className="h-4 w-4" />
                    Timetable Sessions
                </button>
            </div>

            {tab === "rosters" ? (
                <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                        <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Attendance Date (past 30 days)</p>
                            <p className="mt-0.5 text-base font-bold text-slate-800 dark:text-white">
                                {isToday ? "Today" : viewDate.toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "short", year: "numeric" })}
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => shiftDate(-1)}
                                disabled={diffDays >= 30}
                                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </button>
                            <input
                                type="date"
                                value={viewDateStr}
                                max={todayStr}
                                min={(() => {
                                    const minDate = new Date()
                                    minDate.setDate(minDate.getDate() - 30)
                                    return toLocalDateStr(minDate)
                                })()}
                                onChange={e => {
                                    if (e.target.value) setViewDate(new Date(e.target.value + "T00:00:00"))
                                }}
                                className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold dark:border-slate-700 dark:bg-slate-800"
                            />
                            <button
                                type="button"
                                onClick={() => shiftDate(1)}
                                disabled={diffDays <= 0}
                                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </button>
                            {!isToday && (
                                <Button variant="ghost" size="sm" onClick={() => setViewDate(new Date())}>
                                    Today
                                </Button>
                            )}
                        </div>
                    </div>

                    {loading ? (
                        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>
                    ) : rosters.length === 0 ? (
                        <div className="rounded-xl border border-dashed bg-white px-6 py-16 text-center dark:bg-slate-900">
                            <Layers3 className="mx-auto h-10 w-10 text-slate-300" />
                            <h2 className="mt-3 text-base font-bold text-slate-800 dark:text-white">No School rosters configured</h2>
                            <p className="mt-1 text-sm text-slate-500">
                                Create School division rosters in Roster Setup first so students appear here for attendance.
                            </p>
                            <Button asChild className="mt-5 bg-emerald-600 hover:bg-emerald-700">
                                <Link href="/controller/rosters">Go to School Roster Setup</Link>
                            </Button>
                        </div>
                    ) : (
                        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                            {rosters.map(roster => {
                                const info = rosterStatusMap.get(roster.id) || { state: "pending", schedule: null }
                                const divLabel = roster.division === "__none" ? "No division" : `Division ${roster.division}`
                                const isCompleted = info.state === "completed"
                                const isCancelled = info.state === "cancelled"
                                return (
                                    <article
                                        key={roster.id}
                                        className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-sm transition dark:bg-slate-900 ${
                                            isCompleted
                                                ? "border-emerald-200/80"
                                                : isCancelled
                                                ? "border-rose-200/80"
                                                : "border-slate-200/80 hover:border-blue-200"
                                        }`}
                                    >
                                        <div>
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <p className="text-xs font-bold uppercase tracking-wider text-blue-600">School Roster</p>
                                                    <h3 className="mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white">
                                                        {roster.standard} · {divLabel}
                                                    </h3>
                                                </div>
                                                <Badge
                                                    className={
                                                        isCompleted
                                                            ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                                                            : isCancelled
                                                            ? "bg-rose-100 text-rose-700 hover:bg-rose-100"
                                                            : "bg-amber-100 text-amber-700 hover:bg-amber-100"
                                                    }
                                                >
                                                    {isCompleted ? "Marked" : isCancelled ? "Cancelled" : "Pending"}
                                                </Badge>
                                            </div>
                                            <div className="mt-3 space-y-1.5 text-xs font-medium text-slate-500">
                                                <p className="flex items-center gap-1.5">
                                                    <Users className="h-3.5 w-3.5 text-slate-400" />
                                                    {roster.student_count} student{roster.student_count === 1 ? "" : "s"} in roster
                                                </p>
                                                <p className="truncate">
                                                    Mentor: <span className="font-semibold text-slate-700 dark:text-slate-300">{roster.mentor_name || "Unassigned"}</span>
                                                </p>
                                            </div>
                                        </div>

                                        <Button
                                            className={`mt-5 w-full font-bold ${
                                                isCompleted
                                                    ? "bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                                                    : "bg-emerald-600 hover:bg-emerald-700"
                                            }`}
                                            disabled={openingGroupId === roster.id || roster.student_count === 0}
                                            onClick={() => void openRosterModal(roster)}
                                        >
                                            {openingGroupId === roster.id ? (
                                                <>
                                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                    Opening roster...
                                                </>
                                            ) : roster.student_count === 0 ? (
                                                "Assign students in Roster Setup"
                                            ) : isCompleted ? (
                                                "Edit Saved Attendance"
                                            ) : (
                                                "Mark Attendance"
                                            )}
                                        </Button>
                                    </article>
                                )
                            })}
                        </div>
                    )}
                </div>
            ) : (
                <DepartmentAttendance department="school" />
            )}

            {modalState && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
                    onClick={e => {
                        if (e.target === e.currentTarget && !saving) setModalState(null)
                    }}
                >
                    <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
                        <div className="relative border-b border-slate-100 p-5 dark:border-slate-800">
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => setModalState(null)}
                                className="absolute right-4 top-4 text-slate-400 hover:text-slate-700"
                            >
                                <X className="h-5 w-5" />
                            </button>
                            <h2 className="pr-8 text-lg font-extrabold text-slate-900 dark:text-white">
                                Mark School Attendance — {modalState.roster.standard}{" "}
                                {modalState.roster.division === "__none" ? "" : `(${modalState.roster.division})`}
                            </h2>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                                <span>Date: <strong className="text-emerald-700">{modalState.dateStr}</strong></span>
                                {modalState.roster.mentor_name && <span>· Mentor: {modalState.roster.mentor_name}</span>}
                                <span>· {modalState.students.length} students</span>
                            </div>
                        </div>

                        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                            <span className="font-semibold text-slate-500">Tap student card to cycle: Present → Late → Absent</span>
                            <Button type="button" size="sm" variant="outline" onClick={markAllPresent}>
                                <Check className="mr-1.5 h-3.5 w-3.5" />
                                All Present
                            </Button>
                        </div>

                        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto px-5 py-2 dark:divide-slate-800">
                            {modalState.students.length === 0 ? (
                                <p className="py-12 text-center text-sm text-slate-500">
                                    No active placed students found in this School roster for the selected academic year.
                                </p>
                            ) : (
                                modalState.students.map((student, idx) => {
                                    const isLocked = !!student.is_locked_outside
                                    const statusBadge = student.is_on_leave
                                        ? { label: "On Leave", cls: "border-purple-200 bg-purple-50 text-purple-700", Icon: AlertCircle }
                                        : isLocked
                                        ? { label: "Outside", cls: "border-slate-200 bg-slate-100 text-slate-600", Icon: AlertCircle }
                                        : student.status === "present"
                                        ? { label: "Present", cls: "border-emerald-200 bg-emerald-50 text-emerald-700", Icon: CheckCircle2 }
                                        : student.status === "late"
                                        ? { label: "Late", cls: "border-amber-200 bg-amber-50 text-amber-700", Icon: Clock }
                                        : { label: "Absent", cls: "border-rose-200 bg-rose-50 text-rose-700", Icon: UserX }
                                    const Icon = statusBadge.Icon
                                    return (
                                        <button
                                            key={student.adm_no}
                                            type="button"
                                            disabled={isLocked}
                                            onClick={() => toggleStatus(idx)}
                                            className={`flex w-full items-center justify-between gap-3 py-3 text-left transition ${
                                                isLocked ? "cursor-not-allowed opacity-70" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                            }`}
                                        >
                                            <div className="flex min-w-0 items-center gap-3">
                                                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-xs font-bold text-slate-600">
                                                    {student.photo_url ? (
                                                        <img src={resolveBackendUrl(student.photo_url)} alt="" className="h-full w-full object-cover" />
                                                    ) : (
                                                        student.name.slice(0, 2).toUpperCase()
                                                    )}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{student.name}</p>
                                                    <p className="text-xs text-slate-500">{student.adm_no} · {student.standard}</p>
                                                </div>
                                            </div>
                                            <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold ${statusBadge.cls}`}>
                                                <Icon className="h-3.5 w-3.5" />
                                                {statusBadge.label}
                                            </span>
                                        </button>
                                    )
                                })
                            )}
                        </div>

                        <div className="flex items-center justify-between border-t border-slate-100 p-4 dark:border-slate-800">
                            <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
                                <span className="flex items-center gap-1 text-emerald-600">
                                    <UserCheck className="h-3.5 w-3.5" />
                                    {modalState.students.filter(s => s.status === "present").length} P
                                </span>
                                <span className="text-amber-600">{modalState.students.filter(s => s.status === "late").length} L</span>
                                <span className="text-rose-600">{modalState.students.filter(s => s.status === "absent").length} A</span>
                            </div>
                            <div className="flex gap-2">
                                <Button type="button" variant="outline" disabled={saving} onClick={() => setModalState(null)}>
                                    Cancel
                                </Button>
                                <Button
                                    type="button"
                                    disabled={saving || modalState.students.length === 0}
                                    onClick={() => void submitAttendance()}
                                    className="bg-emerald-600 font-bold hover:bg-emerald-700"
                                >
                                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Save Attendance
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
