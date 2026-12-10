"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { BarChart3, Download, IndianRupee, Loader2, RefreshCw, Search, Wallet } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { financeApi, financeErrorMessage, type FinanceReportResponse } from "@/lib/finance-api"
import { downloadFinanceCsv, formatFeeReceiptLabel, money, shortDate, todayValue } from "./finance-utils"

function firstDayOfMonth(dateStr: string) {
    return `${dateStr.slice(0, 7)}-01`
}

function lastMonthRange(today: string) {
    const [y, m] = today.slice(0, 7).split("-").map(Number)
    const start = new Date(Date.UTC(y, m - 2, 1))
    const end = new Date(Date.UTC(y, m - 1, 0))
    const fmt = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
    return { from: fmt(start), to: fmt(end) }
}

function financialYearRange(today: string) {
    const [y, m] = today.slice(0, 7).split("-").map(Number)
    const startYear = m >= 4 ? y : y - 1
    return { from: `${startYear}-04-01`, to: today }
}

export function FinanceReportsPanel({
    standards,
    onOpenStudent,
}: {
    standards: string[]
    onOpenStudent: (studentId: string) => void
}) {
    const today = todayValue()
    const [fromDate, setFromDate] = useState(() => firstDayOfMonth(today))
    const [toDate, setToDate] = useState(today)
    const [standard, setStandard] = useState("")
    const [studentGroup, setStudentGroup] = useState<"all" | "active" | "alumni">("all")
    const [search, setSearch] = useState("")
    const [loading, setLoading] = useState(true)
    const [report, setReport] = useState<FinanceReportResponse["report"] | null>(null)

    const loadReport = useCallback(async () => {
        if (toDate < fromDate) {
            toast.error("End date cannot be earlier than start date")
            return
        }
        setLoading(true)
        try {
            const res = await financeApi.getFinanceReport({
                from_date: fromDate,
                to_date: toDate,
                standard: standard || undefined,
                student_group: studentGroup,
                limit: 500,
            })
            if (!res.success) throw new Error(res.error || "Could not load finance report")
            setReport(res.report)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not load finance report"))
        } finally {
            setLoading(false)
        }
    }, [fromDate, toDate, standard, studentGroup])

    useEffect(() => {
        void loadReport()
    }, [loadReport])

    const filteredTransactions = useMemo(() => {
        const list = report?.transactions || []
        const q = search.trim().toLowerCase()
        if (!q) return list
        return list.filter(item => [
            item.student_name,
            item.student_id,
            item.reference,
            item.written_receipt_number,
            item.fee_receipt_number != null ? String(item.fee_receipt_number) : "",
            item.fee_receipt_book_number != null ? String(item.fee_receipt_book_number) : "",
            item.description,
            item.method_or_category,
            item.actor_name,
        ].some(v => String(v || "").toLowerCase().includes(q)))
    }, [report?.transactions, search])

    function applyPreset(preset: "today" | "this_month" | "last_month" | "fy") {
        const now = todayValue()
        if (preset === "today") {
            setFromDate(now); setToDate(now)
        } else if (preset === "this_month") {
            setFromDate(firstDayOfMonth(now)); setToDate(now)
        } else if (preset === "last_month") {
            const r = lastMonthRange(now)
            setFromDate(r.from); setToDate(r.to)
        } else {
            const r = financialYearRange(now)
            setFromDate(r.from); setToDate(r.to)
        }
    }

    function exportTransactionsCsv() {
        if (!filteredTransactions.length) return
        downloadFinanceCsv(
            `finance-report-${fromDate}-to-${toDate}`,
            ["Date", "Type", "Reference", "Fee Receipt #", "Receipt Book #", "Adm No", "Student", "Standard", "Category / Method", "Description", "Amount", "Allocated / Paid", "Remaining / Unapplied", "Recorded By"],
            filteredTransactions.map(row => [
                row.entry_date,
                row.entry_type,
                row.reference || "",
                row.fee_receipt_number != null ? String(row.fee_receipt_number) : "",
                row.fee_receipt_book_number != null ? String(row.fee_receipt_book_number) : (row.written_receipt_number || ""),
                row.student_id,
                row.student_name,
                row.standard || "",
                row.method_or_category || "",
                row.description || "",
                Number(row.amount || 0),
                Number(row.allocated_amount || 0),
                Number(row.unapplied_amount || 0),
                row.actor_name || "",
            ]),
        )
    }

    const totals = report?.totals

    return (
        <div className="space-y-5">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                        <h2 className="flex items-center gap-2 font-black text-slate-950 dark:text-white">
                            <BarChart3 className="h-5 w-5 text-blue-600" /> Collection, Settlement & Billing Reports
                        </h2>
                        <p className="mt-0.5 text-sm text-slate-500">Audit Cash, UPI, and Bank totals, per-account settlement, category billing, and period ledger.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Button type="button" size="xs" variant="outline" onClick={() => applyPreset("today")}>Today</Button>
                        <Button type="button" size="xs" variant="outline" onClick={() => applyPreset("this_month")}>This Month</Button>
                        <Button type="button" size="xs" variant="outline" onClick={() => applyPreset("last_month")}>Last Month</Button>
                        <Button type="button" size="xs" variant="outline" onClick={() => applyPreset("fy")}>FY (Apr–Mar)</Button>
                    </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto_auto]">
                    <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        From date
                        <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} />
                    </label>
                    <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        To date
                        <Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} />
                    </label>
                    <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Student group
                        <select
                            value={studentGroup}
                            onChange={e => setStudentGroup(e.target.value as "all" | "active" | "alumni")}
                            className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                            <option value="all">All (Current + Alumni)</option>
                            <option value="active">Current students only</option>
                            <option value="alumni">Alumni only</option>
                        </select>
                    </label>
                    <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Standard filter
                        <select
                            value={standard}
                            onChange={e => setStandard(e.target.value)}
                            className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                            <option value="">All standards</option>
                            {standards.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </label>
                    <div className="flex items-end">
                        <Button type="button" variant="outline" onClick={exportTransactionsCsv} disabled={!filteredTransactions.length} className="w-full gap-2">
                            <Download className="h-4 w-4" /> Export CSV
                        </Button>
                    </div>
                    <div className="flex items-end">
                        <Button type="button" variant="outline" size="icon" aria-label="Reload report" onClick={() => void loadReport()}>
                            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                        </Button>
                    </div>
                </div>
            </section>

            {loading && !report ? (
                <div className="flex min-h-60 items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
                    <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
                </div>
            ) : report && (
                <>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <ReportKpi label="Gross Collected" value={money(totals?.collected_amount)} note={`${totals?.payment_count || 0} receipts`} tone="emerald" />
                        <ReportKpi label="Billed in Period" value={money(totals?.billed_amount)} note="Obligations due in range" tone="blue" />
                        <ReportKpi label="Credit Refunds" value={money(totals?.refunded_amount)} note="Paid back to parents" tone="amber" />
                        <ReportKpi label="Net Cashflow" value={money(totals?.net_collected)} note="Collected minus refunds" tone="slate" />
                    </div>

                    {/* Payment Method Summary */}
                    {Boolean(report.by_method.length) && (
                        <div className="grid gap-3 sm:grid-cols-3">
                            {report.by_method.map(m => (
                                <div key={m.method} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{m.method}</span>
                                        <Badge variant="outline">{m.payment_count} receipt{m.payment_count === 1 ? "" : "s"}</Badge>
                                    </div>
                                    <p className="mt-2 text-2xl font-black text-slate-950 dark:text-white">{money(m.total_amount)}</p>
                                    <p className="mt-1 text-xs text-slate-500">
                                        Allocated {money(m.allocated_amount)}{Number(m.unapplied_amount) > 0 ? ` · Advance ${money(m.unapplied_amount)}` : ""}
                                    </p>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="grid gap-5 lg:grid-cols-2">
                        {/* By Receiving Account */}
                        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950">
                            <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-wide text-slate-900 dark:text-white">
                                <Wallet className="h-4 w-4 text-emerald-600" /> Settlement by Receiving Account
                            </h3>
                            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                                {!report.by_account.length ? (
                                    <p className="py-6 text-center text-sm text-slate-500">No payments posted in this date range.</p>
                                ) : report.by_account.map(acc => (
                                    <div key={acc.account_id} className="flex items-center justify-between gap-3 py-3 text-sm">
                                        <div className="min-w-0">
                                            <p className="truncate font-bold text-slate-900 dark:text-white">{acc.account_name}</p>
                                            <p className="text-xs text-slate-500">{acc.payment_count} receipt{acc.payment_count === 1 ? "" : "s"}{acc.details ? ` · ${acc.details}` : ""}</p>
                                        </div>
                                        <p className="shrink-0 font-black text-emerald-700 dark:text-emerald-300">{money(acc.total_amount)}</p>
                                    </div>
                                ))}
                            </div>
                        </section>

                        {/* By Category / Obligation type */}
                        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950">
                            <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-wide text-slate-900 dark:text-white">
                                <IndianRupee className="h-4 w-4 text-blue-600" /> Billed Breakdown by Category
                            </h3>
                            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                                {!report.by_category.length ? (
                                    <p className="py-6 text-center text-sm text-slate-500">No bills due in this date range.</p>
                                ) : report.by_category.map(cat => (
                                    <div key={cat.category_key} className="flex items-center justify-between gap-3 py-3 text-sm">
                                        <div className="min-w-0">
                                            <p className="truncate font-bold text-slate-900 dark:text-white">{cat.label}</p>
                                            <p className="text-xs text-slate-500">{cat.item_count} item{cat.item_count === 1 ? "" : "s"} · Paid {money(cat.paid_amount)}</p>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <p className="font-black text-slate-950 dark:text-white">{money(cat.billed_amount)}</p>
                                            {Number(cat.outstanding_amount) > 0 && <p className="text-xs text-rose-600 dark:text-rose-400">Due {money(cat.outstanding_amount)}</p>}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    </div>

                    {/* Transactions Table */}
                    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
                        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
                            <div>
                                <h3 className="font-black text-slate-950 dark:text-white">Period Transactions ({filteredTransactions.length})</h3>
                                <p className="text-xs text-slate-500">Includes posted payments, credit refunds, and approved bills/charges with due dates in period.</p>
                            </div>
                            <div className="relative">
                                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                                <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search receipt, student..." className="h-9 w-56 pl-8 text-xs" />
                            </div>
                        </div>
                        <div className="max-h-[480px] overflow-auto">
                            <table className="w-full text-sm">
                                <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900">
                                    <tr>
                                        <th className="px-4 py-3">Date</th>
                                        <th className="px-4 py-3">Student</th>
                                        <th className="px-4 py-3">Type / Ref</th>
                                        <th className="px-4 py-3">Details</th>
                                        <th className="px-4 py-3 text-right">Amount</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                    {filteredTransactions.map((row, idx) => (
                                        <tr key={`${row.entry_type}-${row.id}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                                            <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{shortDate(row.entry_date)}</td>
                                            <td className="px-4 py-3">
                                                <button type="button" onClick={() => onOpenStudent(row.student_id)} className="text-left hover:underline">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <p className="font-bold text-slate-950 dark:text-white">{row.student_name}</p>
                                                        {row.enrollment_status && row.enrollment_status !== "active" && (
                                                            <Badge variant="outline" className="border-amber-200 bg-amber-50 text-[10px] text-amber-800 dark:border-amber-900 dark:text-amber-300">
                                                                {row.enrollment_status}
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-slate-500">{row.student_id}{row.standard ? ` · ${row.standard}` : ""}</p>
                                                </button>
                                            </td>
                                            <td className="px-4 py-3">
                                                <Badge variant="outline" className={row.entry_type === "payment" ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300" : row.entry_type === "refund" ? "border-amber-200 bg-amber-50 text-amber-800" : ""}>
                                                    {row.method_or_category || row.entry_type}
                                                </Badge>
                                                {row.reference && <p className="mt-1 text-xs text-slate-500">{row.reference}</p>}
                                                {formatFeeReceiptLabel(row) && (
                                                    <p className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                                        {formatFeeReceiptLabel(row)}
                                                    </p>
                                                )}
                                            </td>
                                            <td className="max-w-xs truncate px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                                {row.description || "—"}{row.actor_name ? ` · ${row.actor_name}` : ""}
                                            </td>
                                            <td className={`whitespace-nowrap px-4 py-3 text-right font-black ${row.entry_type === "payment" ? "text-emerald-600 dark:text-emerald-300" : row.entry_type === "refund" ? "text-amber-700 dark:text-amber-300" : "text-slate-900 dark:text-white"}`}>
                                                {row.entry_type === "refund" ? `-${money(row.amount)}` : money(row.amount)}
                                            </td>
                                        </tr>
                                    ))}
                                    {!filteredTransactions.length && (
                                        <tr><td colSpan={5} className="p-8 text-center text-sm text-slate-500">No transactions match this filter.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </section>
                </>
            )}
        </div>
    )
}

function ReportKpi({ label, value, note, tone }: { label: string; value: string; note: string; tone: "emerald" | "blue" | "amber" | "slate" }) {
    const toneMap = {
        emerald: "border-emerald-200 bg-emerald-50/50 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-100",
        blue: "border-blue-200 bg-blue-50/50 text-blue-950 dark:border-blue-900/60 dark:bg-blue-950/20 dark:text-blue-100",
        amber: "border-amber-200 bg-amber-50/50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-100",
        slate: "border-slate-200 bg-white text-slate-950 dark:border-slate-800 dark:bg-slate-950 dark:text-white",
    } as const
    return (
        <div className={`rounded-2xl border p-4 shadow-sm ${toneMap[tone]}`}>
            <p className="text-xs font-bold uppercase tracking-wide opacity-70">{label}</p>
            <p className="mt-1.5 text-2xl font-black tracking-tight">{value}</p>
            <p className="mt-1 text-xs opacity-70">{note}</p>
        </div>
    )
}
