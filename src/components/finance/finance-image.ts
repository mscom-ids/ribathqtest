import {
    type FinanceOpenItem,
    type FinancePayment,
    type FinanceStudentBalance,
    type StudentFinanceAccount,
    studentFinanceId,
} from "@/lib/finance-api"

const IST_TZ = "Asia/Kolkata"
const CARD_WIDTH = 960
const PADDING = 48
const INNER_WIDTH = CARD_WIDTH - (PADDING * 2)
const SCALE = 2
const FONT_FAMILY = '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif'

function formatCurrency(value?: number | string | null): string {
    const amount = typeof value === "string" ? Number(value) : Number(value || 0)
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(Number.isFinite(amount) ? amount : 0)
}

function parseDate(value?: string | null): Date | null {
    if (!value) return null
    const trimmed = String(value).trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const parsed = new Date(`${trimmed}T00:00:00+05:30`)
        return Number.isNaN(parsed.getTime()) ? null : parsed
    }
    const parsed = new Date(trimmed)
    return Number.isNaN(parsed.getTime()) ? null : parsed
}

function formatDate(value?: string | null): string {
    if (!value) return "—"
    const date = parseDate(value)
    if (!date) return String(value)
    return date.toLocaleDateString("en-IN", {
        timeZone: IST_TZ,
        day: "numeric",
        month: "short",
        year: "numeric",
    })
}

function formatDateTime(value?: string | null): string {
    if (!value) return "—"
    const date = parseDate(value)
    if (!date) return String(value)
    return date.toLocaleString("en-IN", {
        timeZone: IST_TZ,
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    })
}

function summaryNum(summary: StudentFinanceAccount["summary"] | undefined, ...keys: Array<keyof StudentFinanceAccount["summary"]>): number {
    for (const key of keys) {
        const val = Number(summary?.[key])
        if (Number.isFinite(val)) return val
    }
    return 0
}

function formatTenders(payment: Pick<FinancePayment, "method" | "payment_method" | "account_name" | "splits">): string {
    if (payment.splits && payment.splits.length > 0) {
        return payment.splits
            .map(split => {
                const label = split.method === "cash"
                    ? "By Hand (Cash)"
                    : `${String(split.method || "").toUpperCase()}${split.account_name ? ` · ${split.account_name}` : ""}`
                return `${label}: ${formatCurrency(split.amount)}`
            })
            .join(" + ")
    }
    const raw = String(payment.method || payment.payment_method || "cash").toUpperCase()
    const base = raw === "CASH" ? "BY HAND (CASH)" : raw
    return payment.account_name ? `${base} · ${payment.account_name}` : base
}

function formatFeeReceiptText(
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

function sanitizeImageFilename(raw: string, fallback: string): string {
    const clean = String(raw || "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "")
    const base = clean || fallback
    return base.toLowerCase().endsWith(".png") ? base : `${base}.png`
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, font: string): string[] {
    ctx.font = font
    const normalized = String(text || "").replace(/\s+/g, " ").trim()
    if (!normalized) return [""]
    const words = normalized.split(" ")
    const lines: string[] = []
    let current = ""

    const pushLongWord = (word: string) => {
        let part = ""
        for (const ch of word) {
            if (ctx.measureText(part + ch).width > maxWidth && part.length > 0) {
                lines.push(part)
                part = ch
            } else {
                part += ch
            }
        }
        return part
    }

    for (const word of words) {
        const candidate = current ? `${current} ${word}` : word
        if (ctx.measureText(candidate).width <= maxWidth) {
            current = candidate
        } else {
            if (current) lines.push(current)
            if (ctx.measureText(word).width <= maxWidth) {
                current = word
            } else {
                current = pushLongWord(word)
            }
        }
    }
    if (current) lines.push(current)
    return lines
}

function drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
    fill?: string,
    stroke?: string,
    lineWidth = 1.5,
) {
    const r = Math.min(radius, width / 2, height / 2)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + width - r, y)
    ctx.quadraticCurveTo(x + width, y, x + width, y + r)
    ctx.lineTo(x + width, y + height - r)
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
    ctx.lineTo(x + r, y + height)
    ctx.quadraticCurveTo(x, y + height, x, y + height - r)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
    if (fill) {
        ctx.fillStyle = fill
        ctx.fill()
    }
    if (stroke) {
        ctx.strokeStyle = stroke
        ctx.lineWidth = lineWidth
        ctx.stroke()
    }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Blob {
    const dataUrl = canvas.toDataURL("image/png")
    const [, base64 = ""] = dataUrl.split(",")
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: "image/png" })
}

function createMeasureContext() {
    const canvas = document.createElement("canvas")
    canvas.width = CARD_WIDTH
    canvas.height = 100
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas rendering is unavailable in this browser")
    return ctx
}

function finalizeCanvas(totalHeight: number, render: (ctx: CanvasRenderingContext2D) => void): Blob {
    const canvas = document.createElement("canvas")
    canvas.width = CARD_WIDTH * SCALE
    canvas.height = Math.ceil(totalHeight) * SCALE
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas rendering is unavailable in this browser")
    ctx.scale(SCALE, SCALE)
    ctx.textBaseline = "top"
    render(ctx)
    return canvasToPngBlob(canvas)
}

function drawReceiptCard({
    student,
    payment,
    summary,
}: {
    student: FinanceStudentBalance
    payment: FinancePayment
    summary?: StudentFinanceAccount["summary"]
}): Blob {
    const measure = createMeasureContext()
    const admNo = studentFinanceId(student) || "—"
    const classLabel = [student.standard, student.division].filter(Boolean).join(" ") || "—"
    const receiptNo = payment.receipt_number || payment.id.slice(0, 8)
    const feeReceiptLabel = formatFeeReceiptText(payment)
    const methodSummary = formatTenders(payment)
    const reversed = payment.status === "reversed"
    const splits = payment.splits || []
    const allocations = payment.allocations || []
    const unapplied = Number(payment.unapplied_amount || 0)
    const refunded = Number(payment.refunded_amount || 0)
    const pendingDue = summary ? summaryNum(summary, "total_due", "outstanding", "pending") : null
    const overdue = summary ? summaryNum(summary, "overdue") : 0

    const rowFont = `500 17px ${FONT_FAMILY}`
    const noteFont = `400 15px ${FONT_FAMILY}`
    const tenderLines = wrapLines(measure, methodSummary, INNER_WIDTH - 48, `600 17px ${FONT_FAMILY}`)
    const allocationData = allocations.map(a => ({
        lines: wrapLines(measure, a.description || "Fee item", INNER_WIDTH - 200, rowFont),
        amount: formatCurrency(a.amount),
    }))
    if (allocationData.length === 0) {
        allocationData.push({
            lines: wrapLines(
                measure,
                `Payment received (${payment.allocation_status === "legacy_snapshot" ? "historical snapshot" : "unallocated"})`,
                INNER_WIDTH - 200,
                rowFont,
            ),
            amount: formatCurrency(payment.amount),
        })
    }
    if (unapplied > 0) {
        allocationData.push({
            lines: ["Advance credit held on account"],
            amount: formatCurrency(unapplied),
        })
    }
    if (refunded > 0) {
        allocationData.push({
            lines: ["Refunded from advance credit"],
            amount: formatCurrency(refunded),
        })
    }

    const splitData = splits.map(sp => ({
        lines: wrapLines(
            measure,
            `${sp.method === "cash" ? "By Hand (Cash)" : `${String(sp.method).toUpperCase()}${sp.account_name ? ` · ${sp.account_name}` : ""}`}${sp.reference_number ? ` · Ref: ${sp.reference_number}` : ""}`,
            INNER_WIDTH - 200,
            rowFont,
        ),
        amount: formatCurrency(sp.amount),
    }))

    const noteLines = payment.notes ? wrapLines(measure, `Notes: ${payment.notes}`, INNER_WIDTH - 32, noteFont) : []
    const reversalLines = reversed && payment.reversal_reason
        ? wrapLines(measure, `Reversal Reason: ${payment.reversal_reason}`, INNER_WIDTH - 32, noteFont)
        : []

    // Calculate total card height symmetrically with render steps
    const headerH = 104
    const heroHCalc = 112 + (tenderLines.length * 22)
    const infoHCalc = feeReceiptLabel ? 156 : 116
    const splitSectionH = splitData.length > 0
        ? 28 + 40 + splitData.reduce((sum, r) => sum + 24 + (r.lines.length * 22), 0) + 20
        : 0
    const allocSectionH = 28 + 40 + allocationData.reduce((sum, r) => sum + 24 + (r.lines.length * 22), 0) + 20
    const pendingH = pendingDue !== null ? 68 : 0
    const noteSectionH = noteLines.length > 0 ? 36 + (noteLines.length * 22) : 0
    const revSectionH = reversalLines.length > 0 ? 36 + (reversalLines.length * 22) : 0
    const h = PADDING + headerH + heroHCalc + 22 + infoHCalc + 22 + splitSectionH + allocSectionH + pendingH + noteSectionH + revSectionH + 72

    return finalizeCanvas(h, ctx => {
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, CARD_WIDTH, h)

        // Accent top stripe
        ctx.fillStyle = reversed ? "#e11d48" : "#059669"
        ctx.fillRect(0, 0, CARD_WIDTH, 10)

        let y = PADDING

        // Header left
        ctx.fillStyle = "#0f172a"
        ctx.font = `800 30px ${FONT_FAMILY}`
        ctx.fillText("Ribathul Quran", PADDING, y)
        ctx.fillStyle = "#64748b"
        ctx.font = `500 17px ${FONT_FAMILY}`
        ctx.fillText("Official Fee Payment Receipt", PADDING, y + 38)

        // Header right badge + receipt refs
        const badgeText = reversed ? "REVERSED" : "PAID RECEIPT"
        ctx.font = `700 14px ${FONT_FAMILY}`
        const badgeW = ctx.measureText(badgeText).width + 28
        drawRoundedRect(
            ctx,
            CARD_WIDTH - PADDING - badgeW,
            y,
            badgeW,
            30,
            15,
            reversed ? "#fff1f2" : "#ecfdf5",
            reversed ? "#fecdd3" : "#a7f3d0",
        )
        ctx.fillStyle = reversed ? "#be123c" : "#047857"
        ctx.fillText(badgeText, CARD_WIDTH - PADDING - badgeW + 14, y + 8)

        ctx.textAlign = "right"
        ctx.fillStyle = "#0f172a"
        ctx.font = `700 17px ${FONT_FAMILY}`
        ctx.fillText(`Receipt ${receiptNo}`, CARD_WIDTH - PADDING, y + 38)
        ctx.textAlign = "left"

        y += 82
        ctx.fillStyle = "#e2e8f0"
        ctx.fillRect(PADDING, y, INNER_WIDTH, 1.5)
        y += 22

        // Hero amount card
        const heroH = 112 + (tenderLines.length * 22)
        drawRoundedRect(
            ctx,
            PADDING,
            y,
            INNER_WIDTH,
            heroH,
            18,
            reversed ? "#fff1f2" : "#ecfdf5",
            reversed ? "#fecdd3" : "#a7f3d0",
        )
        ctx.fillStyle = reversed ? "#be123c" : "#047857"
        ctx.font = `700 14px ${FONT_FAMILY}`
        ctx.fillText(reversed ? "AMOUNT REVERSED" : "AMOUNT PAID", PADDING + 24, y + 20)

        ctx.fillStyle = "#0f172a"
        ctx.font = `900 44px ${FONT_FAMILY}`
        ctx.fillText(formatCurrency(payment.amount), PADDING + 24, y + 44)

        ctx.fillStyle = "#334155"
        ctx.font = `600 17px ${FONT_FAMILY}`
        tenderLines.forEach((line, i) => {
            ctx.fillText(line, PADDING + 24, y + 98 + (i * 22))
        })
        y += heroH + 22

        // Student info box
        const infoH = feeReceiptLabel ? 156 : 116
        drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, infoH, 16, "#f8fafc", "#e2e8f0")
        const leftX = PADDING + 22
        const rightX = PADDING + (INNER_WIDTH / 2) + 12

        const drawInfoPair = (label: string, val: string, x: number, rowY: number, maxW: number) => {
            ctx.fillStyle = "#64748b"
            ctx.font = `600 13px ${FONT_FAMILY}`
            ctx.fillText(label.toUpperCase(), x, rowY)
            ctx.fillStyle = "#0f172a"
            ctx.font = `700 17px ${FONT_FAMILY}`
            const clipped = wrapLines(ctx, val, maxW, `700 17px ${FONT_FAMILY}`)[0] || "—"
            ctx.fillText(clipped, x, rowY + 18)
        }
        drawInfoPair("Student", student.name, leftX, y + 18, (INNER_WIDTH / 2) - 40)
        drawInfoPair("Admission No", admNo, rightX, y + 18, (INNER_WIDTH / 2) - 40)
        drawInfoPair("Class", classLabel, leftX, y + 64, (INNER_WIDTH / 2) - 40)
        drawInfoPair("Payment Date", formatDate(payment.date || payment.created_at), rightX, y + 64, (INNER_WIDTH / 2) - 40)
        if (feeReceiptLabel) {
            drawInfoPair("Fee Book Reference", feeReceiptLabel, leftX, y + 108, INNER_WIDTH - 48)
        }
        y += infoH + 22

        const drawSectionTable = (title: string, rows: Array<{ lines: string[]; amount: string }>) => {
            ctx.fillStyle = "#334155"
            ctx.font = `700 15px ${FONT_FAMILY}`
            ctx.fillText(title.toUpperCase(), PADDING, y)
            y += 28

            const tableH = 40 + rows.reduce((sum, r) => sum + 24 + (r.lines.length * 22), 0)
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, tableH, 14, "#ffffff", "#e2e8f0")
            ctx.fillStyle = "#f1f5f9"
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, 40, 14, "#f1f5f9")
            ctx.fillRect(PADDING, y + 26, INNER_WIDTH, 14)

            ctx.fillStyle = "#475569"
            ctx.font = `700 13px ${FONT_FAMILY}`
            ctx.fillText("DESCRIPTION", PADDING + 20, y + 14)
            ctx.textAlign = "right"
            ctx.fillText("AMOUNT", CARD_WIDTH - PADDING - 20, y + 14)
            ctx.textAlign = "left"

            let ry = y + 40
            rows.forEach((row, idx) => {
                const rowH = 24 + (row.lines.length * 22)
                if (idx > 0) {
                    ctx.fillStyle = "#e2e8f0"
                    ctx.fillRect(PADDING + 16, ry, INNER_WIDTH - 32, 1)
                }
                ctx.fillStyle = "#0f172a"
                ctx.font = rowFont
                row.lines.forEach((line, lIdx) => {
                    ctx.fillText(line, PADDING + 20, ry + 12 + (lIdx * 22))
                })
                ctx.textAlign = "right"
                ctx.font = `700 17px ${FONT_FAMILY}`
                ctx.fillText(row.amount, CARD_WIDTH - PADDING - 20, ry + 12)
                ctx.textAlign = "left"
                ry += rowH
            })
            y += tableH + 20
        }

        if (splitData.length > 0) {
            drawSectionTable("Payment Split Breakdown", splitData)
        }
        drawSectionTable("Applied to Dues", allocationData)

        if (pendingDue !== null) {
            const cleared = pendingDue <= 0
            drawRoundedRect(
                ctx,
                PADDING,
                y,
                INNER_WIDTH,
                50,
                14,
                cleared ? "#f0fdf4" : "#fff1f2",
                cleared ? "#bbf7d0" : "#fecdd3",
            )
            ctx.fillStyle = cleared ? "#166534" : "#9f1239"
            ctx.font = `700 16px ${FONT_FAMILY}`
            const msg = cleared
                ? "Account Status: All dues cleared"
                : `Remaining Pending Balance: ${formatCurrency(pendingDue)}${overdue > 0 ? ` (Overdue: ${formatCurrency(overdue)})` : ""}`
            ctx.fillText(msg, PADDING + 20, y + 17)
            y += 68
        }

        if (noteLines.length > 0) {
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, 22 + (noteLines.length * 22), 12, "#f8fafc", "#e2e8f0")
            ctx.fillStyle = "#475569"
            ctx.font = noteFont
            noteLines.forEach((line, i) => ctx.fillText(line, PADDING + 16, y + 11 + (i * 22)))
            y += 36 + (noteLines.length * 22)
        }

        if (reversalLines.length > 0) {
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, 22 + (reversalLines.length * 22), 12, "#fff1f2", "#fecdd3")
            ctx.fillStyle = "#be123c"
            ctx.font = noteFont
            reversalLines.forEach((line, i) => ctx.fillText(line, PADDING + 16, y + 11 + (i * 22)))
            y += 36 + (reversalLines.length * 22)
        }

        // Footer
        ctx.fillStyle = "#e2e8f0"
        ctx.fillRect(PADDING, y + 6, INNER_WIDTH, 1.5)
        ctx.fillStyle = "#64748b"
        ctx.font = `500 14px ${FONT_FAMILY}`
        ctx.fillText(`Generated ${formatDateTime(new Date().toISOString())} IST`, PADDING, y + 24)
        ctx.textAlign = "right"
        ctx.fillText("Ribathul Quran Finance Desk", CARD_WIDTH - PADDING, y + 24)
        ctx.textAlign = "left"
    })
}

function drawStatementCard({ account }: { account: StudentFinanceAccount }): Blob {
    const measure = createMeasureContext()
    const { student, summary, open_items, payments, active_fee_rule } = account
    const admNo = studentFinanceId(student) || "—"
    const classLabel = [student.standard, student.division].filter(Boolean).join(" ")
    const totalDue = summaryNum(summary, "total_due", "outstanding", "pending")
    const overdue = summaryNum(summary, "overdue")
    const credit = summaryNum(summary, "credit_balance", "credits")

    const rowFont = `500 16px ${FONT_FAMILY}`
    const visibleDues = open_items.slice(0, 15).map((item: FinanceOpenItem) => ({
        lines: wrapLines(measure, item.description || "Fee item", INNER_WIDTH - 290, rowFont),
        due: item.due_date ? formatDate(item.due_date) : "—",
        balance: formatCurrency(item.balance),
    }))
    const extraDues = Math.max(0, open_items.length - visibleDues.length)

    const visiblePayments = payments.slice(0, 10).map((p: FinancePayment) => {
        const feeText = formatFeeReceiptText(p)
        const ref = feeText ? `${p.receipt_number || "Payment"} · ${feeText}` : (p.receipt_number || "Payment")
        return {
            date: formatDate(p.date || p.created_at),
            lines: wrapLines(measure, `${ref} (${formatTenders(p)})`, INNER_WIDTH - 280, rowFont),
            amount: formatCurrency(p.amount),
            reversed: p.status === "reversed",
        }
    })

    const headerH = 104
    const kpisSectionH = 108
    const feeRuleH = active_fee_rule ? 52 : 0
    const duesSectionH = 28 + (visibleDues.length === 0
        ? 64
        : 40 + visibleDues.reduce((s, r) => s + 22 + (r.lines.length * 20), 0) + (extraDues > 0 ? 32 : 0) + 24)
    const paySectionH = 28 + (visiblePayments.length === 0
        ? 64
        : 40 + visiblePayments.reduce((s, r) => s + 22 + (r.lines.length * 20), 0) + 24)
    const h = PADDING + headerH + kpisSectionH + feeRuleH + duesSectionH + paySectionH + 72

    return finalizeCanvas(h, ctx => {
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, CARD_WIDTH, h)
        ctx.fillStyle = "#0f172a"
        ctx.fillRect(0, 0, CARD_WIDTH, 10)

        let y = PADDING

        // Header
        ctx.fillStyle = "#0f172a"
        ctx.font = `800 30px ${FONT_FAMILY}`
        ctx.fillText("Ribathul Quran", PADDING, y)
        ctx.fillStyle = "#64748b"
        ctx.font = `500 17px ${FONT_FAMILY}`
        ctx.fillText("Student Finance Statement", PADDING, y + 38)

        ctx.textAlign = "right"
        ctx.fillStyle = "#0f172a"
        ctx.font = `800 20px ${FONT_FAMILY}`
        ctx.fillText(student.name, CARD_WIDTH - PADDING, y + 4)
        ctx.fillStyle = "#475569"
        ctx.font = `600 16px ${FONT_FAMILY}`
        ctx.fillText([admNo, classLabel].filter(Boolean).join(" · "), CARD_WIDTH - PADDING, y + 34)
        ctx.textAlign = "left"

        y += 82
        ctx.fillStyle = "#e2e8f0"
        ctx.fillRect(PADDING, y, INNER_WIDTH, 1.5)
        y += 22

        // 3 KPI cards
        const kpiGap = 16
        const kpiW = (INNER_WIDTH - (kpiGap * 2)) / 3
        const kpiH = 88
        const kpis = [
            {
                label: "TOTAL DUE",
                value: formatCurrency(totalDue),
                bg: "#f8fafc",
                border: "#e2e8f0",
                labelColor: "#475569",
                valueColor: "#0f172a",
            },
            {
                label: "OVERDUE",
                value: formatCurrency(overdue),
                bg: overdue > 0 ? "#fff1f2" : "#f8fafc",
                border: overdue > 0 ? "#fecdd3" : "#e2e8f0",
                labelColor: overdue > 0 ? "#be123c" : "#475569",
                valueColor: overdue > 0 ? "#be123c" : "#0f172a",
            },
            {
                label: "ADVANCE CREDIT",
                value: formatCurrency(credit),
                bg: credit > 0 ? "#ecfdf5" : "#f8fafc",
                border: credit > 0 ? "#a7f3d0" : "#e2e8f0",
                labelColor: credit > 0 ? "#047857" : "#475569",
                valueColor: credit > 0 ? "#047857" : "#0f172a",
            },
        ]
        kpis.forEach((kpi, i) => {
            const kx = PADDING + (i * (kpiW + kpiGap))
            drawRoundedRect(ctx, kx, y, kpiW, kpiH, 16, kpi.bg, kpi.border)
            ctx.fillStyle = kpi.labelColor
            ctx.font = `700 13px ${FONT_FAMILY}`
            ctx.fillText(kpi.label, kx + 18, y + 18)
            ctx.fillStyle = kpi.valueColor
            ctx.font = `800 26px ${FONT_FAMILY}`
            ctx.fillText(kpi.value, kx + 18, y + 44)
        })
        y += kpiH + 20

        if (active_fee_rule) {
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, 38, 12, "#f8fafc", "#e2e8f0")
            ctx.fillStyle = "#334155"
            ctx.font = `600 15px ${FONT_FAMILY}`
            ctx.fillText(
                `Monthly Fee Rule: ${formatCurrency(active_fee_rule.amount)}/month (${active_fee_rule.label || active_fee_rule.source || "Schedule"})`,
                PADDING + 16,
                y + 11,
            )
            y += 52
        }

        // Open dues
        ctx.fillStyle = "#334155"
        ctx.font = `700 15px ${FONT_FAMILY}`
        ctx.fillText(`OPEN DUES (${open_items.length})`, PADDING, y)
        y += 28

        if (visibleDues.length === 0) {
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, 52, 14, "#f0fdf4", "#bbf7d0")
            ctx.fillStyle = "#166534"
            ctx.font = `700 16px ${FONT_FAMILY}`
            ctx.fillText("No open dues — all cleared.", PADDING + 20, y + 18)
            y += 64
        } else {
            const duesH = 40 + visibleDues.reduce((s, r) => s + 22 + (r.lines.length * 20), 0)
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, duesH, 14, "#ffffff", "#e2e8f0")
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, 40, 14, "#f1f5f9")
            ctx.fillRect(PADDING, y + 26, INNER_WIDTH, 14)

            ctx.fillStyle = "#475569"
            ctx.font = `700 13px ${FONT_FAMILY}`
            ctx.fillText("ITEM", PADDING + 20, y + 14)
            ctx.fillText("DUE DATE", CARD_WIDTH - PADDING - 240, y + 14)
            ctx.textAlign = "right"
            ctx.fillText("BALANCE", CARD_WIDTH - PADDING - 20, y + 14)
            ctx.textAlign = "left"

            let ry = y + 40
            visibleDues.forEach((row, idx) => {
                const rowH = 22 + (row.lines.length * 20)
                if (idx > 0) {
                    ctx.fillStyle = "#e2e8f0"
                    ctx.fillRect(PADDING + 16, ry, INNER_WIDTH - 32, 1)
                }
                ctx.fillStyle = "#0f172a"
                ctx.font = rowFont
                row.lines.forEach((l, lIdx) => ctx.fillText(l, PADDING + 20, ry + 11 + (lIdx * 20)))
                ctx.fillStyle = "#475569"
                ctx.fillText(row.due, CARD_WIDTH - PADDING - 240, ry + 11)
                ctx.textAlign = "right"
                ctx.fillStyle = "#0f172a"
                ctx.font = `700 16px ${FONT_FAMILY}`
                ctx.fillText(row.balance, CARD_WIDTH - PADDING - 20, ry + 11)
                ctx.textAlign = "left"
                ry += rowH
            })
            y += duesH
            if (extraDues > 0) {
                ctx.fillStyle = "#64748b"
                ctx.font = `500 14px ${FONT_FAMILY}`
                ctx.fillText(`+ ${extraDues} more open items included in total balance`, PADDING + 6, y + 10)
                y += 32
            }
            y += 24
        }

        // Recent payments
        ctx.fillStyle = "#334155"
        ctx.font = `700 15px ${FONT_FAMILY}`
        ctx.fillText(`RECENT PAYMENTS (${payments.length})`, PADDING, y)
        y += 28

        if (visiblePayments.length === 0) {
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, 52, 14, "#f8fafc", "#e2e8f0")
            ctx.fillStyle = "#64748b"
            ctx.font = `600 16px ${FONT_FAMILY}`
            ctx.fillText("No payments recorded yet.", PADDING + 20, y + 18)
            y += 64
        } else {
            const payH = 40 + visiblePayments.reduce((s, r) => s + 22 + (r.lines.length * 20), 0)
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, payH, 14, "#ffffff", "#e2e8f0")
            drawRoundedRect(ctx, PADDING, y, INNER_WIDTH, 40, 14, "#f1f5f9")
            ctx.fillRect(PADDING, y + 26, INNER_WIDTH, 14)

            ctx.fillStyle = "#475569"
            ctx.font = `700 13px ${FONT_FAMILY}`
            ctx.fillText("DATE", PADDING + 20, y + 14)
            ctx.fillText("RECEIPT & METHOD", PADDING + 140, y + 14)
            ctx.textAlign = "right"
            ctx.fillText("AMOUNT", CARD_WIDTH - PADDING - 20, y + 14)
            ctx.textAlign = "left"

            let ry = y + 40
            visiblePayments.forEach((row, idx) => {
                const rowH = 22 + (row.lines.length * 20)
                if (idx > 0) {
                    ctx.fillStyle = "#e2e8f0"
                    ctx.fillRect(PADDING + 16, ry, INNER_WIDTH - 32, 1)
                }
                ctx.fillStyle = "#475569"
                ctx.font = rowFont
                ctx.fillText(row.date, PADDING + 20, ry + 11)
                ctx.fillStyle = row.reversed ? "#be123c" : "#0f172a"
                row.lines.forEach((l, lIdx) => ctx.fillText(l, PADDING + 140, ry + 11 + (lIdx * 20)))
                ctx.textAlign = "right"
                ctx.fillStyle = row.reversed ? "#be123c" : "#047857"
                ctx.font = `700 16px ${FONT_FAMILY}`
                ctx.fillText(row.reversed ? `${row.amount} (Rev)` : row.amount, CARD_WIDTH - PADDING - 20, ry + 11)
                ctx.textAlign = "left"
                ry += rowH
            })
            y += payH + 24
        }

        // Footer
        ctx.fillStyle = "#e2e8f0"
        ctx.fillRect(PADDING, y + 6, INNER_WIDTH, 1.5)
        ctx.fillStyle = "#64748b"
        ctx.font = `500 14px ${FONT_FAMILY}`
        ctx.fillText(`Generated ${formatDateTime(new Date().toISOString())} IST`, PADDING, y + 24)
        ctx.textAlign = "right"
        ctx.fillText("Ribathul Quran Finance Desk", CARD_WIDTH - PADDING, y + 24)
        ctx.textAlign = "left"
    })
}

export function createFinanceReceiptImage({
    student,
    payment,
    summary,
}: {
    student: FinanceStudentBalance
    payment: FinancePayment
    summary?: StudentFinanceAccount["summary"]
}) {
    const receiptNo = payment.receipt_number || payment.id.slice(0, 8)
    const filename = sanitizeImageFilename(`Receipt-${receiptNo}.png`, "Receipt.png")
    const blob = drawReceiptCard({ student, payment, summary })
    return { blob, filename }
}

export function createStudentStatementImage({ account }: { account: StudentFinanceAccount }) {
    const idOrName = studentFinanceId(account.student) || account.student.name
    const filename = sanitizeImageFilename(`Statement-${idOrName}.png`, "Statement.png")
    const blob = drawStatementCard({ account })
    return { blob, filename }
}
