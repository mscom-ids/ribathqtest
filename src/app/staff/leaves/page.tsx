"use client"

import { useState, useEffect } from "react"
import { Plus, Search, RefreshCw, UserCheck, Building2, ArrowLeftRight, MapPin, LogOut } from "lucide-react"
import { format } from "date-fns"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import api from "@/lib/api"
import { cachedGet, invalidateCache } from "@/lib/api-cache"
import { PersonalLeaveModal } from "@/app/admin/leaves/personal-modal"
import { InstitutionalExitModal } from "@/app/admin/leaves/institutional-exit-modal"
import { OutsideStudentsPanel } from "@/app/admin/leaves/tabs/outside-students-panel"
import { LeaveTable } from "@/app/admin/leaves/tabs/leave-table"
import { RecordReturnModal } from "@/app/admin/leaves/record-return-modal"
import { MarkExitApprovedButton, PendingLeaveRequestsSection } from "@/components/leaves/PendingLeaveRequestsSection"

export interface StudentLeave {
    id: string
    student_id: string
    leave_type: "personal" | "internal" | "institutional" | "out-campus" | "on-campus" | "outdoor"
    start_datetime: string
    end_datetime: string | null
    reason?: string
    reason_category?: string
    remarks?: string
    status: "approved" | "pending" | "rejected" | "outside" | "completed" | "returned" | "late" | "normal" | "cancelled"
    actual_exit_datetime?: string
    actual_return_datetime?: string
    student?: {
        name: string
        adm_no: string
        standard: string
    }
}

type InstitutionalLeave = {
    id: string
    name: string
    start_datetime: string
    end_datetime: string
    target_classes: string[]
    target_student_ids: string[]
    campus_location: "inside" | "outside"
    is_entire_institution: boolean
    total_students: string
    returned_students: string
    created_at: string
}

type TabKey = "outside" | "institutional" | "internal"

const TABS: { key: TabKey; label: string; icon: React.ElementType }[] = [
    { key: "outside", label: "Outside", icon: UserCheck },
    { key: "institutional", label: "Institution", icon: Building2 },
    { key: "internal", label: "Internal", icon: ArrowLeftRight },
]

export default function StaffLeavesPage() {
    const [leaves, setLeaves] = useState<StudentLeave[]>([])
    const [institutionalWindows, setInstitutionalWindows] = useState<InstitutionalLeave[]>([])
    const [loading, setLoading] = useState(true)
    const [searchQuery, setSearchQuery] = useState("")
    const [outsideCount, setOutsideCount] = useState(0)
    const [activeTab, setActiveTab] = useState<TabKey>("outside")

    // null = closed, 'out-campus' or 'on-campus' = which modal is open
    const [leaveModalType, setLeaveModalType] = useState<'out-campus' | 'on-campus' | null>(null)
    const [leaveForExit, setLeaveForExit] = useState<InstitutionalLeave | null>(null)
    const [leaveForEnd, setLeaveForEnd] = useState<StudentLeave | null>(null)

    const [institutionalLoaded, setInstitutionalLoaded] = useState(false)

    const fetchInstitutional = async (force = false) => {
        try {
            const res = force
                ? await api.get('/leaves/institutional')
                : await cachedGet('/leaves/institutional', undefined, 30_000)
            if (res.data.success) {
                setInstitutionalWindows(res.data.leaves || [])
                setInstitutionalLoaded(true)
            }
        } catch {
            // Ignore; panel stays empty if unavailable.
        }
    }

    const fetchLeaves = async (force = false) => {
        setLoading(true)
        if (force) {
            invalidateCache('/leaves')
            invalidateCache('/staff/me/leaves')
        }
        try {
            const [leavesRes, outsideRes] = await Promise.allSettled([
                force ? api.get('/staff/me/leaves') : cachedGet('/staff/me/leaves', undefined, 15_000),
                force ? api.get('/leaves/outside-students') : cachedGet('/leaves/outside-students', undefined, 15_000),
            ])

            if (leavesRes.status === 'fulfilled' && leavesRes.value.data.success) {
                setLeaves(leavesRes.value.data.leaves || [])
            }
            if (outsideRes.status === 'fulfilled' && outsideRes.value.data.success) {
                setOutsideCount(outsideRes.value.data.students?.length || 0)
            }
            if (activeTab === "institutional" || institutionalLoaded) {
                await fetchInstitutional(force)
            }

        } catch {
            // Individual request failures are handled by Promise.allSettled above.
            // Keep the page usable without emitting a development overlay error.
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void fetchLeaves()
        const onChanged = () => void fetchLeaves(true)
        window.addEventListener("rqp:leave-requests-changed", onChanged)
        return () => window.removeEventListener("rqp:leave-requests-changed", onChanged)
    }, [])

    useEffect(() => {
        if (activeTab === "institutional" && !institutionalLoaded) {
            void fetchInstitutional()
        }
    }, [activeTab, institutionalLoaded])

    const filtered = leaves.filter(l =>
        l.student?.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        l.student_id.toLowerCase().includes(searchQuery.toLowerCase())
    )

    const approvedOutCampusLeaves = filtered.filter(
        l => (l.leave_type === "out-campus" || l.leave_type === "personal") && l.status === "approved"
    )
    const internalLeaves = filtered.filter(l => l.leave_type === "internal" || l.leave_type === "on-campus")
    const institutionalLeaves = filtered.filter(l => l.leave_type === "institutional")

    return (
        <div className="min-h-screen bg-gray-50 dark:bg-[#020617]">
            <div className="max-w-7xl mx-auto px-4 py-5 space-y-5">

                {/* ── Header ── */}
                <div>
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white">Student Leaves</h1>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                        View all outside students and record returns. Exit authorizations are limited to your students.
                    </p>
                </div>

                {/* ── Authorize Buttons (two separate actions) ── */}
                <div className="grid grid-cols-2 gap-2">
                    <Button
                        onClick={() => setLeaveModalType('out-campus')}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 h-auto rounded-xl gap-2"
                    >
                        <Plus className="h-4 w-4" />
                        Out-Campus Leave
                    </Button>
                    <Button
                        onClick={() => setLeaveModalType('on-campus')}
                        className="bg-violet-600 hover:bg-violet-700 text-white font-semibold py-3 h-auto rounded-xl gap-2"
                    >
                        <MapPin className="h-4 w-4" />
                        On-Campus Leave
                    </Button>
                </div>

                {/* ── Parent Leave Requests Queue ── */}
                <PendingLeaveRequestsSection onUpdated={() => void fetchLeaves(true)} />

                {/* ── Stats Row ── */}
                <div className="grid grid-cols-3 gap-3">
                    <div className="bg-white dark:bg-[#0f172a] rounded-xl border border-gray-200 dark:border-gray-700 p-3 text-center">
                        <div className="text-2xl font-bold text-slate-900 dark:text-white">{outsideCount}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Outside</div>
                    </div>
                    <div className="bg-white dark:bg-[#0f172a] rounded-xl border border-gray-200 dark:border-gray-700 p-3 text-center">
                        <div className="text-2xl font-bold text-slate-900 dark:text-white">{institutionalLeaves.length}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Institution</div>
                    </div>
                    <div className="bg-white dark:bg-[#0f172a] rounded-xl border border-gray-200 dark:border-gray-700 p-3 text-center">
                        <div className="text-2xl font-bold text-slate-900 dark:text-white">{internalLeaves.length}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Internal</div>
                    </div>
                </div>

                {/* ── Segmented Tab Control ── */}
                <div className="flex rounded-xl bg-gray-100 dark:bg-gray-800 p-1 gap-1">
                    {TABS.map(tab => {
                        const Icon = tab.icon
                        const isActive = activeTab === tab.key
                        return (
                            <button
                                key={tab.key}
                                // Browser form-helper extensions may inject fdprocessedid before hydration.
                                suppressHydrationWarning
                                onClick={() => setActiveTab(tab.key)}
                                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-sm font-medium transition-all ${
                                    isActive
                                        ? "bg-white dark:bg-gray-700 text-slate-900 dark:text-white shadow-sm"
                                        : "text-gray-500 dark:text-gray-400 hover:text-slate-700 dark:hover:text-gray-200"
                                }`}
                            >
                                <Icon className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{tab.label}</span>
                                {tab.key === "outside" && outsideCount > 0 && (
                                    <span className="ml-1 inline-flex items-center justify-center h-4 w-4 rounded-full text-[9px] font-bold bg-orange-500 text-white shrink-0">
                                        {outsideCount}
                                    </span>
                                )}
                            </button>
                        )
                    })}
                </div>

                {/* ── Tab Content ── */}
                {activeTab === "outside" && (
                    <div className="space-y-4">
                        {approvedOutCampusLeaves.length > 0 && (
                            <div className="bg-white dark:bg-[#0f172a] rounded-xl border border-purple-200 dark:border-purple-900/50 p-4 space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                            Approved &amp; Ready for Exit
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                            Approved parent out-campus requests waiting for physical campus departure
                                        </p>
                                    </div>
                                    <Badge className="bg-purple-100 text-purple-700 border-purple-300 hover:bg-purple-100">
                                        {approvedOutCampusLeaves.length}
                                    </Badge>
                                </div>
                                <div className="space-y-2.5">
                                    {approvedOutCampusLeaves.map(item => (
                                        <div
                                            key={item.id}
                                            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-900/50"
                                        >
                                            <div className="min-w-0 space-y-0.5">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-semibold text-sm text-slate-900 dark:text-white">
                                                        {item.student?.name || item.student_id}
                                                    </span>
                                                    <Badge variant="outline" className="text-[11px]">
                                                        {item.student?.adm_no || item.student_id}
                                                    </Badge>
                                                    {item.reason_category && (
                                                        <Badge variant="outline" className="text-[11px] bg-purple-50 text-purple-700 border-purple-200">
                                                            {item.reason_category}
                                                        </Badge>
                                                    )}
                                                </div>
                                                <div className="text-xs text-slate-600 dark:text-slate-300">
                                                    {format(new Date(item.start_datetime), "dd MMM hh:mm a")}
                                                    {item.end_datetime ? ` → ${format(new Date(item.end_datetime), "dd MMM hh:mm a")}` : ""}
                                                </div>
                                                {item.reason && (
                                                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                                        {item.reason}
                                                    </div>
                                                )}
                                            </div>
                                            <MarkExitApprovedButton
                                                leaveId={item.id}
                                                studentName={item.student?.name}
                                                onDone={() => void fetchLeaves(true)}
                                            />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        <OutsideStudentsPanel />
                    </div>
                )}

                {activeTab === "institutional" && (
                    <div className="space-y-3">
                        <div className="flex justify-between items-center">
                            <p className="text-xs text-slate-500 dark:text-slate-400">Select an institutional window and record actual student exits.</p>
                            <Button variant="outline" size="sm" onClick={() => void fetchLeaves(true)} className="gap-2 rounded-lg border-gray-200 dark:border-gray-700">
                                <RefreshCw className="h-3.5 w-3.5" />
                                Refresh
                            </Button>
                        </div>
                        {institutionalWindows.length === 0 ? (
                            <div className="bg-white dark:bg-[#0f172a] rounded-xl border border-gray-200 dark:border-gray-700 p-4 text-sm text-gray-500 dark:text-gray-400 text-center">
                                No institutional leave windows are available.
                            </div>
                        ) : institutionalWindows.map(leave => {
                            const status = new Date(leave.end_datetime) < new Date()
                                ? "Ended"
                                : new Date(leave.start_datetime) > new Date()
                                    ? "Scheduled"
                                    : "Active"

                            return (
                                <div key={leave.id} className="bg-white dark:bg-[#0f172a] rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h2 className="font-semibold text-slate-900 dark:text-white truncate">{leave.name}</h2>
                                                <Badge variant="outline" className={status === "Active" ? "text-emerald-700 border-emerald-300" : status === "Scheduled" ? "text-blue-600 border-blue-300" : "text-slate-500 border-slate-300"}>
                                                    {status}
                                                </Badge>
                                            </div>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                                {format(new Date(leave.start_datetime), "MMM d, h:mm a")} to {format(new Date(leave.end_datetime), "MMM d, h:mm a")}
                                            </p>
                                        </div>
                                        {leave.campus_location !== "inside" && <Button
                                            size="sm"
                                            onClick={() => setLeaveForExit(leave)}
                                            className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2 shrink-0"
                                        >
                                            <LogOut className="h-3.5 w-3.5" />
                                            Mark Exit
                                        </Button>}
                                    </div>
                                    <div className="text-xs text-slate-500 dark:text-slate-400">
                                        {leave.campus_location === "inside" ? "Inside Campus · " : "Outside Campus · "}
                                        {leave.is_entire_institution ? "Entire Institution" : leave.target_student_ids?.length ? `${leave.target_student_ids.length} selected student(s)` : `Classes: ${leave.target_classes?.join(", ") || "N/A"}`}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                )}

                {activeTab === "internal" && (
                    <div className="space-y-3">
                        {/* Search */}
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                            <Input
                                placeholder="Search by student name or ID..."
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                className="pl-9 bg-white dark:bg-[#0f172a] border-gray-200 dark:border-gray-700 rounded-xl"
                            />
                        </div>
                        <div className="flex justify-between items-center">
                            <p className="text-xs text-slate-500 dark:text-slate-400">Shows on-campus &amp; internal leaves</p>
                            <Button variant="outline" size="sm" onClick={() => void fetchLeaves(true)} className="gap-2 rounded-lg border-gray-200 dark:border-gray-700">
                                <RefreshCw className="h-3.5 w-3.5" />
                                Refresh
                            </Button>
                        </div>
                        <LeaveTable
                            leaves={internalLeaves}
                            isLoading={loading}
                            showReturnAction
                            onMarkReturn={setLeaveForEnd}
                        />
                    </div>
                )}
            </div>

            {/* Out-Campus Leave Modal */}
            <PersonalLeaveModal
                type="out-campus"
                open={leaveModalType === 'out-campus'}
                onOpenChange={(open) => !open && setLeaveModalType(null)}
                onSuccess={() => void fetchLeaves(true)}
            />
            {/* On-Campus Leave Modal */}
            <PersonalLeaveModal
                type="on-campus"
                open={leaveModalType === 'on-campus'}
                onOpenChange={(open) => !open && setLeaveModalType(null)}
                onSuccess={() => void fetchLeaves(true)}
            />
            <InstitutionalExitModal
                leave={leaveForExit}
                open={!!leaveForExit}
                onOpenChange={(open) => !open && setLeaveForExit(null)}
                onSuccess={() => void fetchLeaves(true)}
            />
            {leaveForEnd && (
                <RecordReturnModal
                    leaveId={leaveForEnd.id}
                    type="personal"
                    purpose="end-on-campus"
                    open={!!leaveForEnd}
                    onOpenChange={(open) => !open && setLeaveForEnd(null)}
                    onSuccess={() => void fetchLeaves(true)}
                />
            )}
        </div>
    )
}
