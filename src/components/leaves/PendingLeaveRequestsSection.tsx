"use client"

import { useCallback, useEffect, useState } from "react"
import { format } from "date-fns"
import {
    CalendarClock,
    Check,
    Clock,
    Edit3,
    Loader2,
    LogOut,
    MessageSquareWarning,
    RefreshCw,
    UserCheck,
    X,
} from "lucide-react"
import { toast } from "sonner"
import api from "@/lib/api"
import { invalidateCache } from "@/lib/api-cache"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

export type PendingLeaveRequestItem = {
    id: string
    student_id: string
    start_datetime: string
    end_datetime: string
    reason?: string | null
    reason_category?: string | null
    remarks?: string | null
    clean_remarks?: string | null
    review_state?: "changes_requested" | "times_adjusted" | null
    review_note?: string | null
    companion_name?: string | null
    companion_relationship?: string | null
    created_at?: string | null
    hifz_mentor_name?: string | null
    is_hifz_mentor?: boolean
    student?: {
        adm_no: string
        name: string
        standard: string
        photo_url?: string | null
    }
}

function toLocalDateTimeInput(raw?: string | null): string {
    if (!raw) return ""
    const parsed = new Date(raw)
    if (Number.isNaN(parsed.getTime())) return ""
    const pad = (n: number) => String(n).padStart(2, "0")
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`
}

export function PendingLeaveRequestsSection({
    onUpdated,
    onCountChange,
    title = "Parent Leave Requests",
}: {
    onUpdated?: () => void
    onCountChange?: (count: number) => void
    title?: string
}) {
    const [requests, setRequests] = useState<PendingLeaveRequestItem[]>([])
    const [loading, setLoading] = useState(true)
    const [busyId, setBusyId] = useState<string | null>(null)

    const [editItem, setEditItem] = useState<PendingLeaveRequestItem | null>(null)
    const [editMode, setEditMode] = useState<"approve" | "request_changes" | "reject">("approve")
    const [editStart, setEditStart] = useState("")
    const [editEnd, setEditEnd] = useState("")
    const [editCompanion, setEditCompanion] = useState("")
    const [editRel, setEditRel] = useState("")
    const [editNote, setEditNote] = useState("")
    const [markOutsideNow, setMarkOutsideNow] = useState(false)

    const loadRequests = useCallback(async () => {
        setLoading(true)
        try {
            const res = await api.get("/leaves/requests/pending")
            if (res.data?.success) {
                const list = (res.data.requests || []) as PendingLeaveRequestItem[]
                setRequests(list)
                onCountChange?.(list.length)
            }
        } catch {
            // Keep quiet if role lacks leave permission
        } finally {
            setLoading(false)
        }
    }, [onCountChange])

    useEffect(() => {
        void loadRequests()
        const onChanged = () => void loadRequests()
        window.addEventListener("rqp:leave-requests-changed", onChanged)
        return () => window.removeEventListener("rqp:leave-requests-changed", onChanged)
    }, [loadRequests])

    const openReviewDialog = (
        item: PendingLeaveRequestItem,
        mode: "approve" | "request_changes" | "reject",
    ) => {
        setEditItem(item)
        setEditMode(mode)
        setEditStart(toLocalDateTimeInput(item.start_datetime))
        setEditEnd(toLocalDateTimeInput(item.end_datetime))
        setEditCompanion(item.companion_name || "")
        setEditRel(item.companion_relationship || "")
        setEditNote("")
        setMarkOutsideNow(false)
    }

    const submitReview = async (
        leaveId: string,
        payload: Record<string, unknown>,
        successMessage: string,
    ) => {
        setBusyId(leaveId)
        try {
            await api.patch(`/leaves/${leaveId}/review`, payload)
            toast.success(successMessage)
            invalidateCache("/leaves")
            invalidateCache("/staff/me/leaves")
            invalidateCache("/dashboard/staff")
            setEditItem(null)
            await loadRequests()
            onUpdated?.()
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
            toast.error(msg || "Failed to review request")
        } finally {
            setBusyId(null)
        }
    }

    if (!loading && requests.length === 0) {
        return null
    }

    return (
        <Card className="border-amber-200 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-600" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
                    <Badge className="bg-amber-500 text-white hover:bg-amber-500">
                        {requests.length}
                    </Badge>
                </div>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void loadRequests()}
                    disabled={loading}
                    className="h-8 text-xs text-slate-600"
                >
                    <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
                    Refresh
                </Button>
            </div>

            {loading && requests.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Checking parent leave requests...
                </div>
            ) : (
                <div className="space-y-2.5">
                    {requests.map((item) => {
                        const isBusy = busyId === item.id
                        const reasonText = item.reason_category || item.reason || "Out-Campus Leave"
                        return (
                            <div
                                key={item.id}
                                className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-3.5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between shadow-xs"
                            >
                                <div className="space-y-1.5 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                                            {item.student?.name || item.student_id}
                                        </span>
                                        <span className="text-xs font-mono text-slate-500">
                                            {item.student_id}
                                            {item.student?.standard ? ` • ${item.student.standard}` : ""}
                                        </span>
                                        {item.review_state === "changes_requested" ? (
                                            <Badge variant="outline" className="text-[10px] border-amber-400 bg-amber-50 text-amber-800">
                                                Changes Requested
                                            </Badge>
                                        ) : (
                                            <Badge variant="outline" className="text-[10px] border-amber-300 bg-amber-50 text-amber-700">
                                                Pending Approval
                                            </Badge>
                                        )}
                                        {item.hifz_mentor_name && (
                                            <span className="text-[11px] text-slate-500">
                                                Hifz Mentor: {item.hifz_mentor_name}
                                            </span>
                                        )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                                        <span className="inline-flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                                            <CalendarClock className="h-3.5 w-3.5 text-amber-600" />
                                            {format(new Date(item.start_datetime), "dd MMM, hh:mm a")} →{" "}
                                            {item.end_datetime ? format(new Date(item.end_datetime), "dd MMM, hh:mm a") : "—"}
                                        </span>
                                        <span>Reason: <strong>{reasonText}</strong></span>
                                        {item.companion_name && (
                                            <span>
                                                With: <strong>{item.companion_name}</strong>
                                                {item.companion_relationship ? ` (${item.companion_relationship})` : ""}
                                            </span>
                                        )}
                                    </div>

                                    {item.review_note && (
                                        <p className="text-xs text-amber-700 dark:text-amber-300">
                                            Note: {item.review_note}
                                        </p>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    <Button
                                        size="sm"
                                        disabled={isBusy}
                                        onClick={() =>
                                            void submitReview(
                                                item.id,
                                                { decision: "approve" },
                                                `Approved leave for ${item.student?.name || item.student_id}`,
                                            )
                                        }
                                        className="bg-emerald-600 hover:bg-emerald-700 text-white h-8 text-xs"
                                    >
                                        <Check className="h-3.5 w-3.5 mr-1" />
                                        Approve
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={isBusy}
                                        onClick={() => openReviewDialog(item, "approve")}
                                        className="h-8 text-xs border-slate-200"
                                    >
                                        <Edit3 className="h-3.5 w-3.5 mr-1" />
                                        Edit &amp; Approve
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={isBusy}
                                        onClick={() => openReviewDialog(item, "request_changes")}
                                        className="h-8 text-xs border-amber-300 text-amber-800 hover:bg-amber-50"
                                    >
                                        <MessageSquareWarning className="h-3.5 w-3.5 mr-1" />
                                        Ask Changes
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={isBusy}
                                        onClick={() => openReviewDialog(item, "reject")}
                                        className="h-8 text-xs border-rose-200 text-rose-700 hover:bg-rose-50"
                                    >
                                        <X className="h-3.5 w-3.5 mr-1" />
                                        Decline
                                    </Button>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}

            <Dialog open={!!editItem} onOpenChange={(open) => !open && setEditItem(null)}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>
                            {editMode === "approve"
                                ? "Edit Times & Approve Leave"
                                : editMode === "request_changes"
                                    ? "Request Changes from Parent"
                                    : "Decline Leave Request"}
                        </DialogTitle>
                        <DialogDescription>
                            {editItem?.student?.name || editItem?.student_id} ({editItem?.student_id})
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-3 py-2">
                        {editMode === "approve" && (
                            <>
                                <div>
                                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                                        Approved Exit Time
                                    </label>
                                    <Input
                                        type="datetime-local"
                                        value={editStart}
                                        onChange={(e) => setEditStart(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                                        Approved Return Time
                                    </label>
                                    <Input
                                        type="datetime-local"
                                        value={editEnd}
                                        onChange={(e) => setEditEnd(e.target.value)}
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="text-xs font-semibold text-slate-600 block mb-1">
                                            Going With
                                        </label>
                                        <Input
                                            value={editCompanion}
                                            onChange={(e) => setEditCompanion(e.target.value)}
                                            placeholder="Parent / Guardian"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold text-slate-600 block mb-1">
                                            Relationship
                                        </label>
                                        <Input
                                            value={editRel}
                                            onChange={(e) => setEditRel(e.target.value)}
                                            placeholder="Father / Uncle"
                                        />
                                    </div>
                                </div>
                                <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-xs font-medium cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={markOutsideNow}
                                        onChange={(e) => setMarkOutsideNow(e.target.checked)}
                                    />
                                    <span>Student is leaving campus right now (Mark Outside immediately)</span>
                                </label>
                            </>
                        )}

                        <div>
                            <label className="text-xs font-semibold text-slate-600 block mb-1">
                                {editMode === "approve"
                                    ? "Note for Parent (optional)"
                                    : editMode === "request_changes"
                                        ? "What should the parent change?"
                                        : "Reason for declining"}
                            </label>
                            <Textarea
                                rows={3}
                                value={editNote}
                                onChange={(e) => setEditNote(e.target.value)}
                                placeholder={
                                    editMode === "request_changes"
                                        ? "e.g. Please return before 6:00 PM on Sunday"
                                        : "Enter note..."
                                }
                            />
                        </div>
                    </div>

                    <DialogFooter>
                        <Button variant="outline" onClick={() => setEditItem(null)}>
                            Cancel
                        </Button>
                        {editItem && (
                            <Button
                                disabled={busyId === editItem.id}
                                className={
                                    editMode === "reject"
                                        ? "bg-rose-600 hover:bg-rose-700 text-white"
                                        : editMode === "request_changes"
                                            ? "bg-amber-600 hover:bg-amber-700 text-white"
                                            : "bg-emerald-600 hover:bg-emerald-700 text-white"
                                }
                                onClick={() => {
                                    if (editMode === "approve") {
                                        void submitReview(
                                            editItem.id,
                                            {
                                                decision: "approve",
                                                start_datetime: editStart ? new Date(editStart).toISOString() : undefined,
                                                end_datetime: editEnd ? new Date(editEnd).toISOString() : undefined,
                                                companion_name: editCompanion.trim() || undefined,
                                                companion_relationship: editRel.trim() || undefined,
                                                note: editNote.trim() || undefined,
                                                mark_outside_now: markOutsideNow,
                                            },
                                            markOutsideNow ? "Approved and marked outside" : "Leave times updated & approved",
                                        )
                                    } else if (editMode === "request_changes") {
                                        void submitReview(
                                            editItem.id,
                                            { decision: "request_changes", note: editNote.trim() },
                                            "Requested changes from parent",
                                        )
                                    } else {
                                        void submitReview(
                                            editItem.id,
                                            { decision: "reject", note: editNote.trim() || "Declined" },
                                            "Leave request declined",
                                        )
                                    }
                                }}
                            >
                                {busyId === editItem.id && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
                                {editMode === "approve"
                                    ? (markOutsideNow ? "Approve & Mark Outside" : "Save & Approve")
                                    : editMode === "request_changes"
                                        ? "Send Request to Parent"
                                        : "Confirm Decline"}
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    )
}

export function MarkExitApprovedButton({
    leaveId,
    studentName,
    onDone,
}: {
    leaveId: string
    studentName?: string
    onDone?: () => void
}) {
    const [busy, setBusy] = useState(false)
    return (
        <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
                setBusy(true)
                try {
                    await api.patch(`/leaves/${leaveId}/review`, { decision: "mark_exit" })
                    toast.success(`Marked exit for ${studentName || "student"}`)
                    invalidateCache("/leaves")
                    invalidateCache("/staff/me/leaves")
                    onDone?.()
                } catch (err: unknown) {
                    const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
                    toast.error(msg || "Could not mark exit")
                } finally {
                    setBusy(false)
                }
            }}
            className="text-emerald-700 border-emerald-200 hover:bg-emerald-50"
        >
            {busy ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <LogOut className="h-3.5 w-3.5 mr-1" />}
            Mark Exit
        </Button>
    )
}

void UserCheck
