"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { CalendarDays, Download, Loader2, RefreshCw, Search } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { financeApi, financeErrorMessage, type BillingGridCell, type BillingGridRow } from "@/lib/finance-api"
import { currentMonthValue, downloadFinanceCsv, money, monthLabel } from "./finance-utils"

function defaultAcademicStartMonth() {
    const [y, m] = currentMonthValue().split("-").map(Number)
    return m >= 6 ? `${y}-06` : `${y - 1}-06`
}

function cellAppearance(cell: BillingGridCell | undefined, todayIso: string, ineligibleReason?: string) {
    if (!cell) {
        if (ineligibleReason) {
            const sub = ineligibleReason === "Return month skipped"
                ? "Skipped"
                : ineligibleReason === "Prior to admission"
                    ? "Not joined"
                    : "Off campus"
            return { label: "—", sub, tone: "offcampus" as const }
        }
        return { label: "—", sub: "Unbilled", tone: "unbilled" as const }
    }
    if (cell.status === "waived") {
        return { label: "Waived", sub: "₹0", tone: "waived" as const }
    }
    if (cell.status === "paid" || cell.balance <= 0) {
        return { label: "Paid", sub: money(cell.amount), tone: "paid" as const }
    }
    const isOverdue = cell.status === "overdue" || (Boolean(cell.due_date) && String(cell.due_date).slice(0, 10) < todayIso)
    if (isOverdue) {
        return { label: money(cell.balance), sub: cell.paid_amount > 0 ? "Part overdue" : "Overdue", tone: "overdue" as const }
    }
    if (cell.status === "partial" || cell.paid_amount > 0) {
        return { label: money(cell.balance), sub: "Partial", tone: "partial" as const }
    }
    return { label: money(cell.balance), sub: "Due", tone: "open" as const }
}

export function BillingGridPanel({
    standards,
    todayIso,
    onOpenStudent,
    onCollectObligation,
    onBillStudentMonth,
}: {
    standards: string[]
    todayIso: string
    onOpenStudent: (studentId: string) => void
    onCollectObligation: (studentId: string, obligationId: string) => void
    onBillStudentMonth?: (studentId: string, month: string) => void
}) {
    const [startMonth, setStartMonth] = useState(defaultAcademicStartMonth)
    const [standard, setStandard] = useState("")
    const [search, setSearch] = useState("")
    const [debouncedSearch, setDebouncedSearch] = useState("")
    const [includeInactive, setIncludeInactive] = useState(false)
    const [loading, setLoading] = useState(true)
    const [months, setMonths] = useState<string[]>([])
    const [rows, setRows] = useState<BillingGridRow[]>([])

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(search), 250)
        return () => clearTimeout(timer)
    }, [search])

    const loadGrid = useCallback(async () => {
        setLoading(true)
        try {
            const res = await financeApi.getMonthlyBillingGrid({
                start_month: startMonth,
                months: 12,
                standard: standard || undefined,
                search: debouncedSearch.trim() || undefined,
                include_inactive: includeInactive,
            })
            if (!res.success) throw new Error(res.error || "Could not load billing matrix")
            setMonths(res.months || [])
            setRows(res.rows || [])
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not load monthly billing grid"))
        } finally {
            setLoading(false)
        }
    }, [startMonth, standard, debouncedSearch, includeInactive])

    useEffect(() => {
        void loadGrid()
    }, [loadGrid])

    const stats = useMemo(() => {
        let paid = 0
        let open = 0
        let overdue = 0
        let waived = 0
        for (const row of rows) {
            for (const m of months) {
                const cell = row.cells[m]
                if (!cell) continue
                const app = cellAppearance(cell, todayIso)
                if (app.tone === "paid") paid++
                else if (app.tone === "waived") waived++
                else if (app.tone === "overdue") overdue++
                else open++
            }
        }
        return { paid, open, overdue, waived }
    }, [rows, months, todayIso])

    function exportCsv() {
        const headers = ["Admission No", "Student Name", "Class", "Division", "Status", ...months.map(m => monthLabel(m))]
        const csvRows = rows.map(r => [
            r.adm_no,
            r.name,
            r.standard || "",
            r.division || "",
            r.enrollment_status || "active",
            ...months.map(m => {
                const cell = r.cells[m]
                if (!cell) return r.ineligible_months?.[m] || "Unbilled"
                if (cell.status === "waived") return "Waived (0)"
                if (cell.status === "paid" || cell.balance <= 0) return `Paid (${cell.amount})`
                return `Due ${cell.balance} / ${cell.amount}`
            }),
        ])
        downloadFinanceCsv(`billing-grid-${startMonth}`, headers, csvRows)
    }

    const toneClass = {
        offcampus: "border-slate-200/70 bg-slate-50/70 text-slate-400 dark:border-slate-800/70 dark:bg-slate-900/30 dark:text-slate-500",
        unbilled: "border-dashed border-slate-200 text-slate-400 hover:border-blue-300 hover:text-blue-600 dark:border-slate-800 dark:hover:border-blue-800",
        waived: "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400",
        paid: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300",
        partial: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200",
        overdue: "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300",
        open: "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-300",
    } as const

    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-col gap-4 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
                <div>
                    <h2 className="flex items-center gap-2 font-black text-slate-950 dark:text-white">
                        <CalendarDays className="h-5 w-5 text-blue-600" /> 12-Month Fee Matrix
                    </h2>
                    <p className="mt-0.5 text-sm text-slate-500">Spot unbilled, paid, due, and overdue months at a glance. Click any due cell to collect immediately.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <Input
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Filter student..."
                            className="h-9 w-44 pl-8 text-xs"
                        />
                    </div>
                    <select
                        value={standard}
                        onChange={e => setStandard(e.target.value)}
                        aria-label="Filter billing grid by standard"
                        className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                        <option value="">All standards</option>
                        {standards.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <Input
                        type="month"
                        value={startMonth}
                        onChange={e => { if (e.target.value) setStartMonth(e.target.value) }}
                        aria-label="Matrix start month"
                        className="h-9 w-36 text-xs"
                    />
                    <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                        <input type="checkbox" checked={includeInactive} onChange={e => setIncludeInactive(e.target.checked)} />
                        Inactive
                    </label>
                    <Button type="button" variant="outline" size="sm" onClick={exportCsv} disabled={!rows.length} className="h-9 gap-1.5 text-xs">
                        <Download className="h-3.5 w-3.5" /> CSV
                    </Button>
                    <Button type="button" variant="outline" size="icon" aria-label="Refresh billing matrix" onClick={() => void loadGrid()} className="h-9 w-9">
                        <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                    </Button>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                <span className="font-semibold text-slate-500">Cells ({rows.length} students):</span>
                <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">Paid: {stats.paid}</Badge>
                <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300">Due/Partial: {stats.open}</Badge>
                <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">Overdue: {stats.overdue}</Badge>
                <Badge variant="outline" className="border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">Waived: {stats.waived}</Badge>
            </div>

            {loading && !rows.length ? (
                <div className="flex min-h-64 items-center justify-center">
                    <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
                </div>
            ) : !rows.length ? (
                <div className="p-10 text-center text-sm text-slate-500">No students match the current billing grid filter.</div>
            ) : (
                <div className="max-h-[62vh] overflow-auto">
                    <table className="w-full border-collapse text-xs">
                        <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-900">
                            <tr className="border-b border-slate-200 text-left dark:border-slate-800">
                                <th className="sticky left-0 z-30 min-w-[200px] border-r border-slate-200 bg-slate-50 px-4 py-3 font-bold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                                    Student
                                </th>
                                {months.map(m => (
                                    <th key={m} className="min-w-[100px] px-2 py-3 text-center font-bold uppercase tracking-wide text-slate-500">
                                        {monthLabel(m)}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {rows.map(row => (
                                <tr key={row.student_id} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/40">
                                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                                        <button type="button" onClick={() => onOpenStudent(row.student_id)} className="text-left hover:underline">
                                            <p className="font-bold text-slate-950 dark:text-white">{row.name}</p>
                                            <p className="text-[11px] text-slate-500">
                                                {row.adm_no}{row.standard ? ` · ${row.standard}` : ""}{row.division ? ` ${row.division}` : ""}
                                                {row.enrollment_status && row.enrollment_status !== "active" ? ` · ${row.enrollment_status}` : ""}
                                            </p>
                                        </button>
                                    </td>
                                    {months.map(m => {
                                        const cell = row.cells[m]
                                        const ineligibleReason = row.ineligible_months?.[m]
                                        const app = cellAppearance(cell, todayIso, ineligibleReason)
                                        const clickableCollect = Boolean(cell && cell.balance > 0)
                                        const clickableBill = Boolean(!cell && !ineligibleReason && onBillStudentMonth && row.enrollment_status === "active")
                                        return (
                                            <td key={m} className="p-1.5 text-center">
                                                <button
                                                    type="button"
                                                    disabled={!clickableCollect && !clickableBill}
                                                    onClick={() => {
                                                        if (clickableCollect && cell) onCollectObligation(row.student_id, cell.obligation_id)
                                                        else if (clickableBill && onBillStudentMonth) onBillStudentMonth(row.student_id, m)
                                                    }}
                                                    title={
                                                        clickableCollect
                                                            ? `Collect ${monthLabel(m)} fee (${app.label})`
                                                            : clickableBill
                                                                ? `Bill ${monthLabel(m)} for ${row.name}`
                                                                : ineligibleReason
                                                                    ? `${monthLabel(m)}: ${ineligibleReason}`
                                                                    : `${monthLabel(m)}: ${app.label}`
                                                    }
                                                    className={`flex w-full flex-col items-center justify-center rounded-lg border px-2 py-1.5 transition ${toneClass[app.tone]} disabled:cursor-default`}
                                                >
                                                    <span className="font-bold leading-tight">{app.label}</span>
                                                    <span className="mt-0.5 text-[10px] opacity-80 leading-tight">{app.sub}</span>
                                                </button>
                                            </td>
                                        )
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    )
}
