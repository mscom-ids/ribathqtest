import {
    type FinanceOpenItem,
    type FinancePayment,
    type FinanceStudentBalance,
    type StudentFinanceAccount,
    studentFinanceId,
} from "@/lib/finance-api"

const IST_TZ = "Asia/Kolkata"
const A4_WIDTH = 595.28
const A4_HEIGHT = 841.89
const PAGE_MARGIN = 40
const CONTENT_WIDTH = A4_WIDTH - (PAGE_MARGIN * 2)

type TextAlign = "left" | "right" | "center"

export type PdfTableColumn = {
    label: string
    width: number
    align?: TextAlign
}

function pdfPlain(value: unknown): string {
    return String(value ?? "")
        .replace(/\u20B9/g, "Rs. ")
        .replace(/[\u00B7\u2022]/g, " - ")
        .replace(/[\u2013\u2014]/g, "-")
        .normalize("NFKD")
        .replace(/[^\x20-\x7E]/g, "")
        .replace(/\s+/g, " ")
        .trim()
}

function escapePdfLiteral(text: string): string {
    return text
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)")
}

function formatPdfMoney(value?: number | string | null): string {
    const num = typeof value === "string" ? Number(value) : Number(value || 0)
    const formatted = new Intl.NumberFormat("en-IN", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(Number.isFinite(num) ? num : 0)
    return `Rs. ${formatted}`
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

function formatPdfDate(value?: string | null): string {
    if (!value) return "-"
    const date = parseDate(value)
    if (!date) return pdfPlain(value)
    return date.toLocaleDateString("en-IN", {
        timeZone: IST_TZ,
        day: "numeric",
        month: "short",
        year: "numeric",
    })
}

function formatPdfDateTime(value?: string | null): string {
    if (!value) return "-"
    const date = parseDate(value)
    if (!date) return pdfPlain(value)
    return date.toLocaleString("en-IN", {
        timeZone: IST_TZ,
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    })
}

function formatPdfSummaryValue(summary: StudentFinanceAccount["summary"], ...keys: Array<keyof StudentFinanceAccount["summary"]>): number {
    for (const key of keys) {
        const value = Number(summary?.[key])
        if (Number.isFinite(value)) return value
    }
    return 0
}

function formatPdfTenders(payment: Pick<FinancePayment, "method" | "payment_method" | "account_name" | "splits">): string {
    if (payment.splits && payment.splits.length > 0) {
        return payment.splits
            .map(split => {
                const label = split.method === "cash"
                    ? "By Hand (Cash)"
                    : `${String(split.method || "").toUpperCase()}${split.account_name ? ` - ${split.account_name}` : ""}`
                return `${label}: ${formatPdfMoney(split.amount)}`
            })
            .join(" + ")
    }
    const raw = String(payment.method || payment.payment_method || "cash").toUpperCase()
    const base = raw === "CASH" ? "BY HAND (CASH)" : raw
    return payment.account_name ? `${base} - ${payment.account_name}` : base
}

function formatPdfFeeReceiptLabel(
    payment: Pick<FinancePayment, "fee_receipt_number" | "fee_receipt_book_number" | "written_receipt_number">,
): string | null {
    if (payment.fee_receipt_number != null && payment.fee_receipt_book_number != null) {
        return `Fee Receipt #${payment.fee_receipt_number} - Book #${payment.fee_receipt_book_number}`
    }
    const legacy = String(payment.written_receipt_number || "").trim()
    if (!legacy) return null
    const pair = legacy.match(/^([0-9]+)\s*\/\s*([0-9]+)$/)
    if (pair) return `Fee Receipt #${pair[1]} - Book #${pair[2]}`
    return `Book #${legacy}`
}

function sanitizePdfFilename(raw: string, fallback: string): string {
    const clean = pdfPlain(raw).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "")
    const base = clean || fallback
    return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`
}

function estimateTextWidth(text: string, fontSize: number, bold = false): number {
    return text.length * fontSize * (bold ? 0.55 : 0.52)
}

function wrapTextLines(value: unknown, maxWidth: number, fontSize: number, bold = false): string[] {
    const text = pdfPlain(value)
    if (!text) return [""]
    const maxChars = Math.max(4, Math.floor((maxWidth - 4) / (fontSize * (bold ? 0.55 : 0.52))))
    if (text.length <= maxChars) return [text]

    const words = text.split(" ")
    const lines: string[] = []
    let current = ""
    for (const word of words) {
        if (!current) {
            if (word.length <= maxChars) {
                current = word
            } else {
                lines.push(word.slice(0, maxChars - 1) + "-")
                current = word.slice(maxChars - 1)
            }
            continue
        }
        const candidate = `${current} ${word}`
        if (candidate.length <= maxChars) {
            current = candidate
        } else {
            lines.push(current)
            if (word.length <= maxChars) {
                current = word
            } else {
                lines.push(word.slice(0, maxChars - 1) + "-")
                current = word.slice(maxChars - 1)
            }
        }
    }
    if (current) lines.push(current)
    return lines
}

class PdfCanvas {
    private pages: string[][] = [[]]
    public y = A4_HEIGHT - PAGE_MARGIN

    private get commands(): string[] {
        return this.pages[this.pages.length - 1]
    }

    ensureSpace(neededHeight: number) {
        if (this.y - neededHeight < 48) {
            this.pages.push([])
            this.y = A4_HEIGHT - PAGE_MARGIN
        }
    }

    rect(x: number, bottomY: number, width: number, height: number, fillRgb?: string, strokeRgb?: string, lineWidth = 0.6) {
        if (fillRgb && strokeRgb) {
            this.commands.push(`${fillRgb} rg ${strokeRgb} RG ${lineWidth} w ${x.toFixed(2)} ${bottomY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re B`)
        } else if (fillRgb) {
            this.commands.push(`${fillRgb} rg ${x.toFixed(2)} ${bottomY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`)
        } else if (strokeRgb) {
            this.commands.push(`${strokeRgb} RG ${lineWidth} w ${x.toFixed(2)} ${bottomY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re S`)
        }
    }

    line(x1: number, y1: number, x2: number, y2: number, strokeRgb = "0.80 0.84 0.89", lineWidth = 0.6) {
        this.commands.push(`${strokeRgb} RG ${lineWidth} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`)
    }

    text(
        rawValue: unknown,
        x: number,
        y: number,
        options: { size?: number; bold?: boolean; rgb?: string; align?: TextAlign; width?: number } = {},
    ) {
        const size = options.size ?? 9
        const bold = Boolean(options.bold)
        const rgb = options.rgb ?? "0.06 0.09 0.16"
        const align = options.align ?? "left"
        const clean = pdfPlain(rawValue)
        const safe = escapePdfLiteral(clean)
        const estW = estimateTextWidth(clean, size, bold)

        let drawX = x
        if (align === "right" && options.width != null) {
            drawX = Math.max(x, x + options.width - estW)
        } else if (align === "center" && options.width != null) {
            drawX = Math.max(x, x + ((options.width - estW) / 2))
        }

        this.commands.push(
            `${rgb} rg BT /${bold ? "F2" : "F1"} ${size} Tf ${drawX.toFixed(2)} ${y.toFixed(2)} Td (${safe}) Tj ET`,
        )
    }

    sectionTitle(title: string) {
        this.ensureSpace(24)
        this.y -= 8
        this.text(title.toUpperCase(), PAGE_MARGIN, this.y, { size: 9, bold: true, rgb: "0.20 0.25 0.33" })
        this.y -= 8
    }

    table(columns: PdfTableColumn[], rows: string[][], emptyMessage: string) {
        const totalWidth = columns.reduce((sum, col) => sum + col.width, 0)
        const headerHeight = 22
        const fontSize = 8.5
        const lineHeight = 11

        const drawHeader = () => {
            this.ensureSpace(headerHeight + 24)
            const bottom = this.y - headerHeight
            this.rect(PAGE_MARGIN, bottom, totalWidth, headerHeight, "0.95 0.96 0.98", "0.80 0.84 0.89", 0.5)
            let cx = PAGE_MARGIN
            for (const col of columns) {
                const textX = cx + 6
                const usableW = col.width - 12
                this.text(col.label.toUpperCase(), textX, bottom + 7, {
                    size: 7.5,
                    bold: true,
                    rgb: "0.28 0.33 0.41",
                    align: col.align ?? "left",
                    width: usableW,
                })
                cx += col.width
            }
            this.y = bottom
        }

        drawHeader()

        if (rows.length === 0) {
            const emptyH = 22
            this.rect(PAGE_MARGIN, this.y - emptyH, totalWidth, emptyH, "1 1 1", "0.88 0.91 0.94", 0.5)
            this.text(emptyMessage, PAGE_MARGIN + 8, this.y - 14, { size: 8.5, rgb: "0.39 0.45 0.55" })
            this.y -= emptyH + 6
            return
        }

        rows.forEach((row, index) => {
            const wrappedCells = columns.map((col, colIdx) =>
                wrapTextLines(row[colIdx] ?? "", col.width - 12, fontSize, false),
            )
            const maxLines = Math.max(1, ...wrappedCells.map(lines => lines.length))
            const rowHeight = Math.max(20, (maxLines * lineHeight) + 9)

            if (this.y - rowHeight < 48) {
                this.pages.push([])
                this.y = A4_HEIGHT - PAGE_MARGIN
                drawHeader()
            }

            const bottom = this.y - rowHeight
            const fill = index % 2 === 1 ? "0.98 0.99 1" : "1 1 1"
            this.rect(PAGE_MARGIN, bottom, totalWidth, rowHeight, fill, "0.88 0.91 0.94", 0.4)

            let cx = PAGE_MARGIN
            columns.forEach((col, colIdx) => {
                const lines = wrappedCells[colIdx]
                lines.forEach((lineText, lineIdx) => {
                    const lineY = this.y - 13 - (lineIdx * lineHeight)
                    this.text(lineText, cx + 6, lineY, {
                        size: fontSize,
                        rgb: "0.06 0.09 0.16",
                        align: col.align ?? "left",
                        width: col.width - 12,
                    })
                })
                cx += col.width
            })
            this.y = bottom
        })
        this.y -= 8
    }

    buildBytes(footerRight: string): Uint8Array {
        const stamp = formatPdfDateTime(new Date().toISOString())
        const pageCount = this.pages.length
        const objects: string[] = []
        const addObj = (body: string) => {
            objects.push(body)
            return objects.length
        }

        const catalogId = addObj("")
        const pagesId = addObj("")
        const fontRegularId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
        const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")
        const pageIds: number[] = []

        this.pages.forEach((cmds, idx) => {
            const pageCmds = [...cmds]
            pageCmds.push("0.82 0.85 0.90 RG 0.5 w 40 34 m 555.28 34 l S")
            const leftFooter = escapePdfLiteral(`Generated ${stamp} IST`)
            const midFooter = escapePdfLiteral(`Page ${idx + 1} of ${pageCount}`)
            const rightFooter = escapePdfLiteral(pdfPlain(footerRight))
            pageCmds.push(`0.39 0.45 0.55 rg BT /F1 7.5 Tf 40 22 Td (${leftFooter}) Tj ET`)
            pageCmds.push(`0.39 0.45 0.55 rg BT /F1 7.5 Tf 275 22 Td (${midFooter}) Tj ET`)
            const rightW = estimateTextWidth(pdfPlain(footerRight), 7.5, false)
            pageCmds.push(`0.39 0.45 0.55 rg BT /F1 7.5 Tf ${(A4_WIDTH - PAGE_MARGIN - rightW).toFixed(2)} 22 Td (${rightFooter}) Tj ET`)

            const stream = pageCmds.join("\n")
            const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
            const pageId = addObj(
                `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4_WIDTH} ${A4_HEIGHT}] ` +
                `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
                `/Contents ${contentId} 0 R >>`,
            )
            pageIds.push(pageId)
        })

        objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
        objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`

        let pdf = "%PDF-1.4\n%RQPDF\n"
        const offsets: number[] = [0]
        objects.forEach((obj, idx) => {
            offsets.push(pdf.length)
            pdf += `${idx + 1} 0 obj\n${obj}\nendobj\n`
        })
        const xrefOffset = pdf.length
        pdf += `xref\n0 ${objects.length + 1}\n`
        pdf += "0000000000 65535 f \n"
        for (let idx = 1; idx <= objects.length; idx += 1) {
            pdf += `${String(offsets[idx]).padStart(10, "0")} 00000 n \n`
        }
        pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`

        const bytes = new Uint8Array(pdf.length)
        for (let i = 0; i < pdf.length; i += 1) {
            bytes[i] = pdf.charCodeAt(i) & 0xff
        }
        return bytes
    }
}

export function triggerBlobDownload(blob: Blob, filename: string) {
    if (typeof window === "undefined") return false
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = filename
    link.style.display = "none"
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return true
}

function downloadPdfBytes(bytes: Uint8Array, filename: string) {
    const safeBytes = new Uint8Array(bytes)
    return triggerBlobDownload(new Blob([safeBytes], { type: "application/pdf" }), filename)
}

export function buildReceiptPdfBytes({
    student,
    payment,
}: {
    student: FinanceStudentBalance
    payment: FinancePayment
}): Uint8Array {
    const canvas = new PdfCanvas()
    const admNo = studentFinanceId(student) || "-"
    const classLabel = [student.standard, student.division].filter(Boolean).join(" ") || "-"
    const receiptNo = payment.receipt_number || payment.id.slice(0, 8)
    const feeReceiptLabel = formatPdfFeeReceiptLabel(payment)
    const methodSummary = formatPdfTenders(payment)
    const reversed = payment.status === "reversed"
    const allocations = payment.allocations || []
    const splits = payment.splits || []
    const unapplied = Number(payment.unapplied_amount || 0)
    const refunded = Number(payment.refunded_amount || 0)

    // Header
    canvas.text("RIBATHUL QURAN", PAGE_MARGIN, canvas.y, { size: 17, bold: true, rgb: "0.06 0.09 0.16" })
    canvas.text(reversed ? "REVERSED RECEIPT" : "PAID RECEIPT", A4_WIDTH - PAGE_MARGIN - 120, canvas.y, {
        size: 9,
        bold: true,
        rgb: reversed ? "0.75 0.07 0.24" : "0.02 0.47 0.34",
        align: "right",
        width: 120,
    })
    canvas.y -= 15
    canvas.text("Official Fee Payment Receipt", PAGE_MARGIN, canvas.y, { size: 9.5, rgb: "0.28 0.33 0.41" })
    canvas.text(`Receipt: ${receiptNo}`, A4_WIDTH - PAGE_MARGIN - 190, canvas.y, {
        size: 9.5,
        bold: true,
        rgb: "0.06 0.09 0.16",
        align: "right",
        width: 190,
    })
    if (feeReceiptLabel) {
        canvas.y -= 12
        canvas.text(feeReceiptLabel, A4_WIDTH - PAGE_MARGIN - 240, canvas.y, {
            size: 8.5,
            bold: true,
            rgb: "0.20 0.25 0.33",
            align: "right",
            width: 240,
        })
    }
    canvas.y -= 12
    canvas.line(PAGE_MARGIN, canvas.y, A4_WIDTH - PAGE_MARGIN, canvas.y, "0.06 0.09 0.16", 1.2)
    canvas.y -= 16

    // Highlight box
    const boxHeight = 64
    canvas.rect(
        PAGE_MARGIN,
        canvas.y - boxHeight,
        CONTENT_WIDTH,
        boxHeight,
        reversed ? "1 0.95 0.96" : "0.93 0.99 0.96",
        reversed ? "0.99 0.78 0.82" : "0.65 0.95 0.82",
        0.8,
    )
    canvas.text(reversed ? "AMOUNT REVERSED" : "AMOUNT PAID", PAGE_MARGIN + 14, canvas.y - 18, {
        size: 8,
        bold: true,
        rgb: reversed ? "0.75 0.07 0.24" : "0.02 0.47 0.34",
    })
    canvas.text(formatPdfMoney(payment.amount), PAGE_MARGIN + 14, canvas.y - 40, {
        size: 20,
        bold: true,
        rgb: "0.06 0.09 0.16",
    })
    const tenderSub = `${formatPdfDate(payment.date || payment.created_at)}  |  ${methodSummary}`
    canvas.text(tenderSub.slice(0, 88), PAGE_MARGIN + 14, canvas.y - 54, {
        size: 8.5,
        rgb: "0.28 0.33 0.41",
    })
    canvas.y -= boxHeight + 18

    // Details grid
    const colGap = 24
    const colW = (CONTENT_WIDTH - colGap) / 2
    const rows: Array<[string, string, string, string]> = [
        ["Student", student.name, "Admission No", admNo],
        ["Class", classLabel, "Payment Date", formatPdfDate(payment.date || payment.created_at)],
        ["Received In", methodSummary, "System Receipt", receiptNo],
    ]
    if (feeReceiptLabel || student.phone) {
        rows.push([
            "Fee Book Ref",
            feeReceiptLabel || "-",
            "Parent Phone",
            student.phone || "-",
        ])
    }
    for (const [l1, v1, l2, v2] of rows) {
        canvas.ensureSpace(26)
        canvas.text(`${l1}:`, PAGE_MARGIN, canvas.y, { size: 8.5, bold: true, rgb: "0.28 0.33 0.41" })
        canvas.text(pdfPlain(v1).slice(0, 38), PAGE_MARGIN + 72, canvas.y, { size: 9, rgb: "0.06 0.09 0.16" })
        canvas.text(`${l2}:`, PAGE_MARGIN + colW + colGap, canvas.y, { size: 8.5, bold: true, rgb: "0.28 0.33 0.41" })
        canvas.text(pdfPlain(v2).slice(0, 36), PAGE_MARGIN + colW + colGap + 78, canvas.y, { size: 9, rgb: "0.06 0.09 0.16" })
        canvas.y -= 17
    }

    // Split tenders breakdown if any
    if (splits.length > 0) {
        canvas.sectionTitle("Payment Split Breakdown")
        canvas.table(
            [
                { label: "Destination / Account", width: CONTENT_WIDTH - 110, align: "left" },
                { label: "Amount", width: 110, align: "right" },
            ],
            splits.map(sp => [
                `${sp.method === "cash" ? "By Hand (Cash)" : `${String(sp.method).toUpperCase()}${sp.account_name ? ` - ${sp.account_name}` : ""}`}${sp.reference_number ? ` (Ref: ${sp.reference_number})` : ""}`,
                formatPdfMoney(sp.amount),
            ]),
            "No split details.",
        )
    }

    // Allocation breakdown
    canvas.sectionTitle("Allocation Breakdown")
    const allocationRows: string[][] = allocations.map(a => [
        a.description || "Fee item",
        formatPdfMoney(a.amount),
    ])
    if (allocationRows.length === 0) {
        allocationRows.push([
            `Payment received (${payment.allocation_status === "legacy_snapshot" ? "historical snapshot" : "unallocated"})`,
            formatPdfMoney(payment.amount),
        ])
    }
    if (unapplied > 0) {
        allocationRows.push(["Advance credit balance held on account", formatPdfMoney(unapplied)])
    }
    if (refunded > 0) {
        allocationRows.push(["Refunded from advance credit", formatPdfMoney(refunded)])
    }
    canvas.table(
        [
            { label: "Description", width: CONTENT_WIDTH - 110, align: "left" },
            { label: "Amount", width: 110, align: "right" },
        ],
        allocationRows,
        "No allocation rows.",
    )

    if (payment.notes) {
        canvas.ensureSpace(30)
        canvas.y -= 4
        const noteLines = wrapTextLines(`Notes: ${payment.notes}`, CONTENT_WIDTH, 8.5)
        for (const line of noteLines) {
            canvas.ensureSpace(14)
            canvas.text(line, PAGE_MARGIN, canvas.y, { size: 8.5, rgb: "0.28 0.33 0.41" })
            canvas.y -= 12
        }
    }

    if (payment.reversal_reason && reversed) {
        canvas.ensureSpace(24)
        canvas.text(`Reversal Reason: ${pdfPlain(payment.reversal_reason)}`, PAGE_MARGIN, canvas.y, {
            size: 8.5,
            bold: true,
            rgb: "0.75 0.07 0.24",
        })
        canvas.y -= 14
    }

    return canvas.buildBytes("Ribathul Quran Finance Desk")
}

export function buildStatementPdfBytes({ account }: { account: StudentFinanceAccount }): Uint8Array {
    const canvas = new PdfCanvas()
    const { student, summary, open_items, payments, active_fee_rule } = account
    const admNo = studentFinanceId(student) || "-"
    const classLabel = [student.standard, student.division].filter(Boolean).join(" ")
    const totalDue = formatPdfSummaryValue(summary, "total_due", "outstanding", "pending")
    const overdue = formatPdfSummaryValue(summary, "overdue")
    const credit = formatPdfSummaryValue(summary, "credit_balance", "credits")

    // Header
    canvas.text("RIBATHUL QURAN", PAGE_MARGIN, canvas.y, { size: 17, bold: true, rgb: "0.06 0.09 0.16" })
    canvas.text(student.name, A4_WIDTH - PAGE_MARGIN - 240, canvas.y, {
        size: 11,
        bold: true,
        rgb: "0.06 0.09 0.16",
        align: "right",
        width: 240,
    })
    canvas.y -= 15
    canvas.text("Student Finance Statement", PAGE_MARGIN, canvas.y, { size: 9.5, rgb: "0.28 0.33 0.41" })
    const metaRight = [admNo, classLabel].filter(Boolean).join(" - ")
    canvas.text(metaRight, A4_WIDTH - PAGE_MARGIN - 240, canvas.y, {
        size: 8.5,
        rgb: "0.28 0.33 0.41",
        align: "right",
        width: 240,
    })
    canvas.y -= 12
    canvas.line(PAGE_MARGIN, canvas.y, A4_WIDTH - PAGE_MARGIN, canvas.y, "0.06 0.09 0.16", 1.2)
    canvas.y -= 16

    // 3 KPI Cards
    const gap = 10
    const cardW = (CONTENT_WIDTH - (gap * 2)) / 3
    const cardH = 48
    const kpis: Array<{ label: string; value: string; rgb: string; bg: string; border: string }> = [
        { label: "TOTAL DUE", value: formatPdfMoney(totalDue), rgb: "0.06 0.09 0.16", bg: "0.98 0.99 1", border: "0.80 0.84 0.89" },
        {
            label: "OVERDUE",
            value: formatPdfMoney(overdue),
            rgb: overdue > 0 ? "0.75 0.07 0.24" : "0.06 0.09 0.16",
            bg: overdue > 0 ? "1 0.95 0.96" : "0.98 0.99 1",
            border: overdue > 0 ? "0.99 0.78 0.82" : "0.80 0.84 0.89",
        },
        {
            label: "ADVANCE CREDIT",
            value: formatPdfMoney(credit),
            rgb: credit > 0 ? "0.02 0.47 0.34" : "0.06 0.09 0.16",
            bg: credit > 0 ? "0.93 0.99 0.96" : "0.98 0.99 1",
            border: credit > 0 ? "0.65 0.95 0.82" : "0.80 0.84 0.89",
        },
    ]
    kpis.forEach((kpi, i) => {
        const kx = PAGE_MARGIN + (i * (cardW + gap))
        canvas.rect(kx, canvas.y - cardH, cardW, cardH, kpi.bg, kpi.border, 0.7)
        canvas.text(kpi.label, kx + 10, canvas.y - 16, { size: 7.5, bold: true, rgb: "0.39 0.45 0.55" })
        canvas.text(kpi.value, kx + 10, canvas.y - 36, { size: 13.5, bold: true, rgb: kpi.rgb })
    })
    canvas.y -= cardH + 14

    if (active_fee_rule) {
        canvas.ensureSpace(20)
        canvas.text(
            `Active Monthly Fee Rule: ${formatPdfMoney(active_fee_rule.amount)}/month (${pdfPlain(active_fee_rule.label || active_fee_rule.source || "Schedule")})`,
            PAGE_MARGIN,
            canvas.y,
            { size: 8.5, rgb: "0.20 0.25 0.33" },
        )
        canvas.y -= 14
    }

    // Open Dues Table
    canvas.sectionTitle(`Open Dues (${open_items.length})`)
    canvas.table(
        [
            { label: "Item", width: CONTENT_WIDTH - 255, align: "left" },
            { label: "Due Date", width: 70, align: "left" },
            { label: "Amount", width: 62, align: "right" },
            { label: "Paid", width: 60, align: "right" },
            { label: "Balance", width: 63, align: "right" },
        ],
        open_items.map((item: FinanceOpenItem) => [
            item.description || "Fee item",
            item.due_date ? formatPdfDate(item.due_date) : "-",
            formatPdfMoney(item.amount),
            formatPdfMoney(item.paid_amount ?? (Number(item.amount) - Number(item.balance))),
            formatPdfMoney(item.balance),
        ]),
        "No open dues.",
    )

    // Recent Payments Table
    const recentPayments = payments.slice(0, 40)
    canvas.sectionTitle(`Recent Payments (${recentPayments.length})`)
    canvas.table(
        [
            { label: "Date", width: 68, align: "left" },
            { label: "Receipt", width: 170, align: "left" },
            { label: "Method", width: CONTENT_WIDTH - 360, align: "left" },
            { label: "Status", width: 52, align: "left" },
            { label: "Amount", width: 70, align: "right" },
        ],
        recentPayments.map((p: FinancePayment) => {
            const feeLabel = formatPdfFeeReceiptLabel(p)
            const receiptCell = feeLabel ? `${p.receipt_number || "Payment"} - ${feeLabel}` : (p.receipt_number || "Payment")
            return [
                formatPdfDate(p.date || p.created_at),
                receiptCell,
                formatPdfTenders(p),
                p.status === "reversed" ? "Reversed" : "Posted",
                formatPdfMoney(p.amount),
            ]
        }),
        "No payments recorded.",
    )

    return canvas.buildBytes("Ribathul Quran Finance Desk")
}

export function downloadFinanceReceiptPdf({
    student,
    payment,
}: {
    student: FinanceStudentBalance
    payment: FinancePayment
}) {
    const receiptNo = payment.receipt_number || payment.id.slice(0, 8)
    const filename = sanitizePdfFilename(`Receipt-${receiptNo}.pdf`, "Receipt.pdf")
    const bytes = buildReceiptPdfBytes({ student, payment })
    return { ok: downloadPdfBytes(bytes, filename), filename, bytes }
}

export function downloadStudentStatementPdf({ account }: { account: StudentFinanceAccount }) {
    const idOrName = studentFinanceId(account.student) || account.student.name
    const filename = sanitizePdfFilename(`Statement-${idOrName}.pdf`, "Statement.pdf")
    const bytes = buildStatementPdfBytes({ account })
    return { ok: downloadPdfBytes(bytes, filename), filename, bytes }
}
