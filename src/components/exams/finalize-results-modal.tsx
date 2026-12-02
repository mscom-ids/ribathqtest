"use client"

import { useMemo, useState } from 'react'
import { CheckCircle2, Loader2, RotateCcw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { summarizeExamFinalization, type PortalData } from '@/lib/exam-portal'

type FinalizeResultsModalProps = {
    data: PortalData
    busy: boolean
    onFinalize: (finalized: boolean) => Promise<boolean>
    compact?: boolean
}

export default function FinalizeResultsModal({ data, busy, onFinalize, compact = false }: FinalizeResultsModalProps) {
    const [open, setOpen] = useState(false)
    const [verified, setVerified] = useState(false)
    const finalized = Boolean(data.exam.results_finalized)

    const summary = useMemo(
        () => summarizeExamFinalization(data.students, data.subjects, data.valuations),
        [data.students, data.subjects, data.valuations],
    )

    function openModal() {
        setVerified(false)
        setOpen(true)
    }

    async function submit(nextFinalized: boolean) {
        const ok = await onFinalize(nextFinalized)
        if (ok) {
            setOpen(false)
            setVerified(false)
        }
    }

    return (
        <>
            {compact ? (
                <Button
                    type="button"
                    variant={finalized ? 'outline' : 'default'}
                    className={finalized ? 'bg-white text-emerald-900' : 'bg-amber-400 text-emerald-950 hover:bg-amber-300'}
                    disabled={busy || data.students.length === 0}
                    onClick={openModal}
                >
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                    {finalized ? 'Finalized (Details)' : 'Finalize results'}
                </Button>
            ) : (
                <section className="rounded-xl border bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <h2 className="font-bold">Finalize exam results &amp; borderline rounding</h2>
                                <span
                                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                        finalized
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-amber-100 text-amber-900'
                                    }`}
                                >
                                    {finalized ? 'Finalized' : 'Not finalized'}
                                </span>
                            </div>
                            <p className="mt-1 text-sm text-slate-600">
                                Students within 0.5 below a pass mark (e.g. 34.5 or 34.75 out of 35) who already meet every subject minimum (such as Hifz Valuation ≥ 24) are rounded up to pass only after you review and finalize.
                            </p>
                            {finalized && data.exam.finalized_at && (
                                <p className="mt-1.5 text-xs text-emerald-800">
                                    Finalized on {new Date(data.exam.finalized_at).toLocaleString()}
                                    {data.exam.finalized_by ? ` by ${data.exam.finalized_by}` : ''}.
                                </p>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                className="bg-emerald-800 hover:bg-emerald-900"
                                disabled={busy || data.students.length === 0}
                                onClick={openModal}
                            >
                                <CheckCircle2 className="mr-2 h-4 w-4" />
                                {finalized ? 'View finalization & options' : 'Finalize & review summary'}
                            </Button>
                        </div>
                    </div>
                </section>
            )}

            <Dialog open={open} onOpenChange={nextOpen => { if (!busy) setOpen(nextOpen) }}>
                <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden p-0 sm:max-w-3xl">
                    <DialogHeader className="border-b px-5 py-4">
                        <DialogTitle>
                            {finalized ? 'Finalized Results Summary' : 'Verify & Finalize Exam Results'}
                        </DialogTitle>
                        <DialogDescription>
                            {data.exam.title} · {summary.totalStudents} allocated student{summary.totalStudents === 1 ? '' : 's'}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-5 overflow-y-auto px-5 py-4">
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">Total Pass</p>
                                <p className="mt-1 text-2xl font-bold text-emerald-900">{summary.passedCount}</p>
                                <p className="mt-0.5 text-[11px] text-emerald-700">
                                    {summary.roundedPassOverallCount > 0
                                        ? `${summary.roundedPassOverallCount} via round-off`
                                        : 'After rounding check'}
                                </p>
                            </div>
                            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-800">Total Fail</p>
                                <p className="mt-1 text-2xl font-bold text-rose-900">{summary.failedCount}</p>
                                <p className="mt-0.5 text-[11px] text-rose-700">Among {summary.submittedStudents} submitted</p>
                            </div>
                            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-900">Absent / Not Submitted</p>
                                <p className="mt-1 text-2xl font-bold text-amber-950">{summary.notSubmittedCount}</p>
                                <p className="mt-0.5 text-[11px] text-amber-800">
                                    {summary.pendingCount} pending · {summary.draftCount} draft
                                </p>
                            </div>
                            <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-800">Rounded &amp; Passed</p>
                                <p className="mt-1 text-2xl font-bold text-indigo-950">{summary.roundedCount}</p>
                                <p className="mt-0.5 text-[11px] text-indigo-700">34.5 / 34.75 → 35</p>
                            </div>
                        </div>

                        <div>
                            <div className="mb-2 flex items-center gap-2">
                                <Sparkles className="h-4 w-4 text-indigo-600" />
                                <h3 className="text-sm font-bold text-slate-800">
                                    Students getting round-off pass ({summary.roundedCount})
                                </h3>
                            </div>
                            {summary.roundedStudents.length === 0 ? (
                                <div className="rounded-lg border bg-slate-50 p-4 text-sm text-slate-600">
                                    No students qualify for borderline round-off (marks within 0.5 below the pass threshold while meeting all component minimums).
                                </div>
                            ) : (
                                <div className="overflow-x-auto rounded-lg border">
                                    <table className="w-full text-left text-xs">
                                        <thead className="bg-slate-50 text-slate-600">
                                            <tr>
                                                <th className="px-3 py-2">AD. NO</th>
                                                <th className="px-3 py-2">Name</th>
                                                <th className="px-3 py-2">Class</th>
                                                <th className="px-3 py-2">Rounded Subject / Group</th>
                                                <th className="px-3 py-2">Mark Change</th>
                                                <th className="px-3 py-2">Overall Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {summary.roundedStudents.map(student => (
                                                <tr key={student.student_id} className="border-t align-top">
                                                    <td className="px-3 py-2.5 font-medium">{student.student_id}</td>
                                                    <td className="px-3 py-2.5 font-semibold text-slate-800">{student.student_name}</td>
                                                    <td className="px-3 py-2.5">{student.standard}</td>
                                                    <td className="px-3 py-2.5">
                                                        {student.groups.map(group => (
                                                            <div key={group.label}>
                                                                <span className="font-medium">{group.label}</span>
                                                                <span className="ml-1 text-emerald-700">(Min {group.min} · Pass)</span>
                                                            </div>
                                                        ))}
                                                    </td>
                                                    <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-indigo-700">
                                                        {student.groups.map(group => (
                                                            <div key={group.label}>
                                                                {group.raw_total} → {group.final_total} / {group.max}
                                                            </div>
                                                        ))}
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        {student.overall_passed ? (
                                                            <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                                                                {student.was_overall_fail ? 'Fail → Pass' : 'Pass'} ({student.final_overall} / {student.overall_max})
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                                                                Fail ({student.final_overall} / {student.overall_max} · other subject below min)
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>

                        {!finalized && (
                            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 h-4 w-4 accent-emerald-800"
                                    checked={verified}
                                    disabled={busy}
                                    onChange={event => setVerified(event.target.checked)}
                                />
                                <span>
                                    I have verified the counts above ({summary.passedCount} pass, {summary.failedCount} fail, {summary.notSubmittedCount} absent/not submitted) and want to finalize results with borderline round-off applied.
                                </span>
                            </label>
                        )}
                    </div>

                    <DialogFooter className="border-t px-5 py-4">
                        <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
                            Close
                        </Button>
                        {finalized ? (
                            <Button
                                type="button"
                                variant="outline"
                                className="border-amber-300 text-amber-900 hover:bg-amber-50"
                                disabled={busy}
                                onClick={() => {
                                    if (confirm('Revert finalization? Rounded borderline marks will go back to their unrounded values until finalized again.')) {
                                        void submit(false)
                                    }
                                }}
                            >
                                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
                                Unfinalize results
                            </Button>
                        ) : (
                            <Button
                                type="button"
                                className="bg-emerald-800 hover:bg-emerald-900"
                                disabled={busy || !verified}
                                onClick={() => void submit(true)}
                            >
                                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                                Verify &amp; Finalize
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
