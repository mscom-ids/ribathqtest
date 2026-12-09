import { toast } from "sonner"

import {
    type FinanceOpenItem,
    type FinancePayment,
    type FinanceStudentBalance,
    type FinanceSummary,
    type PaymentAccount,
    type StudentFinanceAccount,
    studentFinanceId,
} from "@/lib/finance-api"
import {
    createFinanceReceiptImage,
    createStudentStatementImage,
} from "./finance-image"
import {
    triggerBlobDownload,
} from "./finance-pdf"

const IST_TZ = "Asia/Kolkata"

function parseDateValue(value?: string | null) {
    if (!value) return null
    const trimmed = String(value).trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const parsed = new Date(`${trimmed}T00:00:00+05:30`)
        return Number.isNaN(parsed.getTime()) ? null : parsed
    }
    const parsed = new Date(trimmed)
    return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function money(value?: number | string | null) {
    const amount = typeof value === "string" ? Number(value) : Number(value || 0)
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(Number.isFinite(amount) ? amount : 0)
}

export function shortDate(value?: string | null) {
    if (!value) return "—"
    const date = parseDateValue(value)
    if (!date) return value
    return date.toLocaleDateString("en-IN", {
        timeZone: IST_TZ,
        day: "numeric",
        month: "short",
        year: "numeric",
    })
}

export function shortDateTime(value?: string | null) {
    if (!value) return "—"
    const date = parseDateValue(value)
    if (!date) return value
    return date.toLocaleString("en-IN", {
        timeZone: IST_TZ,
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
    })
}

export function dateInputValue(value?: string | null) {
    if (!value) return ""
    const trimmed = String(value).trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
    const date = parseDateValue(trimmed)
    if (!date) return trimmed.slice(0, 10)
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: IST_TZ,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(date)
    const get = (type: string) => parts.find(p => p.type === type)?.value || ""
    return `${get("year")}-${get("month")}-${get("day")}`
}

export function monthLabel(value?: string | null) {
    if (!value) return "—"
    const normalized = String(value).trim().slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(normalized)) return shortDate(value)
    const date = new Date(`${normalized}-01T00:00:00+05:30`)
    if (Number.isNaN(date.getTime())) return value
    return date.toLocaleDateString("en-IN", {
        timeZone: IST_TZ,
        month: "short",
        year: "numeric",
    })
}

export function summaryValue(summary: FinanceSummary | undefined, ...keys: Array<keyof FinanceSummary>) {
    for (const key of keys) {
        const value = Number(summary?.[key])
        if (Number.isFinite(value)) return value
    }
    return 0
}

export type AllocationPreview = {
    allocations: Array<{ item: FinanceOpenItem; amount: number }>
    credit: number
    applied: number
}

export function allocateOldestFirst(openItems: FinanceOpenItem[], paymentAmount: number): AllocationPreview {
    let remainingPaise = Math.max(0, Math.round((Number(paymentAmount) || 0) * 100))
    const sorted = [...openItems]
        .filter(item => Number(item.balance) > 0)
        .sort((a, b) => {
            const leftValue = a.due_date || a.service_month || a.month
            const rightValue = b.due_date || b.service_month || b.month
            const left = leftValue ? (parseDateValue(leftValue)?.getTime() ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER
            const right = rightValue ? (parseDateValue(rightValue)?.getTime() ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER
            if (left !== right) return left - right
            return Number(a.allocation_priority ?? a.priority ?? 100) - Number(b.allocation_priority ?? b.priority ?? 100)
        })

    const allocations: AllocationPreview["allocations"] = []
    for (const item of sorted) {
        if (remainingPaise <= 0) break
        const balancePaise = Math.max(0, Math.round((Number(item.balance) || 0) * 100))
        const appliedPaise = Math.min(remainingPaise, balancePaise)
        if (appliedPaise <= 0) continue
        allocations.push({ item, amount: appliedPaise / 100 })
        remainingPaise -= appliedPaise
    }

    return {
        allocations,
        credit: remainingPaise / 100,
        applied: Math.max(0, Math.round((paymentAmount * 100) - remainingPaise) / 100),
    }
}

function istDateParts(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: IST_TZ,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(date)
    const get = (type: string) => parts.find(p => p.type === type)?.value || ""
    return {
        year: Number(get("year")),
        month: Number(get("month")),
        day: Number(get("day")),
    }
}

export function currentMonthValue() {
    const { year, month } = istDateParts()
    return `${year}-${String(month).padStart(2, "0")}`
}

export function nextMonthValue() {
    const { year, month } = istDateParts()
    const next = new Date(Date.UTC(year, month, 1))
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`
}

export function todayValue() {
    const { year, month, day } = istDateParts()
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

export function escapeHtml(value: unknown) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
}

function csvCell(value: unknown) {
    if (value === null || value === undefined) return ""
    if (typeof value === "number" && Number.isFinite(value)) return String(value)
    let text = String(value).replace(/\r?\n/g, " ")
    if (/^[=+\-@\t\r]/.test(text) && !/^-\d+(\.\d+)?$/.test(text.trim())) {
        text = `'${text}`
    }
    return `"${text.replace(/"/g, '""')}"`
}

export function downloadFinanceCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
    const lines = [
        headers.map(csvCell).join(","),
        ...rows.map(row => row.map(csvCell).join(",")),
    ]
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" })
    triggerBlobDownload(blob, filename.endsWith(".csv") ? filename : `${filename}.csv`)
}

function openPrintDocument(title: string, bodyHtml: string) {
    if (typeof window === "undefined") return false
    const popup = window.open("", "_blank", "width=840,height=920")
    if (!popup) return false
    popup.document.open()
    popup.document.write(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 28px; line-height: 1.45; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px; }
  .brand { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
  .sub { font-size: 12px; color: #475569; margin-top: 2px; }
  .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #ecfdf5; color: #047857; }
  .badge-rev { background: #fff1f2; color: #be123c; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 24px; margin-bottom: 18px; font-size: 13px; }
  .kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 18px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 12px; }
  .kpi-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
  .kpi-val { font-size: 18px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; }
  h3 { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #334155; margin: 18px 0 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 6px; text-align: left; }
  th { font-size: 11px; text-transform: uppercase; color: #64748b; background: #f8fafc; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .footer { margin-top: 26px; padding-top: 10px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
  .actions { margin-top: 18px; display: flex; gap: 10px; }
  .btn { padding: 8px 16px; border-radius: 8px; border: 1px solid #cbd5e1; background: #0f172a; color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; }
  @media print { .actions { display: none; } body { margin: 14mm; } }
</style>
</head>
<body>
${bodyHtml}
<div class="actions"><button class="btn" onclick="window.print()">Print / Save PDF</button></div>
</body>
</html>`)
    popup.document.close()
    popup.focus()
    return true
}

export function formatPaymentTenders(
    payment: Pick<FinancePayment, "method" | "payment_method" | "account_name" | "splits">,
) {
    if (payment.splits && payment.splits.length > 0) {
        return payment.splits
            .map(split => {
                const methodLabel = split.method === "cash"
                    ? "By Hand (Cash)"
                    : `${String(split.method || "").toUpperCase()}${split.account_name ? ` · ${split.account_name}` : ""}`
                return `${methodLabel}: ${money(split.amount)}`
            })
            .join(" + ")
    }
    const raw = (payment.method || payment.payment_method || "cash").toUpperCase()
    const base = raw === "CASH" ? "BY HAND (CASH)" : raw
    return payment.account_name ? `${base} · ${payment.account_name}` : base
}

export const FEE_RECEIPT_PER_BOOK = 50

export function calculateFeeReceiptBook(receiptNumber: number | string | null | undefined): number | null {
    const digits = String(receiptNumber ?? "").replace(/\D/g, "")
    if (!digits) return null
    const parsed = Number(digits)
    if (!Number.isSafeInteger(parsed) || parsed < 1) return null
    return Math.ceil(parsed / FEE_RECEIPT_PER_BOOK)
}

export function extractFeeReceiptDigits(
    payment: Pick<FinancePayment, "fee_receipt_number" | "written_receipt_number">,
): string {
    if (payment.fee_receipt_number != null && String(payment.fee_receipt_number).trim() !== "") {
        return String(payment.fee_receipt_number).replace(/\D/g, "")
    }
    const legacy = String(payment.written_receipt_number || "").trim()
    const match = legacy.match(/^([0-9]+)\s*\/\s*[0-9]+$/) || legacy.match(/([0-9]+)\s*\/\s*[0-9]+/)
    return match ? match[1] : legacy.replace(/\D/g, "")
}

export function formatFeeReceiptLabel(
    payment: Pick<FinancePayment, "fee_receipt_number" | "fee_receipt_book_number" | "written_receipt_number">,
): string | null {
    if (payment.fee_receipt_number != null && payment.fee_receipt_book_number != null) {
        return `Fee Receipt #${payment.fee_receipt_number} · Book #${payment.fee_receipt_book_number}`
    }
    const legacy = String(payment.written_receipt_number || "").trim()
    if (!legacy) return null
    const pair = legacy.match(/^([0-9]+)\s*\/\s*([0-9]+)$/)
    if (pair) return `Fee Receipt #${pair[1]} · Book #${pair[2]}`
    return `Book #${legacy}`
}

export function summarizeMonthlyReceiptPeriod(
    items: Array<{
        obligation_type?: string
        type?: string
        category_name?: string | null
        description?: string | null
        month?: string | null
        service_month?: string | null
        due_date?: string | null
    }>,
) {
    const isAdFee = (item: (typeof items)[number]) =>
        /\bad(\.|m|mission)?\s*fee\b|\badmission\b/i.test(`${item.category_name || ""} ${item.description || ""}`)
    const qualifies = items.some(item => {
        const kind = item.obligation_type || item.type
        return kind === "monthly_fee" || kind === "opening_balance" || isAdFee(item)
    })
    const monthKeys = Array.from(
        new Set(
            items
                .filter(item => (item.obligation_type || item.type) === "monthly_fee")
                .map(item => String(item.service_month || item.month || item.due_date || "").slice(0, 7))
                .filter(m => /^\d{4}-\d{2}$/.test(m)),
        ),
    ).sort()

    const fmtMonth = (ym: string) => {
        const [y, m] = ym.split("-").map(Number)
        return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: IST_TZ }).format(
            new Date(Date.UTC(y, (m || 1) - 1, 1)),
        )
    }

    const includesAdFee = items.some(isAdFee)
    let periodLabel = ""
    let suggestedPrefix = ""
    if (monthKeys.length === 1) {
        periodLabel = fmtMonth(monthKeys[0])
        suggestedPrefix = `${periodLabel} - `
    } else if (monthKeys.length > 1) {
        periodLabel = `${fmtMonth(monthKeys[0])} - ${fmtMonth(monthKeys[monthKeys.length - 1])}`
        suggestedPrefix = `${periodLabel} - `
    } else if (includesAdFee) {
        periodLabel = "Ad.Fee"
        suggestedPrefix = "Ad.Fee - "
    }

    return { qualifies, periodLabel, suggestedPrefix, includesAdFee, monthCount: monthKeys.length }
}

export function printFinanceReceipt({
    student,
    payment,
}: {
    student: FinanceStudentBalance
    payment: FinancePayment
}) {
    const methodSummary = formatPaymentTenders(payment)
    const allocations = payment.allocations || []
    const splits = payment.splits || []
    const unapplied = Number(payment.unapplied_amount || 0)
    const refunded = Number(payment.refunded_amount || 0)
    const receiptNo = payment.receipt_number || payment.id.slice(0, 8)
    const statusBadge = payment.status === "reversed"
        ? `<span class="badge badge-rev">REVERSED</span>`
        : `<span class="badge">PAID RECEIPT</span>`

    const allocationRows = allocations.map(a => `
        <tr>
            <td>${escapeHtml(a.description || "Fee item")}</td>
            <td class="num">${escapeHtml(money(a.amount))}</td>
        </tr>
    `).join("")

    const splitRows = splits.map(sp => `
        <tr>
            <td>${escapeHtml(sp.method === "cash" ? "By Hand (Cash)" : `${String(sp.method).toUpperCase()}${sp.account_name ? ` · ${sp.account_name}` : ""}`)}${sp.reference_number ? ` · Ref: ${escapeHtml(sp.reference_number)}` : ""}</td>
            <td class="num">${escapeHtml(money(sp.amount))}</td>
        </tr>
    `).join("")

    const feeReceiptLabel = formatFeeReceiptLabel(payment)
    const bodyHtml = `
        <div class="header">
            <div>
                <div class="brand">Ribathul Quran</div>
                <div class="sub">Official Fee Payment Receipt</div>
            </div>
            <div style="text-align:right">
                ${statusBadge}
                <div class="sub" style="margin-top:4px">Receipt: <strong>${escapeHtml(receiptNo)}</strong></div>
                ${feeReceiptLabel ? `<div class="sub"><strong>${escapeHtml(feeReceiptLabel)}</strong></div>` : ""}
            </div>
        </div>
        <div class="grid">
            <div><strong>Student:</strong> ${escapeHtml(student.name)}</div>
            <div><strong>Admission No:</strong> ${escapeHtml(student.adm_no || student.student_id || "—")}</div>
            <div><strong>Class:</strong> ${escapeHtml([student.standard, student.division].filter(Boolean).join(" ") || "—")}</div>
            <div><strong>Payment Date:</strong> ${escapeHtml(shortDate(payment.date || payment.created_at))}</div>
            <div><strong>Received In:</strong> ${escapeHtml(methodSummary)}</div>
            <div><strong>Amount Paid:</strong> <strong>${escapeHtml(money(payment.amount))}</strong></div>
        </div>
        ${splits.length > 0 ? `
        <h3>Payment Split Breakdown</h3>
        <table>
            <thead><tr><th>Destination / Account</th><th class="num">Amount</th></tr></thead>
            <tbody>${splitRows}</tbody>
        </table>` : ""}
        <h3>Allocation Breakdown</h3>
        <table>
            <thead><tr><th>Description</th><th class="num">Amount</th></tr></thead>
            <tbody>
                ${allocationRows || `<tr><td>Payment received (${escapeHtml(payment.allocation_status === "legacy_snapshot" ? "historical snapshot" : "unallocated")})</td><td class="num">${escapeHtml(money(payment.amount))}</td></tr>`}
                ${unapplied > 0 ? `<tr><td>Advance credit balance held</td><td class="num">${escapeHtml(money(unapplied))}</td></tr>` : ""}
                ${refunded > 0 ? `<tr><td>Refunded from credit</td><td class="num">${escapeHtml(money(refunded))}</td></tr>` : ""}
            </tbody>
        </table>
        ${payment.notes ? `<p style="font-size:12px;color:#475569;margin-top:12px"><strong>Notes:</strong> ${escapeHtml(payment.notes)}</p>` : ""}
        <div class="footer">
            <span>Printed on ${escapeHtml(shortDateTime(new Date().toISOString()))} IST</span>
            <span>Ribathul Quran Finance Desk</span>
        </div>
    `
    return openPrintDocument(`Receipt-${receiptNo}`, bodyHtml)
}

export function printStudentStatement({ account }: { account: StudentFinanceAccount }) {
    const { student, summary, open_items, payments, active_fee_rule } = account
    const totalDue = summaryValue(summary, "total_due", "outstanding", "pending")
    const overdue = summaryValue(summary, "overdue")
    const credit = summaryValue(summary, "credit_balance", "credits")

    const dueRows = open_items.map(item => `
        <tr>
            <td>${escapeHtml(item.description)}</td>
            <td>${escapeHtml(item.due_date ? shortDate(item.due_date) : "—")}</td>
            <td class="num">${escapeHtml(money(item.amount))}</td>
            <td class="num">${escapeHtml(money(item.paid_amount ?? (Number(item.amount) - Number(item.balance))))}</td>
            <td class="num"><strong>${escapeHtml(money(item.balance))}</strong></td>
        </tr>
    `).join("")

    const paymentRows = payments.slice(0, 20).map(p => {
        const feeLabel = formatFeeReceiptLabel(p)
        return `
        <tr>
            <td>${escapeHtml(shortDate(p.date || p.created_at))}</td>
            <td>${escapeHtml(feeLabel ? `${p.receipt_number || "Payment"} · ${feeLabel}` : (p.receipt_number || "Payment"))}</td>
            <td>${escapeHtml(formatPaymentTenders(p))}</td>
            <td>${escapeHtml(p.status === "reversed" ? "Reversed" : "Posted")}</td>
            <td class="num"><strong>${escapeHtml(money(p.amount))}</strong></td>
        </tr>
    `
    }).join("")

    const bodyHtml = `
        <div class="header">
            <div>
                <div class="brand">Ribathul Quran</div>
                <div class="sub">Student Finance Statement</div>
            </div>
            <div style="text-align:right">
                <div style="font-weight:700;font-size:14px">${escapeHtml(student.name)}</div>
                <div class="sub">${escapeHtml([student.adm_no || student.student_id, student.standard, student.division].filter(Boolean).join(" · "))}</div>
            </div>
        </div>
        <div class="kpis">
            <div class="kpi"><div class="kpi-label">Total Due</div><div class="kpi-val">${escapeHtml(money(totalDue))}</div></div>
            <div class="kpi"><div class="kpi-label">Overdue</div><div class="kpi-val" style="color:${overdue > 0 ? "#be123c" : "#0f172a"}">${escapeHtml(money(overdue))}</div></div>
            <div class="kpi"><div class="kpi-label">Advance Credit</div><div class="kpi-val" style="color:${credit > 0 ? "#047857" : "#0f172a"}">${escapeHtml(money(credit))}</div></div>
        </div>
        ${active_fee_rule ? `<p style="font-size:12.5px;color:#334155"><strong>Active Monthly Fee Rule:</strong> ${escapeHtml(money(active_fee_rule.amount))}/month (${escapeHtml(active_fee_rule.label || active_fee_rule.source || "Schedule")})</p>` : ""}
        <h3>Open Dues (${open_items.length})</h3>
        <table>
            <thead><tr><th>Item</th><th>Due Date</th><th class="num">Amount</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead>
            <tbody>${dueRows || `<tr><td colspan="5" style="color:#64748b">No open dues.</td></tr>`}</tbody>
        </table>
        <h3>Recent Payments (${Math.min(payments.length, 20)})</h3>
        <table>
            <thead><tr><th>Date</th><th>Receipt</th><th>Method</th><th>Status</th><th class="num">Amount</th></tr></thead>
            <tbody>${paymentRows || `<tr><td colspan="5" style="color:#64748b">No payments recorded.</td></tr>`}</tbody>
        </table>
        <div class="footer">
            <span>Generated on ${escapeHtml(shortDateTime(new Date().toISOString()))} IST</span>
            <span>Ribathul Quran Finance Desk</span>
        </div>
    `
    return openPrintDocument(`Statement-${student.adm_no || student.name}`, bodyHtml)
}

export function normalizeWhatsAppPhone(phone?: string | null): string | null {
    const digits = String(phone || "").replace(/\D/g, "").replace(/^00+/, "")
    if (!digits) return null
    if (digits.length === 10) return `91${digits}`
    if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`
    return digits
}

export function buildWhatsAppFinanceUrl({
    phone,
    studentName,
    admNo,
    totalDue,
    overdue,
    creditBalance,
    lastReceiptNumber,
    writtenReceiptNumber,
    lastPaidAmount,
    lastPaidDate,
    methodLabel,
    appliedItems,
    advanceCredit,
    openItems,
    accounts,
    shareMode,
}: {
    phone?: string | null
    studentName: string
    admNo?: string
    totalDue: number
    overdue?: number
    creditBalance?: number
    lastReceiptNumber?: string | null
    writtenReceiptNumber?: string | null
    lastPaidAmount?: number
    lastPaidDate?: string | null
    methodLabel?: string | null
    appliedItems?: Array<{ description?: string; amount: number }>
    advanceCredit?: number
    openItems?: Array<{ description?: string; balance: number }>
    accounts?: PaymentAccount[]
    shareMode?: "receipt" | "statement"
}) {
    const isReceipt = shareMode === "receipt" || Boolean(lastPaidAmount && lastPaidAmount > 0)
    const idLabel = admNo ? ` (${admNo})` : ""
    const lines: string[] = [
        isReceipt ? `*Ribathul Quran — Fee Receipt*` : `*Ribathul Quran — Student Fee Statement*`,
        `Student: ${studentName}${idLabel}`,
    ]
    if (isReceipt && lastPaidAmount && lastPaidAmount > 0) {
        if (lastPaidDate) lines.push(`Payment Date: ${shortDate(lastPaidDate)}`)
        const refParts = [
            lastReceiptNumber ? `Receipt: ${lastReceiptNumber}` : "",
            writtenReceiptNumber || "",
        ].filter(Boolean)
        lines.push(`Amount Paid: ${money(lastPaidAmount)}${methodLabel ? ` (${methodLabel})` : ""}`)
        if (refParts.length) lines.push(refParts.join(" · "))
        if (appliedItems && appliedItems.length > 0) {
            const summaryItems = appliedItems
                .slice(0, 4)
                .map(a => `${a.description || "Fee item"} (${money(a.amount)})`)
                .join(", ")
            lines.push(`Applied to: ${summaryItems}${appliedItems.length > 4 ? ` +${appliedItems.length - 4} more` : ""}`)
        }
        if (advanceCredit && advanceCredit > 0) {
            lines.push(`Advance Credit: ${money(advanceCredit)}`)
        }
    }
    if (totalDue > 0) {
        lines.push(`Pending Balance: ${money(totalDue)}${overdue && overdue > 0 ? ` (Overdue: ${money(overdue)})` : ""}`)
        if (!isReceipt && openItems && openItems.length > 0) {
            const dueList = openItems
                .slice(0, 4)
                .map(item => `${item.description} (${money(item.balance)})`)
                .join(", ")
            lines.push(`Open Dues: ${dueList}${openItems.length > 4 ? ` +${openItems.length - 4} more` : ""}`)
        }
        const upi = (accounts || []).find(a => a.is_active !== false && a.account_type?.toLowerCase() === "upi")
        if (upi?.details) lines.push(`UPI Payment ID: ${upi.details}`)
    } else {
        lines.push(`Status: All dues cleared.`)
    }
    if (!isReceipt && creditBalance && creditBalance > 0) {
        lines.push(`Advance Credit Balance: ${money(creditBalance)}`)
    }
    lines.push("")
    lines.push(isReceipt ? "_Please see the payment receipt image._" : "_Please see the fee statement image._")

    const targetPhone = normalizeWhatsAppPhone(phone)
    const encoded = encodeURIComponent(lines.join("\n"))
    return targetPhone
        ? `https://wa.me/${targetPhone}?text=${encoded}`
        : `https://wa.me/?text=${encoded}`
}

async function runWhatsAppImageShare({
    blob,
    filename,
    phone,
    waUrl,
    documentLabel,
}: {
    blob: Blob
    filename: string
    phone?: string | null
    waUrl: string
    documentLabel: string
}) {
    if (typeof window === "undefined") return
    let copied = false
    if (typeof navigator !== "undefined" && navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
        try {
            await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })])
            copied = true
        } catch {
            copied = false
        }
    }
    if (!copied) {
        triggerBlobDownload(blob, filename)
    }

    const cleanPhone = normalizeWhatsAppPhone(phone)
    const popup = window.open(waUrl, "_blank")
    if (popup) {
        popup.opener = null
    }

    if (copied) {
        if (cleanPhone) {
            toast.success(`${documentLabel} copied — press Ctrl+V in WhatsApp chat and click Send`)
        } else {
            toast.info(`${documentLabel} copied — pick parent in WhatsApp, press Ctrl+V, and click Send`)
        }
    } else if (cleanPhone) {
        toast.success(`${documentLabel} downloaded (${filename}) — attach it in WhatsApp chat and click Send`)
    } else {
        toast.info(`${documentLabel} downloaded (${filename}) — pick parent in WhatsApp and attach`)
    }

    if (!popup) {
        toast.warning("Allow popups if WhatsApp did not open automatically")
    }
}

export async function shareReceiptOnWhatsApp({
    student,
    payment,
    summary,
    accounts,
}: {
    student: FinanceStudentBalance
    payment: FinancePayment
    summary?: StudentFinanceAccount["summary"]
    accounts?: PaymentAccount[]
}) {
    const { blob, filename } = createFinanceReceiptImage({ student, payment, summary })
    const totalDue = summary ? summaryValue(summary, "total_due", "outstanding", "pending") : 0
    const overdue = summary ? summaryValue(summary, "overdue") : 0
    const waUrl = buildWhatsAppFinanceUrl({
        phone: student.phone,
        studentName: student.name,
        admNo: studentFinanceId(student),
        totalDue,
        overdue,
        lastReceiptNumber: payment.receipt_number,
        writtenReceiptNumber: formatFeeReceiptLabel(payment) || payment.written_receipt_number,
        lastPaidAmount: Number(payment.amount),
        lastPaidDate: payment.date || payment.created_at,
        methodLabel: formatPaymentTenders(payment),
        appliedItems: payment.allocations?.map(a => ({ description: a.description, amount: Number(a.amount || 0) })),
        advanceCredit: Number(payment.unapplied_amount || 0),
        accounts,
        shareMode: "receipt",
    })
    await runWhatsAppImageShare({
        blob,
        filename,
        phone: student.phone,
        waUrl,
        documentLabel: "Receipt image",
    })
}

export async function shareStatementOnWhatsApp({
    account,
    accounts,
}: {
    account: StudentFinanceAccount
    accounts?: PaymentAccount[]
}) {
    const { blob, filename } = createStudentStatementImage({ account })
    const totalDue = summaryValue(account.summary, "total_due", "outstanding", "pending")
    const overdue = summaryValue(account.summary, "overdue")
    const creditBalance = summaryValue(account.summary, "credit_balance", "credits")
    const waUrl = buildWhatsAppFinanceUrl({
        phone: account.student.phone,
        studentName: account.student.name,
        admNo: studentFinanceId(account.student),
        totalDue,
        overdue,
        creditBalance,
        openItems: account.open_items.map(i => ({ description: i.description, balance: Number(i.balance || 0) })),
        accounts,
        shareMode: "statement",
    })
    await runWhatsAppImageShare({
        blob,
        filename,
        phone: account.student.phone,
        waUrl,
        documentLabel: "Statement image",
    })
}
