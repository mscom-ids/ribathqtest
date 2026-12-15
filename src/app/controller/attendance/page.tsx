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
type AttendanceGroupLink = {
    id: string
    department?: string | null
    standard?: string | null
    division?: string | null
    mentor_id?: string | null
    mentor_name?: string | null
    student_count?: number | null
}
type ScheduleItem = {
    id: string
    name?: string | null
    class_type?: string | null
    standards?: string[] | string | null
    day_of_week?: number | string | null
    start_time?: string | null
    end_time?: string | null
    mentor_id?: string | null
    mentor_name?: string | null
    effective_from?: string | null
    effective_until?: string | null
    attendance_groups?: AttendanceGroupLink[]
}
type AttendanceMarkRow = { schedule_id: string; date?: string | null }
type GroupMarkRow = { schedule_id: string; group_id: string; date?: string | null; marked_count?: number }
type CancellationRow = {
    schedule_id: string
    date?: string | null
    reason?: string | null
    resolved_reason?: string | null
    cancelled_standards?: string[] | string | null
    cancelled_students?: string[] | string | null
}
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
type ScheduledRosterSlot = {
    key: string
    schedule: ScheduleItem
    roster: SchoolRoster
    state: "completed" | "pending" | "upcoming" | "cancelled"
    markedCount: number
    cancelReason?: string | null
}
type ScheduledSessionBlock = {
    schedule: ScheduleItem
    slots: ScheduledRosterSlot[]
    totalStudents: number
    markedCount: number
    activeCount: number
    cancelledCount: number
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
    const clean = String(s || "").trim()
    if (clean === "Hifz Only") return "hifz"
    if (clean === "+1 (Plus One)") return "plus one"
    if (clean === "+2 (Plus Two)") return "plus two"
    return clean.replace(/\s+Standard$/i, "").trim().toLowerCase()
}

function parseList(value: unknown): string[] {
    if (Array.isArray(value)) return value.map(String)
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value || "[]")
            return Array.isArray(parsed) ? parsed.map(String) : []
        } catch {
            return []
        }
    }
    return []
}

function formatTime(value?: string | null) {
    if (!value) return ""
    const [h, m = "00"] = String(value).split(":")
    const hourNum = Number.parseInt(h, 10)
    if (!Number.isFinite(hourNum)) return String(value)
    const ampm = hourNum >= 12 ? "PM" : "AM"
    const displayHour = hourNum % 12 || 12
    return `${String(displayHour).padStart(2, "0")}:${m} ${ampm}`
}

function standardSortOrder(std: string) {
    const num = Number.parseInt(std, 10)
    return Number.isFinite(num) ? num : 999
}

function readErrorMessage(err: unknown, fallback: string) {
    const candidate = err as { response?: { data?: { error?: string } }; message?: string } | undefined
    return candidate?.response?.data?.error || candidate?.message || fallback
}

export default function ControllerAttendancePage() {
    const [tab, setTab] = useState<"scheduled" | "overview">("scheduled")
    const [academicYears, setAcademicYears] = useState<AcademicYear[]>([])
    const [selectedYearId, setSelectedYearId] = useState("")
    const [viewDate, setViewDate] = useState<Date>(() => new Date())

    const [rosters, setRosters] = useState<SchoolRoster[]>([])
    const [schedules, setSchedules] = useState<ScheduleItem[]>([])
    const [marks, setMarks] = useState<AttendanceMarkRow[]>([])
    const [groupMarks, setGroupMarks] = useState<GroupMarkRow[]>([])
    const [cancellations, setCancellations] = useState<CancellationRow[]>([])
    const [loading, setLoading] = useState(true)
    const [openingKey, setOpeningKey] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const [selectedSessionFilter, setSelectedSessionFilter] = useState<string>("all")

    const [modalState, setModalState] = useState<{
        schedule: ScheduleItem
        roster: SchoolRoster
        useGroupScope: boolean
        dateStr: string
        students: RosterStudent[]
        cancelReason?: string | null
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

    const loadAttendanceData = useCallback(async () => {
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
            setGroupMarks((dashRes.data?.group_marks || []) as GroupMarkRow[])
            setCancellations((dashRes.data?.cancellations || []) as CancellationRow[])
        } catch (err) {
            console.error("Failed to load school attendance sessions", err)
        } finally {
            setLoading(false)
        }
    }, [selectedYearId, viewDateStr])

    useEffect(() => {
        void loadAttendanceData()
    }, [loadAttendanceData])

    useEffect(() => {
        setSelectedSessionFilter("all")
    }, [viewDateStr, selectedYearId])

    const scheduledSessions = useMemo<ScheduledSessionBlock[]>(() => {
        const dow = viewDate.getDay()
        const now = new Date()
        const rosterById = new Map(rosters.map(r => [r.id, r]))
        const rosterByStd = new Map<string, SchoolRoster[]>()
        for (const roster of rosters) {
            const key = normalizeStd(roster.standard)
            rosterByStd.set(key, [...(rosterByStd.get(key) || []), roster])
        }

        const activeSchoolSchedules = schedules
            .filter(sched => {
                if (String(sched.class_type || "").toLowerCase() !== "school") return false
                if (Number(sched.day_of_week) !== dow) return false
                const effFrom = sched.effective_from ? toAttendanceDateKey(sched.effective_from) : ""
                const effUntil = sched.effective_until ? toAttendanceDateKey(sched.effective_until) : null
                if (effFrom && viewDateStr < effFrom) return false
                if (effUntil && viewDateStr > effUntil) return false
                return true
            })
            .sort((a, b) =>
                String(a.start_time || "").localeCompare(String(b.start_time || ""))
                || String(a.name || "").localeCompare(String(b.name || "")),
            )

        const blocks: ScheduledSessionBlock[] = []

        for (const sched of activeSchoolSchedules) {
            const cancellation = cancellations.find(c =>
                c.schedule_id === sched.id && toAttendanceDateKey(c.date) === viewDateStr,
            )
            const cancelledStds = parseList(cancellation?.cancelled_standards).map(normalizeStd).filter(Boolean)
            const cancelledStudents = parseList(cancellation?.cancelled_students).filter(Boolean)
            const isFullCancel = !!cancellation && cancelledStds.length === 0 && cancelledStudents.length === 0
            const cancelReason = cancellation?.resolved_reason || cancellation?.reason || "Cancelled"
            const sessionHasMark = marks.some(m => m.schedule_id === sched.id && toAttendanceDateKey(m.date) === viewDateStr)

            const linked = Array.isArray(sched.attendance_groups) ? sched.attendance_groups : []
            let resolvedRosters: Array<{ roster: SchoolRoster; isLinkedGroup: boolean }> = []

            if (linked.length > 0) {
                resolvedRosters = linked.map(link => {
                    const matched = rosterById.get(link.id)
                    return {
                        roster: matched || {
                            id: link.id,
                            department: "school",
                            standard: String(link.standard || ""),
                            division: String(link.division || "__none"),
                            mentor_id: link.mentor_id ?? sched.mentor_id,
                            mentor_name: link.mentor_name ?? sched.mentor_name,
                            student_count: Number(link.student_count || 0),
                        },
                        isLinkedGroup: true,
                    }
                })
            } else {
                const stds = parseList(sched.standards).filter(Boolean)
                for (const std of stds) {
                    const matchedRosters = rosterByStd.get(normalizeStd(std)) || []
                    if (matchedRosters.length > 0) {
                        matchedRosters.forEach(r => resolvedRosters.push({ roster: r, isLinkedGroup: false }))
                    } else {
                        resolvedRosters.push({
                            roster: {
                                id: `${sched.id}:${std}`,
                                department: "school",
                                standard: std,
                                division: "__none",
                                mentor_id: sched.mentor_id,
                                mentor_name: sched.mentor_name,
                                student_count: 0,
                            },
                            isLinkedGroup: false,
                        })
                    }
                }
            }

            resolvedRosters.sort((a, b) =>
                standardSortOrder(a.roster.standard) - standardSortOrder(b.roster.standard)
                || a.roster.standard.localeCompare(b.roster.standard)
                || a.roster.division.localeCompare(b.roster.division),
            )

            const slots: ScheduledRosterSlot[] = resolvedRosters.map(({ roster, isLinkedGroup }) => {
                const slotCancelled = isFullCancel || (
                    cancelledStds.length > 0 && cancelledStds.includes(normalizeStd(roster.standard))
                )

                const gmRow = isLinkedGroup
                    ? groupMarks.find(gm =>
                        gm.schedule_id === sched.id
                        && gm.group_id === roster.id
                        && toAttendanceDateKey(gm.date) === viewDateStr,
                    )
                    : undefined
                const groupMarkedCount = Number(gmRow?.marked_count || 0)
                const isSlotMarked = isLinkedGroup && resolvedRosters.length > 1
                    ? groupMarkedCount > 0
                    : groupMarkedCount > 0 || sessionHasMark

                let state: ScheduledRosterSlot["state"] = "pending"
                if (slotCancelled) {
                    state = "cancelled"
                } else if (isSlotMarked) {
                    state = "completed"
                } else if (isToday && sched.start_time) {
                    const startDt = new Date(`${viewDateStr}T${String(sched.start_time).slice(0, 8)}`)
                    if (!Number.isNaN(startDt.getTime()) && now < startDt) {
                        state = "upcoming"
                    }
                }

                return {
                    key: `${sched.id}:${roster.id}`,
                    schedule: sched,
                    roster,
                    state,
                    markedCount: groupMarkedCount,
                    cancelReason: slotCancelled ? cancelReason : null,
                }
            })

            const activeSlots = slots.filter(s => s.state !== "cancelled")
            blocks.push({
                schedule: sched,
                slots,
                totalStudents: slots.reduce((sum, s) => sum + Number(s.roster.student_count || 0), 0),
                markedCount: activeSlots.filter(s => s.state === "completed").length,
                activeCount: activeSlots.length,
                cancelledCount: slots.filter(s => s.state === "cancelled").length,
            })
        }

        return blocks
    }, [rosters, schedules, marks, groupMarks, cancellations, viewDate, viewDateStr, isToday])

    const allSlots = useMemo(
        () => scheduledSessions.flatMap(block => block.slots),
        [scheduledSessions],
    )
    const visibleSessions = useMemo(
        () => selectedSessionFilter === "all"
            ? scheduledSessions
            : scheduledSessions.filter(block => block.schedule.id === selectedSessionFilter),
        [scheduledSessions, selectedSessionFilter],
    )

    const markedSlotsTotal = allSlots.filter(s => s.state === "completed").length
    const pendingSlotsTotal = allSlots.filter(s => s.state === "pending" || s.state === "upcoming").length
    const cancelledSlotsTotal = allSlots.filter(s => s.state === "cancelled").length

    async function openSessionRosterModal(slot: ScheduledRosterSlot) {
        if (!selectedYearId) return
        const { schedule, roster } = slot
        const hasLinkedGroups = Array.isArray(schedule.attendance_groups) && schedule.attendance_groups.length > 0
        setOpeningKey(slot.key)
        try {
            const mentorId = roster.mentor_id || schedule.mentor_id
            const mentorQuery = mentorId ? `&mentor_id=${mentorId}` : ""
            const groupQuery = hasLinkedGroups ? `&group_id=${roster.id}` : ""
            const studRes = await api.get(
                `/attendance/students?schedule_id=${schedule.id}${groupQuery}&date=${viewDateStr}${mentorQuery}&academic_year_id=${selectedYearId}`,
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
            const apiCancellation = studRes.data?.cancellation as { is_cancelled?: boolean; resolved_reason?: string | null; reason?: string | null } | undefined
            const cancelNotice = apiCancellation?.is_cancelled
                ? (apiCancellation.resolved_reason || apiCancellation.reason || "Cancelled")
                : null
            if (cancelNotice) {
                invalidateCache("/attendance/dashboard")
                void loadAttendanceData()
            }
            setModalState({
                schedule,
                roster,
                useGroupScope: hasLinkedGroups,
                dateStr: viewDateStr,
                students: rosterStudents,
                cancelReason: cancelNotice,
            })
        } catch (err: unknown) {
            alert(readErrorMessage(err, "Could not open School session attendance."))
        } finally {
            setOpeningKey(null)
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
                group_id?: string
                on_behalf_of?: string
            } = {
                schedule_id: modalState.schedule.id,
                date: modalState.dateStr,
                student_marks: modalState.students.map(s => ({
                    student_id: s.adm_no,
                    status: s.is_on_leave ? "Leave" : s.is_locked_outside ? "Outside" : s.status,
                })),
            }
            if (modalState.useGroupScope) {
                payload.group_id = modalState.roster.id
            }
            const mentorId = modalState.roster.mentor_id || modalState.schedule.mentor_id
            if (mentorId) {
                payload.on_behalf_of = mentorId
            }
            const res = await api.post("/attendance/mark", payload)
            if (res.data?.success) {
                invalidateCache("/attendance/dashboard")
                invalidateCache("/attendance/schedules-for-date")
                invalidateCache("/attendance/daily-stats")
                setModalState(null)
                await loadAttendanceData()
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
                        Mark attendance by scheduled School session and roster from Weekly Timetable, or review and cancel sessions.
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
                            Manage Rosters &amp; Timetable
                        </Link>
                    </Button>
                </div>
            </header>

            <div className="inline-flex rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800">
                <button
                    type="button"
                    onClick={() => setTab("scheduled")}
                    className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
                        tab === "scheduled" ? "bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-400" : "text-slate-600 dark:text-slate-300"
                    }`}
                >
                    <Layers3 className="h-4 w-4" />
                    Scheduled Sessions
                    <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        {allSlots.length}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => setTab("overview")}
                    className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
                        tab === "overview" ? "bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-400" : "text-slate-600 dark:text-slate-300"
                    }`}
                >
                    <Calendar className="h-4 w-4" />
                    Session Overview &amp; Cancellations
                </button>
            </div>

            {tab === "scheduled" ? (
                <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                        <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Attendance Date (past 30 days)</p>
                            <p className="mt-0.5 text-base font-bold text-slate-800 dark:text-white">
                                {isToday ? "Today · " : ""}
                                {viewDate.toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "short", year: "numeric" })}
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

                    {!loading && scheduledSessions.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    onClick={() => setSelectedSessionFilter("all")}
                                    className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                                        selectedSessionFilter === "all"
                                            ? "border-emerald-600 bg-emerald-600 text-white"
                                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                    }`}
                                >
                                    All Sessions ({allSlots.length})
                                </button>
                                {scheduledSessions.map(block => (
                                    <button
                                        key={block.schedule.id}
                                        type="button"
                                        onClick={() => setSelectedSessionFilter(block.schedule.id)}
                                        className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                                            selectedSessionFilter === block.schedule.id
                                                ? "border-blue-600 bg-blue-600 text-white"
                                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                        }`}
                                    >
                                        {block.schedule.name || "School Session"} ({block.slots.length})
                                    </button>
                                ))}
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                                <span className="text-emerald-600">{markedSlotsTotal} marked</span>
                                <span className="text-amber-600">{pendingSlotsTotal} pending</span>
                                {cancelledSlotsTotal > 0 && <span className="text-rose-600">{cancelledSlotsTotal} cancelled</span>}
                            </div>
                        </div>
                    )}

                    {loading ? (
                        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>
                    ) : scheduledSessions.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900">
                            <Calendar className="mx-auto h-10 w-10 text-slate-300" />
                            <h2 className="mt-3 text-base font-bold text-slate-800 dark:text-white">
                                No School timetable sessions scheduled for {viewDate.toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "short" })}
                            </h2>
                            <p className="mt-1 text-sm text-slate-500">
                                School attendance follows the Weekly Classes schedule. Add classes to this weekday in Weekly Timetable if classes run on this day.
                            </p>
                            <Button asChild className="mt-5 bg-emerald-600 hover:bg-emerald-700">
                                <Link href="/controller/rosters">Go to Rosters &amp; Weekly Timetable</Link>
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {visibleSessions.map(block => {
                                const sched = block.schedule
                                const timeRange = `${formatTime(sched.start_time)} – ${formatTime(sched.end_time)}`
                                return (
                                    <section
                                        key={sched.id}
                                        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4 dark:border-slate-800 dark:bg-slate-800/40">
                                            <div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="rounded-full bg-blue-600 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                                                        Session
                                                    </span>
                                                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                                                        {sched.name || "School Session"}
                                                    </h2>
                                                    <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-300">
                                                        <Clock className="h-3 w-3" />
                                                        {timeRange}
                                                    </span>
                                                </div>
                                                <p className="mt-1 text-xs font-medium text-slate-500">
                                                    Mentor: <span className="font-semibold text-slate-700 dark:text-slate-300">{sched.mentor_name || "Assigned mentor"}</span>
                                                    {" · "}
                                                    {block.slots.length} roster{block.slots.length === 1 ? "" : "s"}
                                                    {" · "}
                                                    {block.totalStudents} student{block.totalStudents === 1 ? "" : "s"}
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                                                <Badge
                                                    className={
                                                        block.activeCount > 0 && block.markedCount === block.activeCount
                                                            ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                                                            : block.activeCount === 0 && block.cancelledCount > 0
                                                            ? "bg-rose-100 text-rose-700 hover:bg-rose-100"
                                                            : "bg-slate-100 text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
                                                    }
                                                >
                                                    {block.activeCount === 0 && block.cancelledCount > 0
                                                        ? "Cancelled"
                                                        : `${block.markedCount} / ${block.activeCount} active rosters marked`}
                                                </Badge>
                                                {block.cancelledCount > 0 && block.activeCount > 0 && (
                                                    <Badge className="bg-rose-100 text-rose-700 hover:bg-rose-100">
                                                        {block.cancelledCount} cancelled
                                                    </Badge>
                                                )}
                                            </div>
                                        </div>

                                        <div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
                                            {block.slots.map(slot => {
                                                const { roster, state, markedCount, cancelReason } = slot
                                                const divLabel = roster.division === "__none" ? "No division" : `Division ${roster.division}`
                                                const isCompleted = state === "completed"
                                                const isCancelled = state === "cancelled"
                                                const isUpcoming = state === "upcoming"
                                                const hasLinkedGroups = Array.isArray(sched.attendance_groups) && sched.attendance_groups.length > 0
                                                return (
                                                    <article
                                                        key={slot.key}
                                                        className={`flex flex-col justify-between rounded-xl border p-4 shadow-xs transition dark:bg-slate-900 ${
                                                            isCompleted
                                                                ? "border-emerald-200/90 bg-emerald-50/20"
                                                                : isCancelled
                                                                ? "border-rose-200/90 bg-rose-50/30"
                                                                : "border-slate-200/90 bg-white hover:border-blue-200"
                                                        }`}
                                                    >
                                                        <div>
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div className="min-w-0">
                                                                    <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                                                                        {sched.name || "School Session"} · {timeRange}
                                                                    </p>
                                                                    <h3 className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                                                                        {roster.standard} · {divLabel}
                                                                    </h3>
                                                                </div>
                                                                <Badge
                                                                    className={
                                                                        isCompleted
                                                                            ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                                                                            : isCancelled
                                                                            ? "bg-rose-100 text-rose-700 hover:bg-rose-100"
                                                                            : isUpcoming
                                                                            ? "bg-blue-100 text-blue-700 hover:bg-blue-100"
                                                                            : "bg-amber-100 text-amber-700 hover:bg-amber-100"
                                                                    }
                                                                >
                                                                    {isCompleted
                                                                        ? "Marked"
                                                                        : isCancelled
                                                                        ? "Cancelled"
                                                                        : isUpcoming
                                                                        ? "Upcoming"
                                                                        : "Pending"}
                                                                </Badge>
                                                            </div>
                                                            <div className="mt-3 space-y-1 text-xs font-medium text-slate-500">
                                                                <p className="flex items-center gap-1.5">
                                                                    <Users className="h-3.5 w-3.5 text-slate-400" />
                                                                    {isCompleted && markedCount > 0
                                                                        ? `${markedCount}/${roster.student_count || markedCount} students marked`
                                                                        : `${roster.student_count} student${roster.student_count === 1 ? "" : "s"} in roster`}
                                                                </p>
                                                                <p className="truncate">
                                                                    Mentor: <span className="font-semibold text-slate-700 dark:text-slate-300">{roster.mentor_name || sched.mentor_name || "Unassigned"}</span>
                                                                </p>
                                                                {isCancelled && cancelReason && (
                                                                    <p className="mt-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-600 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                                                                        {cancelReason}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>

                                                        <Button
                                                            className={`mt-4 w-full font-bold ${
                                                                isCancelled
                                                                    ? "bg-rose-100 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300"
                                                                    : isUpcoming
                                                                    ? "bg-slate-100 text-slate-600 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300"
                                                                    : isCompleted
                                                                    ? "bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                                                                    : "bg-emerald-600 hover:bg-emerald-700"
                                                            }`}
                                                            disabled={
                                                                openingKey === slot.key
                                                                || isCancelled
                                                                || isUpcoming
                                                                || (hasLinkedGroups && roster.student_count === 0)
                                                            }
                                                            onClick={() => void openSessionRosterModal(slot)}
                                                        >
                                                            {openingKey === slot.key ? (
                                                                <>
                                                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                                    Opening roster...
                                                                </>
                                                            ) : isCancelled ? (
                                                                "Cancelled for this class"
                                                            ) : isUpcoming ? (
                                                                `Starts at ${formatTime(sched.start_time)}`
                                                            ) : hasLinkedGroups && roster.student_count === 0 ? (
                                                                "No students assigned"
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
                                    </section>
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
                            <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                                {modalState.schedule.name || "School Session"} · {formatTime(modalState.schedule.start_time)} – {formatTime(modalState.schedule.end_time)}
                            </p>
                            <h2 className="mt-0.5 pr-8 text-lg font-extrabold text-slate-900 dark:text-white">
                                Mark School Attendance — {modalState.roster.standard}{" "}
                                {modalState.roster.division === "__none" ? "" : `(${modalState.roster.division})`}
                            </h2>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                                <span>Date: <strong className="text-emerald-700">{modalState.dateStr}</strong></span>
                                {(modalState.roster.mentor_name || modalState.schedule.mentor_name) && (
                                    <span>· Mentor: {modalState.roster.mentor_name || modalState.schedule.mentor_name}</span>
                                )}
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
                                modalState.cancelReason ? (
                                    <div className="my-6 rounded-xl border border-rose-200 bg-rose-50 px-5 py-6 text-center dark:border-rose-900/50 dark:bg-rose-950/30">
                                        <p className="text-sm font-bold text-rose-700 dark:text-rose-300">
                                            Attendance cancelled for {modalState.roster.standard} on {modalState.dateStr}
                                        </p>
                                        <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                                            Reason: {modalState.cancelReason}
                                        </p>
                                    </div>
                                ) : (
                                    <p className="py-12 text-center text-sm text-slate-500">
                                        No active placed students found in this School roster for the selected academic year.
                                    </p>
                                )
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
