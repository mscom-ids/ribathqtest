"use client"

import { useEffect, useState } from "react"
import {
    Ban,
    CalendarClock,
    CreditCard,
    FileText,
    History,
    Loader2,
    MessageCircle,
    Pencil,
    Plus,
    Printer,
    ReceiptText,
    RotateCcw,
    Sparkles,
    Tag,
    Undo2,
    WalletCards,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import type { ChargeCategory, FinanceOpenItem, FinancePayment, PaymentAccount, StudentFinanceAccount } from "@/lib/finance-api"
import { createIdempotencyKey, decimalMoney, financeApi, financeErrorMessage, studentFinanceId } from "@/lib/finance-api"
import {
    allocateOldestFirst,
    currentMonthValue,
    dateInputValue,
    extractFeeReceiptDigits,
    formatFeeReceiptLabel,
    formatPaymentTenders,
    money,
    printFinanceReceipt,
    printStudentStatement,
    shareReceiptOnWhatsApp,
    shareStatementOnWhatsApp,
    shortDate,
    shortDateTime,
    summaryValue,
    todayValue,
} from "./finance-utils"
import {
    buildPaymentTenderPayload,
    createDefaultTenderState,
    FeeReceiptBookFields,
    isPaymentTenderValid,
    PaymentTenderPicker,
    tenderStateFromPayment,
    type PaymentTenderState,
} from "./payment-tender-picker"

type AccountTab = "open" | "records" | "payments" | "rule"
type CorrectionTarget =
    | { kind: "payment"; payment: FinancePayment }
    | { kind: "obligation"; item: FinanceOpenItem }
    | null

export function StudentAccountSheet({
    open,
    onOpenChange,
    account,
    loading,
    canAddCharge,
    canCollectPayment,
    canManageCorrections,
    categories,
    paymentAccounts,
    onAction,
    onCorrectionSuccess,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    account: StudentFinanceAccount | null
    loading: boolean
    canAddCharge: boolean
    canCollectPayment: boolean
    canManageCorrections: boolean
    categories: ChargeCategory[]
    paymentAccounts: PaymentAccount[]
    onAction: (action: "charge" | "monthly_fee" | "opening_balance" | "payment", studentId: string, obligationId?: string) => void
    onCorrectionSuccess: (studentId: string) => Promise<void> | void
}) {
    const [tab, setTab] = useState<AccountTab>("open")
    const [isDesktop, setIsDesktop] = useState(false)
    const [correction, setCorrection] = useState<CorrectionTarget>(null)
    const [correctionReason, setCorrectionReason] = useState("")
    const [correctionSaving, setCorrectionSaving] = useState(false)
    const [editing, setEditing] = useState<Exclude<CorrectionTarget, null> | null>(null)
    const [editReason, setEditReason] = useState("")
    const [editAmount, setEditAmount] = useState("")
    const [editDate, setEditDate] = useState("")
    const [editDescription, setEditDescription] = useState("")
    const [editCategoryId, setEditCategoryId] = useState("")
    const [editTenderState, setEditTenderState] = useState<PaymentTenderState>(createDefaultTenderState)
    const [editReceipt, setEditReceipt] = useState("")
    const [editWrittenReceipt, setEditWrittenReceipt] = useState("")
    const [editNotes, setEditNotes] = useState("")
    const [editAllocations, setEditAllocations] = useState<Record<string, string>>({})
    const [editAllowUnapplied, setEditAllowUnapplied] = useState(false)
    const [editSaving, setEditSaving] = useState(false)

    // Discount dialog
    const [discountOpen, setDiscountOpen] = useState(false)
    const [discountMonth, setDiscountMonth] = useState(currentMonthValue())
    const [discountType, setDiscountType] = useState<"amount" | "waiver">("amount")
    const [discountAmount, setDiscountAmount] = useState("")
    const [discountReason, setDiscountReason] = useState("")
    const [discountSaving, setDiscountSaving] = useState(false)

    // Apply / Refund advance credit
    const [applyingCredit, setApplyingCredit] = useState(false)
    const [refundOpen, setRefundOpen] = useState(false)
    const [refundAmount, setRefundAmount] = useState("")
    const [refundMethod, setRefundMethod] = useState<"cash" | "upi" | "bank">("cash")
    const [refundAccountId, setRefundAccountId] = useState("")
    const [refundRef, setRefundRef] = useState("")
    const [refundDate, setRefundDate] = useState(todayValue())
    const [refundReason, setRefundReason] = useState("")
    const [refundSaving, setRefundSaving] = useState(false)

    useEffect(() => {
        const media = window.matchMedia("(min-width: 640px)")
        const update = () => setIsDesktop(media.matches)
        update()
        media.addEventListener("change", update)
        return () => media.removeEventListener("change", update)
    }, [])

    useEffect(() => {
        if (open) setTab("open")
    }, [open])

    const studentId = studentFinanceId(account?.student)
    const due = Number(account?.summary?.total_due ?? summaryValue(account?.summary, "outstanding", "pending"))
    const overdue = Number(account?.summary?.overdue ?? 0)
    const credit = Number(account?.summary?.credit_balance ?? account?.summary?.credits ?? 0)
    const publishedMonthlyDue = account?.obligation_history?.find(item => item.type === "monthly_fee"
        && item.status !== "void" && String(item.month || item.service_month || "").slice(0, 7) === discountMonth)
    const discountValue = Number(discountAmount)
    const discountedFee = publishedMonthlyDue && discountType === "amount"
        ? Math.max(0, Number(publishedMonthlyDue.amount) - (Number.isFinite(discountValue) ? discountValue : 0))
        : 0

    // Include inactive category referenced by the obligation currently being edited
    const editCategories = (() => {
        if (editing?.kind !== "obligation" || !editing.item.category_id) return categories
        if (categories.some(c => c.id === editing.item.category_id)) return categories
        return [
            ...categories,
            { id: editing.item.category_id, name: editing.item.category_name || "Archived category" },
        ]
    })()

    function openDiscount(month?: string | null) {
        setDiscountMonth(month ? String(month).slice(0, 7) : currentMonthValue())
        setDiscountType("amount")
        setDiscountAmount("")
        setDiscountReason("")
        setDiscountOpen(true)
    }

    function openRefundModal() {
        setRefundAmount(credit > 0 ? String(credit) : "")
        setRefundMethod("cash")
        setRefundAccountId("")
        setRefundRef("")
        setRefundDate(todayValue())
        setRefundReason("")
        setRefundOpen(true)
    }

    async function handleApplyCredit() {
        if (!studentId || !account || credit <= 0 || !account.open_items.length) return
        setApplyingCredit(true)
        try {
            const preview = allocateOldestFirst(account.open_items, credit)
            const result = await financeApi.applyCredit({
                student_id: studentId,
                allocations: preview.allocations.map(entry => ({
                    obligation_id: entry.item.obligation_id || entry.item.id,
                    amount: decimalMoney(entry.amount),
                })),
                idempotency_key: createIdempotencyKey("apply-credit"),
            })
            if (!result.success) throw new Error(result.error || "Could not apply credit")
            toast.success(result.message || "Advance credit applied")
            await onCorrectionSuccess(studentId)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not apply advance credit"))
        } finally {
            setApplyingCredit(false)
        }
    }

    async function submitRefund(event: React.FormEvent) {
        event.preventDefault()
        const amt = Number(refundAmount)
        if (!studentId || !Number.isFinite(amt) || amt <= 0 || amt > credit || refundReason.trim().length < 3) return
        if (refundMethod !== "cash" && !refundAccountId) return
        setRefundSaving(true)
        try {
            const result = await financeApi.refundCredit({
                student_id: studentId,
                amount: decimalMoney(amt),
                method: refundMethod,
                payment_account_id: refundMethod === "cash" ? undefined : refundAccountId,
                reference_number: refundRef.trim() || undefined,
                date: refundDate,
                reason: refundReason.trim(),
                idempotency_key: createIdempotencyKey("refund-credit"),
            })
            if (!result.success) throw new Error(result.error || "Could not refund credit")
            toast.success(result.message || "Advance credit refunded")
            setRefundOpen(false)
            await onCorrectionSuccess(studentId)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not refund advance credit"))
        } finally {
            setRefundSaving(false)
        }
    }

    async function submitDiscount(event: React.FormEvent) {
        event.preventDefault()
        if (!studentId || discountReason.trim().length < 3 || !discountMonth) return
        setDiscountSaving(true)
        try {
            const reason = `${discountType === "waiver" ? "Full monthly waiver" : "One-month discount"}: ${discountReason.trim()}`
            if (publishedMonthlyDue) {
                if (Number(publishedMonthlyDue.paid_amount || 0) > 0) throw new Error("Reverse the payment allocated to this month before applying a discount or waiver.")
                if (discountType === "amount" && (!Number.isFinite(discountValue) || discountValue <= 0 || discountValue > Number(publishedMonthlyDue.amount))) {
                    throw new Error("Enter a discount greater than zero and no more than the published monthly fee.")
                }
                const correctedAmount = discountType === "waiver" ? 0 : discountedFee
                const result = await financeApi.correctPublishedMonthlyFee(publishedMonthlyDue.id, {
                    amount: correctedAmount.toFixed(2), reason, idempotency_key: createIdempotencyKey("monthly-discount"),
                })
                if (!result.success) throw new Error(result.error || "Could not apply monthly discount")
            } else {
                if (discountType === "amount" && (!Number.isFinite(discountValue) || discountValue <= 0)) {
                    throw new Error("Enter a discount greater than zero.")
                }
                const result = await financeApi.addStudentFeeAgreement({
                    student_id: studentId,
                    adjustment_type: discountType === "waiver" ? "waiver" : "discount_amount",
                    amount: discountType === "waiver" ? "0.00" : discountValue.toFixed(2),
                    effective_from: `${discountMonth}-01`,
                    effective_until: `${discountMonth}-01`,
                    reason,
                })
                if (!result.success) throw new Error(result.error || "Could not schedule monthly discount")
            }
            toast.success(publishedMonthlyDue ? "Published monthly fee corrected" : "One-month discount scheduled")
            setDiscountOpen(false)
            await onCorrectionSuccess(studentId)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not apply monthly discount"))
        } finally {
            setDiscountSaving(false)
        }
    }

    function openCorrection(target: Exclude<CorrectionTarget, null>) {
        setCorrection(target)
        setCorrectionReason("")
    }

    function openEdit(target: Exclude<CorrectionTarget, null>) {
        setEditing(target)
        setEditReason("")
        if (target.kind === "obligation") {
            setEditAmount(String(target.item.amount))
            setEditDate(dateInputValue(target.item.due_date || target.item.month))
            setEditDescription(target.item.description)
            setEditCategoryId(target.item.category_id || "")
        } else {
            const payment = target.payment
            setEditAmount(String(payment.amount))
            setEditDate(dateInputValue(payment.date))
            setEditTenderState(tenderStateFromPayment(payment))
            setEditReceipt(payment.receipt_number || payment.reference_number || "")
            setEditWrittenReceipt(extractFeeReceiptDigits(payment))
            setEditNotes(payment.notes || "")
            setEditAllowUnapplied(Number(payment.unapplied_amount || 0) > 0)
            setEditAllocations(Object.fromEntries((payment.allocations || []).map(item => [item.obligation_id || item.item_id || item.open_item_id || "", String(item.amount)])))
        }
    }

    const editAllocatedSum = Object.values(editAllocations).reduce((sum, value) => sum + (Number(value) || 0), 0)
    const editPaymentTotal = Number(editAmount) || 0
    const editTenderValid = editing?.kind !== "payment" || isPaymentTenderValid(editTenderState, editPaymentTotal, paymentAccounts)
    const editPaymentValid = editing?.kind !== "payment" || (
        editPaymentTotal > 0
        && editTenderValid
        && editAllocatedSum <= editPaymentTotal + 0.005
        && (editAllowUnapplied || Math.abs(editAllocatedSum - editPaymentTotal) < 0.005)
    )

    async function submitEdit(event: React.FormEvent) {
        event.preventDefault()
        if (!editing || !studentId || editReason.trim().length < 3 || !editPaymentValid) return
        setEditSaving(true)
        try {
            const result = editing.kind === "obligation" && editing.item.type === "monthly_fee"
                ? await financeApi.correctPublishedMonthlyFee(editing.item.id, {
                    amount: editAmount, reason: editReason.trim(), idempotency_key: createIdempotencyKey("monthly-fee-correction"),
                })
                : editing.kind === "obligation"
                    ? await financeApi.replaceCharge(editing.item.id, {
                        category_id: editCategoryId, amount: editAmount, date: editDate, due_date: editDate,
                        description: editDescription, reason: editReason.trim(), idempotency_key: createIdempotencyKey("charge-edit"),
                    })
                    : await financeApi.replacePayment(editing.payment.id, {
                        amount: editAmount,
                        ...buildPaymentTenderPayload(editTenderState, paymentAccounts),
                        receipt_number: editReceipt || undefined,
                        fee_receipt_number: editWrittenReceipt.trim(),
                        date: editDate,
                        notes: editNotes || undefined,
                        allow_unapplied: editAllowUnapplied || undefined,
                        allocations: Object.entries(editAllocations).filter(([, value]) => Number(value) > 0)
                            .map(([obligation_id, amount]) => ({ obligation_id, amount })),
                        reason: editReason.trim(),
                        idempotency_key: createIdempotencyKey("payment-edit"),
                    })
            if (!result.success) throw new Error(result.error || "Could not edit finance record")
            toast.success(result.message || "Finance record edited")
            setEditing(null)
            await onCorrectionSuccess(studentId)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not edit finance record"))
        } finally {
            setEditSaving(false)
        }
    }

    function closeCorrection() {
        if (correctionSaving) return
        setCorrection(null)
        setCorrectionReason("")
    }

    async function submitCorrection(event: React.FormEvent) {
        event.preventDefault()
        const reason = correctionReason.trim()
        if (!correction || !reason || !studentId) return
        setCorrectionSaving(true)
        try {
            const result = correction.kind === "payment"
                ? await financeApi.reversePayment(correction.payment.id, reason)
                : await financeApi.voidObligation(correction.item.obligation_id || correction.item.id, reason)
            if (!result.success) throw new Error(result.error || "Finance correction could not be recorded")
            toast.success(result.message || (correction.kind === "payment" ? "Payment reversed" : "Finance item voided"))
            setCorrection(null)
            setCorrectionReason("")
            await onCorrectionSuccess(studentId)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Finance correction could not be recorded"))
        } finally {
            setCorrectionSaving(false)
        }
    }

    const selectClass = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"

    return (
        <>
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                side={isDesktop ? "right" : "bottom"}
                className={isDesktop
                    ? "flex h-full w-full flex-col gap-0 border-slate-200 bg-white p-0 sm:max-w-xl dark:border-slate-800 dark:bg-slate-950"
                    : "flex max-h-[92vh] flex-col gap-0 rounded-t-3xl border-slate-200 bg-white p-0 dark:border-slate-800 dark:bg-slate-950"
                }
            >
                {loading ? (
                    <div className="flex min-h-80 flex-1 items-center justify-center">
                        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
                    </div>
                ) : !account ? (
                    <div className="flex min-h-80 flex-1 items-center justify-center p-8 text-center text-sm text-slate-500">
                        Student account could not be loaded.
                    </div>
                ) : (
                    <>
                        <SheetHeader className="border-b border-slate-200 px-5 pb-4 pt-6 text-left dark:border-slate-800">
                            <div className="flex items-start justify-between gap-2 pr-8">
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <SheetTitle className="text-xl font-black text-slate-950 dark:text-white">{account.student.name}</SheetTitle>
                                        {account.student.status && account.student.status !== "active" && (
                                            <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                                                {account.student.status}
                                            </Badge>
                                        )}
                                    </div>
                                    <SheetDescription className="mt-1">
                                        {studentId}{account.student.standard ? ` · ${account.student.standard}` : ""}{account.student.division ? ` ${account.student.division}` : ""}
                                    </SheetDescription>
                                     {account.student.status && account.student.status !== "active" && (
                                        <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">
                                            Alumni account{account.student.exit_date ? ` · Left campus ${shortDate(account.student.exit_date)}` : ""}
                                            {account.student.exit_reason ? ` · ${account.student.exit_reason}` : ""}
                                        </p>
                                    )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        title="Print account statement"
                                        onClick={() => {
                                            if (!printStudentStatement({ account })) toast.error("Allow popups to print statement")
                                        }}
                                        className="gap-1"
                                    >
                                        <Printer className="h-3.5 w-3.5" /> Statement
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        title="Copy statement image and open parent's WhatsApp chat"
                                        onClick={() => {
                                            void shareStatementOnWhatsApp({
                                                account,
                                                accounts: paymentAccounts,
                                            })
                                        }}
                                        className="gap-1 border-emerald-200 bg-emerald-50 font-semibold text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                                    >
                                        <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                                    </Button>
                                </div>
                            </div>

                            <div className="mt-4 grid grid-cols-2 gap-3">
                                <div className="rounded-2xl bg-rose-50 p-4 dark:bg-rose-950/30">
                                    <p className="text-xs font-bold uppercase tracking-wide text-rose-600 dark:text-rose-300">Outstanding</p>
                                    <p className="mt-1 text-2xl font-black text-rose-700 dark:text-rose-200">{money(due)}</p>
                                    {overdue > 0 && <p className="mt-0.5 text-xs font-semibold text-rose-600 dark:text-rose-300">Overdue {money(overdue)}</p>}
                                </div>
                                <div className="rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950/30">
                                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-300">Advance Credit</p>
                                    <p className="mt-1 text-2xl font-black text-emerald-700 dark:text-emerald-200">{money(credit)}</p>
                                    {credit > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                            {canCollectPayment && Boolean(account.open_items?.length) && (
                                                <Button type="button" size="xs" disabled={applyingCredit} onClick={handleApplyCredit} className="h-6 gap-1 bg-emerald-600 px-2 text-[11px] text-white hover:bg-emerald-700">
                                                    {applyingCredit ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />} Apply
                                                </Button>
                                            )}
                                            {canManageCorrections && (
                                                <Button type="button" size="xs" variant="outline" onClick={openRefundModal} className="h-6 gap-1 border-emerald-300 px-2 text-[11px] text-emerald-800 dark:border-emerald-800 dark:text-emerald-200">
                                                    <Undo2 className="h-3 w-3" /> Refund
                                                </Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                            {canManageCorrections && (!account.student.status || account.student.status === "active") && (
                                <Button type="button" variant="outline" size="sm" className="mt-3 w-full gap-2 border-blue-200 text-blue-700 dark:border-blue-900 dark:text-blue-300" onClick={() => openDiscount()}>
                                    <Tag className="h-4 w-4" /> Monthly discount / waiver
                                </Button>
                            )}
                            {Boolean(account.campus_periods?.length && (account.campus_periods.length > 1 || account.student.status !== "active")) && (
                                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
                                    <p className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                                        <History className="h-3.5 w-3.5 text-amber-600" /> Campus stay &amp; alumni timeline
                                    </p>
                                    <div className="mt-1 space-y-0.5">
                                        {account.campus_periods!.map(period => (
                                            <p key={period.id} className="leading-snug">
                                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                                    {period.entry_type === "readmission" ? "Rejoined" : "Joined"} {shortDate(period.started_on)}
                                                </span>
                                                {" → "}
                                                {period.ended_on ? (
                                                    <span>
                                                        Left to Alumni {shortDate(period.ended_on)}
                                                        {period.exit_status ? ` (${String(period.exit_status).replaceAll("_", " ")})` : ""}
                                                    </span>
                                                ) : (
                                                    <span className="font-semibold text-emerald-700 dark:text-emerald-300">Active on campus</span>
                                                )}
                                                {period.skip_start_month_billing && (
                                                    <span className="ml-1.5 text-[11px] text-amber-700 dark:text-amber-300">· Return month fee skipped</span>
                                                )}
                                            </p>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </SheetHeader>

                        <div className="border-b border-slate-200 px-4 py-2 dark:border-slate-800">
                            <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
                                {([
                                    ["open", "Open items", FileText],
                                    ["records", "Records", ReceiptText],
                                    ["payments", "Payments", ReceiptText],
                                    ["rule", "Fee rule", CalendarClock],
                                ] as const).map(([value, label, Icon]) => (
                                    <button
                                        key={value}
                                        type="button"
                                        onClick={() => setTab(value)}
                                        className={`inline-flex h-9 flex-1 shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-xs font-bold transition ${tab === value
                                            ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                                            : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                            }`}
                                    >
                                        <Icon className="h-4 w-4" /> {label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
                            {tab === "open" && (
                                <div className="space-y-3">
                                    {!account.open_items?.length ? (
                                        <EmptyState icon={WalletCards} title="Nothing pending" description="This student has no open fee or charge items." />
                                    ) : account.open_items.map(item => {
                                        const obligationType = item.obligation_type || item.type
                                        const obligationId = item.obligation_id || item.id
                                        const isUnpaidCharge = canManageCorrections && obligationType === "charge" && Number(item.paid_amount || 0) === 0
                                        const isUnpaidOpeningBalance = canManageCorrections && obligationType === "opening_balance" && Number(item.paid_amount || 0) === 0
                                        return (
                                            <div key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                                                <div className="flex items-start justify-between gap-4">
                                                    <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <p className="font-bold text-slate-900 dark:text-white">{item.description}</p>
                                                            <Badge variant="outline" className="capitalize">{item.type.replaceAll("_", " ")}</Badge>
                                                            <Badge variant="outline" className={Number(item.paid_amount || 0) > 0 ? "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-300" : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"}>
                                                                {Number(item.paid_amount || 0) > 0 ? "Part-paid" : "Unpaid"}
                                                            </Badge>
                                                        </div>
                                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Due {shortDate(item.due_date || item.month)}</p>
                                                    </div>
                                                    <div className="shrink-0 text-right">
                                                        <p className="font-black text-rose-600 dark:text-rose-300">{money(item.balance)}</p>
                                                        {Number(item.paid_amount || 0) > 0 && <p className="text-xs text-emerald-600 dark:text-emerald-400">Paid {money(item.paid_amount)}</p>}
                                                        <div className="mt-1 flex flex-wrap justify-end gap-1">
                                                            {canCollectPayment && (
                                                                <Button
                                                                    type="button"
                                                                    variant="outline"
                                                                    size="xs"
                                                                    className="gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300"
                                                                    onClick={() => onAction("payment", studentId, obligationId)}
                                                                >
                                                                    <CreditCard className="h-3 w-3" /> Collect
                                                                </Button>
                                                            )}
                                                            {isUnpaidCharge && (
                                                                <>
                                                                    <Button type="button" variant="ghost" size="xs" onClick={() => openEdit({ kind: "obligation", item })}><Pencil className="h-3 w-3" /> Edit</Button>
                                                                    <Button type="button" variant="ghost" size="xs" className="text-rose-700 dark:text-rose-300" onClick={() => openCorrection({ kind: "obligation", item })}><Ban className="h-3 w-3" /> Delete</Button>
                                                                </>
                                                            )}
                                                            {isUnpaidOpeningBalance && (
                                                                <Button type="button" variant="ghost" size="xs" className="text-rose-700 dark:text-rose-300" onClick={() => openCorrection({ kind: "obligation", item })}><Ban className="h-3 w-3" /> Delete</Button>
                                                            )}
                                                            {canManageCorrections && obligationType === "monthly_fee" && <Button type="button" variant="ghost" size="xs" className="text-blue-700 dark:text-blue-300" onClick={() => openDiscount(item.month)}>
                                                                <Tag className="h-3 w-3" /> Discount / waive
                                                            </Button>}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}

                            {tab === "payments" && (
                                <div className="space-y-4">
                                    {!account.payments?.length && !account.refunds?.length ? (
                                        <EmptyState icon={CreditCard} title="No payments yet" description="Recorded payments and allocations will appear here." />
                                    ) : (
                                        <>
                                            {account.payments.map(payment => {
                                                const reversed = payment.status === "reversed"
                                                const canReverse = canManageCorrections && payment.status === "posted" && payment.allocation_status === "strict"
                                                const canEditPayment = canReverse
                                                    && (payment.allocations || []).every(allocation => account.obligation_history?.some(item => item.id === (allocation.obligation_id || allocation.item_id || allocation.open_item_id)))
                                                const unappliedAmt = Number(payment.unapplied_amount || 0)
                                                const refundedAmt = Number(payment.refunded_amount || 0)
                                                return (
                                                    <div key={payment.id} className={`rounded-2xl border p-4 ${reversed ? "border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/20" : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"}`}>
                                                        <div className="flex items-start justify-between gap-4">
                                                            <div>
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <p className="font-bold uppercase text-slate-900 dark:text-white">{payment.payment_method || payment.method || "Payment"}</p>
                                                                    <Badge variant={reversed ? "destructive" : "outline"} className={reversed ? "" : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"}>
                                                                        {reversed ? "Reversed" : "Posted"}
                                                                    </Badge>
                                                                    {unappliedAmt > 0 && !reversed && (
                                                                        <Badge variant="outline" className="border-emerald-200 bg-emerald-50/70 text-emerald-700 dark:border-emerald-900 dark:text-emerald-300">
                                                                            Credit {money(unappliedAmt)}
                                                                        </Badge>
                                                                    )}
                                                                    {refundedAmt > 0 && (
                                                                        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:text-amber-300">
                                                                            Refunded {money(refundedAmt)}
                                                                        </Badge>
                                                                    )}
                                                                </div>
                                                                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                                                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                                                                        Paid {shortDate(payment.date || payment.created_at)}
                                                                    </span>
                                                                    {" · "}
                                                                    {formatPaymentTenders(payment)}
                                                                    {payment.created_at && payment.date && shortDate(payment.date) !== shortDate(payment.created_at)
                                                                        ? ` · Logged ${shortDateTime(payment.created_at)}`
                                                                        : ""}
                                                                </p>
                                                                {(payment.receipt_number || payment.reference_number || formatFeeReceiptLabel(payment)) && (
                                                                    <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                                                                        {payment.receipt_number || payment.reference_number ? `Receipt #${payment.receipt_number || payment.reference_number}` : ""}
                                                                        {formatFeeReceiptLabel(payment) ? `${payment.receipt_number || payment.reference_number ? " · " : ""}${formatFeeReceiptLabel(payment)}` : ""}
                                                                    </p>
                                                                )}
                                                                {Boolean(payment.splits?.length) && (
                                                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                                        {payment.splits!.map((sp, sIdx) => (
                                                                            <span key={sp.id || sIdx} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                                                {sp.method === "cash" ? "By hand" : `${String(sp.method).toUpperCase()}${sp.account_name ? ` (${sp.account_name})` : ""}`}: {money(sp.amount)}
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <div className="shrink-0 text-right">
                                                                <p className={`font-black ${reversed ? "text-rose-700 line-through dark:text-rose-300" : "text-emerald-600 dark:text-emerald-300"}`}>{money(payment.amount)}</p>
                                                                <div className="mt-1 flex flex-wrap justify-end gap-1">
                                                                    <Button
                                                                        type="button"
                                                                        variant="ghost"
                                                                        size="xs"
                                                                        onClick={() => {
                                                                            if (!printFinanceReceipt({ student: account.student, payment })) toast.error("Allow popups to print receipt")
                                                                        }}
                                                                    >
                                                                        <Printer className="h-3 w-3" /> Receipt
                                                                    </Button>
                                                                    {!reversed && (
                                                                        <Button
                                                                            type="button"
                                                                            variant="ghost"
                                                                            size="xs"
                                                                            className="text-emerald-700 hover:text-emerald-800 dark:text-emerald-300 dark:hover:text-emerald-200"
                                                                            title="Copy receipt image and open parent's WhatsApp chat"
                                                                            onClick={() => {
                                                                                void shareReceiptOnWhatsApp({
                                                                                    student: account.student,
                                                                                    payment,
                                                                                    summary: account.summary,
                                                                                    accounts: paymentAccounts,
                                                                                })
                                                                            }}
                                                                        >
                                                                            <MessageCircle className="h-3 w-3" /> WhatsApp
                                                                        </Button>
                                                                    )}
                                                                    {canReverse && (
                                                                        <>
                                                                            {canEditPayment && <Button type="button" variant="ghost" size="xs" onClick={() => openEdit({ kind: "payment", payment })}><Pencil className="h-3 w-3" /> Edit</Button>}
                                                                            <Button type="button" variant="ghost" size="xs" className="text-rose-700 dark:text-rose-300" onClick={() => openCorrection({ kind: "payment", payment })}><Ban className="h-3 w-3" /> Reverse</Button>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        {reversed && payment.reversal_reason && <p className="mt-3 rounded-xl bg-white/70 px-3 py-2 text-xs text-rose-700 dark:bg-slate-950/40 dark:text-rose-300">Reason: {payment.reversal_reason}</p>}
                                                        {!!payment.allocations?.length && (
                                                            <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                                                                <p className="mb-1 font-semibold text-slate-500 dark:text-slate-400">{reversed ? "Original allocations (restored)" : "Allocations"}</p>
                                                                {payment.allocations.map((allocation, index) => (
                                                                    <div key={allocation.id || `${payment.id}-${index}`} className={`flex justify-between gap-4 text-slate-500 dark:text-slate-400 ${reversed ? "line-through" : ""}`}>
                                                                        <span className="truncate">{allocation.description || "Allocated item"}</span>
                                                                        <span className="font-semibold text-slate-700 dark:text-slate-200">{money(allocation.amount)}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                )
                                            })}

                                            {Boolean(account.refunds?.length) && (
                                                <div className="space-y-2 pt-2">
                                                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Credit refunds</p>
                                                    {account.refunds!.map(refund => (
                                                        <div key={refund.id} className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/20">
                                                            <div className="flex items-start justify-between gap-3">
                                                                <div>
                                                                    <p className="font-bold uppercase text-amber-950 dark:text-amber-200">{refund.method} Refund{refund.account_name ? ` · ${refund.account_name}` : ""}</p>
                                                                    <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">{shortDate(refund.refund_date)}{refund.refunded_by_name ? ` · By ${refund.refunded_by_name}` : ""}</p>
                                                                    <p className="mt-1.5 text-xs text-amber-900 dark:text-amber-200">{refund.reason}</p>
                                                                </div>
                                                                <p className="font-black text-amber-900 dark:text-amber-200">-{money(refund.amount)}</p>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            )}

                            {tab === "records" && (
                                <div className="space-y-3">
                                    {!account.obligation_history?.length ? (
                                        <EmptyState icon={ReceiptText} title="No finance records" description="Charges and published dues will appear here." />
                                    ) : account.obligation_history.map(item => {
                                        const isCharge = item.type === "charge"
                                        const isOpeningBalance = item.type === "opening_balance" || item.obligation_type === "opening_balance"
                                        const canCorrect = canManageCorrections && (isCharge || item.type === "monthly_fee" || isOpeningBalance) && item.status !== "void" && Number(item.paid_amount || 0) === 0
                                        return (
                                            <div key={item.id} className={`rounded-2xl border p-4 ${item.status === "void" ? "border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/20" : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"}`}>
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <p className="font-bold text-slate-900 dark:text-white">{item.description}</p>
                                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                                            {item.category_name || item.type.replaceAll("_", " ")} · {shortDate(item.due_date || item.month)} · {item.status}
                                                        </p>
                                                        {item.void_reason && <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">Correction: {item.void_reason}</p>}
                                                    </div>
                                                    <div className="shrink-0 text-right">
                                                        <p className={item.status === "void" ? "font-bold text-slate-500 line-through dark:text-slate-400" : "font-bold text-slate-900 dark:text-white"}>{money(item.amount)}</p>
                                                        {canCorrect && <div className="mt-1 flex justify-end gap-1">
                                                            {(isCharge || item.type === "monthly_fee") && (
                                                                <Button type="button" size="xs" variant="ghost" onClick={() => openEdit({ kind: "obligation", item })}><Pencil className="h-3 w-3" /> {isCharge ? "Edit" : "Correct"}</Button>
                                                            )}
                                                            {(isCharge || isOpeningBalance) && <Button type="button" size="xs" variant="ghost" className="text-rose-700 dark:text-rose-300" onClick={() => openCorrection({ kind: "obligation", item })}><Ban className="h-3 w-3" /> Delete</Button>}
                                                        </div>}
                                                        {canManageCorrections && (isCharge || item.type === "monthly_fee" || isOpeningBalance) && item.status !== "void" && Number(item.paid_amount || 0) > 0 &&
                                                            <p className="mt-1 max-w-36 text-xs text-slate-500 dark:text-slate-400">Reverse allocated payment first</p>}
                                                    </div>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}

                            {tab === "rule" && (
                                <div className="space-y-4">
                                    {account.active_fee_rule ? (
                                        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900/60 dark:bg-blue-950/30">
                                            <p className="text-xs font-bold uppercase tracking-wide text-blue-600 dark:text-blue-300">Active monthly fee</p>
                                            <p className="mt-2 text-3xl font-black text-blue-950 dark:text-blue-100">{money(account.active_fee_rule.amount)}</p>
                                            <p className="mt-2 font-semibold text-blue-900 dark:text-blue-200">{account.active_fee_rule.label || account.active_fee_rule.source || "Current fee rule"}</p>
                                            <p className="mt-1 text-sm text-blue-700 dark:text-blue-300">Effective from {shortDate(account.active_fee_rule.effective_from)}</p>
                                            <p className="mt-4 text-xs leading-relaxed text-blue-700/80 dark:text-blue-300/80">
                                                {account.student.status && account.student.status !== "active"
                                                    ? "Student is currently Alumni — monthly billing is paused automatically."
                                                    : "Published monthly dues remain unchanged when a future fee revision is added, and off-campus Alumni months are excluded automatically."}
                                            </p>
                                        </div>
                                    ) : (
                                        <EmptyState icon={CalendarClock} title="No active fee rule" description="Create a base schedule or individual agreement in Setup." />
                                    )}

                                    {Boolean(account.campus_periods?.length) && (
                                        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                                            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                                                <History className="h-4 w-4 text-amber-600" /> Campus Residency &amp; Alumni History
                                            </p>
                                            <div className="mt-3 space-y-2.5 text-xs">
                                                {account.campus_periods!.map((period, index) => (
                                                    <div key={period.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="font-bold text-slate-900 dark:text-white">
                                                                Stay #{index + 1} · {period.entry_type === "readmission" ? "Rejoined campus" : "Admitted / Initial stay"}
                                                            </span>
                                                            <Badge variant="outline" className={period.ended_on ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:text-amber-300" : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:text-emerald-300"}>
                                                                {period.ended_on ? "Left to Alumni" : "Current stay"}
                                                            </Badge>
                                                        </div>
                                                        <p className="mt-1 text-slate-600 dark:text-slate-300">
                                                            {shortDate(period.started_on)} → {period.ended_on ? shortDate(period.ended_on) : "Present"}
                                                            {period.exit_status ? ` · Status: ${String(period.exit_status).replaceAll("_", " ")}` : ""}
                                                        </p>
                                                        {period.exit_reason && <p className="mt-1 text-slate-500">Reason: {period.exit_reason}</p>}
                                                        {period.skip_start_month_billing && (
                                                            <p className="mt-1 font-medium text-amber-700 dark:text-amber-300">Return month monthly fee skipped</p>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {(canAddCharge || canCollectPayment || canManageCorrections) && (
                            <div className="flex flex-wrap gap-2 border-t border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
                                {canAddCharge && (
                                    <Button variant="outline" className="flex-1 gap-2" onClick={() => onAction("charge", studentId)}>
                                        <Plus className="h-4 w-4" /> Add charge
                                    </Button>
                                )}
                                {canManageCorrections && (!account.student.status || account.student.status === "active") && (
                                    <Button variant="outline" className="gap-2" onClick={() => onAction("monthly_fee", studentId)}>
                                        <CalendarClock className="h-4 w-4" /> Monthly fee
                                    </Button>
                                )}
                                {canManageCorrections && (
                                    <Button variant="outline" className="gap-2" onClick={() => onAction("opening_balance", studentId)}>
                                        <WalletCards className="h-4 w-4" /> Opening balance
                                    </Button>
                                )}
                                {canCollectPayment && (
                                    <Button className="flex-1 gap-2 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => onAction("payment", studentId)}>
                                        <CreditCard className="h-4 w-4" /> Collect payment
                                    </Button>
                                )}
                            </div>
                        )}
                    </>
                )}
            </SheetContent>
        </Sheet>

        {/* Reverse / Void confirmation */}
        <Dialog open={Boolean(correction)} onOpenChange={nextOpen => { if (!nextOpen) closeCorrection() }}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={submitCorrection} className="space-y-5">
                    <DialogHeader>
                        <DialogTitle>{correction?.kind === "payment" ? "Reverse payment" : "Void finance item"}</DialogTitle>
                        <DialogDescription>
                            {correction?.kind === "payment"
                                ? "The payment allocations will be restored as pending. The original payment remains in audit history as reversed."
                                : "The unpaid item will be removed from pending totals. The original item remains in audit history as voided."}
                        </DialogDescription>
                    </DialogHeader>
                    <label className="block space-y-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">Reason</span>
                        <Textarea required minLength={3} maxLength={500} rows={3} value={correctionReason} onChange={event => setCorrectionReason(event.target.value)} placeholder="Explain why this correction is required" />
                    </label>
                    <DialogFooter>
                        <Button type="button" variant="outline" disabled={correctionSaving} onClick={closeCorrection}>Cancel</Button>
                        <Button type="submit" variant="destructive" disabled={correctionSaving || correctionReason.trim().length < 3}>
                            {correctionSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : correction?.kind === "payment" ? <RotateCcw className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                            {correction?.kind === "payment" ? "Reverse and remove" : "Void and remove"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>

        {/* Refund Advance Credit dialog */}
        <Dialog open={refundOpen} onOpenChange={nextOpen => { if (!refundSaving) setRefundOpen(nextOpen) }}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={submitRefund} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Refund advance credit</DialogTitle>
                        <DialogDescription>Return unused student credit back to the parent via Cash, UPI, or Bank transfer. Available credit: {money(credit)}.</DialogDescription>
                    </DialogHeader>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Refund amount
                            <Input required type="number" min="0.01" max={credit} step="0.01" value={refundAmount} onChange={e => setRefundAmount(e.target.value)} />
                        </label>
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Date
                            <Input required type="date" value={refundDate} onChange={e => setRefundDate(e.target.value)} />
                        </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Payout method
                            <select className={selectClass} value={refundMethod} onChange={e => { setRefundMethod(e.target.value as "cash" | "upi" | "bank"); setRefundAccountId("") }}>
                                <option value="cash">Cash</option>
                                <option value="upi">UPI</option>
                                <option value="bank">Bank transfer</option>
                            </select>
                        </label>
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Reference (optional)
                            <Input value={refundRef} onChange={e => setRefundRef(e.target.value)} placeholder="UTR / Voucher #" />
                        </label>
                    </div>
                    {refundMethod !== "cash" && (
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Payout account
                            <select required className={selectClass} value={refundAccountId} onChange={e => setRefundAccountId(e.target.value)}>
                                <option value="">Choose account</option>
                                {paymentAccounts.filter(a => a.is_active !== false && a.account_type === refundMethod).map(a => (
                                    <option key={a.id} value={a.id}>{a.account_holder || a.account_name || a.account_type}</option>
                                ))}
                            </select>
                        </label>
                    )}
                    <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Reason
                        <Textarea required minLength={3} maxLength={500} rows={2} value={refundReason} onChange={e => setRefundReason(e.target.value)} placeholder="e.g. Student graduated / parent requested refund" />
                    </label>
                    <DialogFooter>
                        <Button type="button" variant="outline" disabled={refundSaving} onClick={() => setRefundOpen(false)}>Cancel</Button>
                        <Button type="submit" disabled={refundSaving || !Number(refundAmount) || Number(refundAmount) > credit || refundReason.trim().length < 3 || (refundMethod !== "cash" && !refundAccountId)}>
                            {refundSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Confirm refund
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>

        {/* Discount / Waiver dialog */}
        <Dialog open={discountOpen} onOpenChange={nextOpen => { if (!discountSaving) setDiscountOpen(nextOpen) }}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={submitDiscount} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Monthly discount or waiver</DialogTitle>
                        <DialogDescription>Give this student a discount for one month, such as an approved absence for vacation or illness. This does not change other months.</DialogDescription>
                    </DialogHeader>
                    <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Month
                        <Input required type="month" value={discountMonth} onChange={event => setDiscountMonth(event.target.value)} />
                    </label>
                    <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-300">
                        {publishedMonthlyDue
                            ? `Published fee: ${money(publishedMonthlyDue.amount)}${Number(publishedMonthlyDue.paid_amount || 0) > 0 ? ` · already paid ${money(publishedMonthlyDue.paid_amount)}` : ""}`
                            : "This month has not been published. The discount will apply when monthly fees are published."}
                    </p>
                    <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Adjustment
                        <select className={selectClass} value={discountType} onChange={event => setDiscountType(event.target.value as "amount" | "waiver")}>
                            <option value="amount">Discount by an amount</option>
                            <option value="waiver">Waive the full monthly fee</option>
                        </select>
                    </label>
                    {discountType === "amount" && <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Discount amount
                        <Input required type="number" min="0.01" max={publishedMonthlyDue ? Number(publishedMonthlyDue.amount) : undefined} step="0.01" value={discountAmount} onChange={event => setDiscountAmount(event.target.value)} placeholder="e.g. 3000" />
                    </label>}
                    {publishedMonthlyDue && discountType === "amount" && discountValue > 0 &&
                        <p className="text-sm font-semibold text-blue-700 dark:text-blue-300">Corrected monthly fee: {money(discountedFee)}</p>}
                    <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Reason
                        <Textarea required minLength={3} maxLength={440} value={discountReason} onChange={event => setDiscountReason(event.target.value)} placeholder="Vacation, illness, or other approved reason" />
                    </label>
                    {publishedMonthlyDue && Number(publishedMonthlyDue.paid_amount || 0) > 0 &&
                        <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">This month has a payment allocated to it. Reverse that payment in the Payments tab before changing the published fee, then record it against the corrected fee.</p>}
                    <DialogFooter>
                        <Button type="button" variant="outline" disabled={discountSaving} onClick={() => setDiscountOpen(false)}>Cancel</Button>
                        <Button type="submit" disabled={discountSaving || discountReason.trim().length < 3 || (publishedMonthlyDue && Number(publishedMonthlyDue.paid_amount || 0) > 0) || (discountType === "amount" && (!Number.isFinite(discountValue) || discountValue <= 0 || Boolean(publishedMonthlyDue && discountValue > Number(publishedMonthlyDue.amount))))}>
                            {discountSaving && <Loader2 className="h-4 w-4 animate-spin" />} {publishedMonthlyDue ? "Apply correction" : "Schedule discount"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>

        {/* Edit charge / monthly fee / payment dialog */}
        <Dialog open={Boolean(editing)} onOpenChange={nextOpen => { if (!nextOpen && !editSaving) setEditing(null) }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
                <form onSubmit={submitEdit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{editing?.kind === "payment" ? "Edit payment" : editing?.item.type === "monthly_fee" ? "Correct published monthly due" : "Edit charge"}</DialogTitle>
                        <DialogDescription>The original entry is retained as reversed or voided. The corrected entry is posted atomically with an audit reason.</DialogDescription>
                    </DialogHeader>
                    {editing?.kind === "obligation" && editing.item.type !== "monthly_fee" && <>
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Category
                            <select required className={selectClass} value={editCategoryId} onChange={event => setEditCategoryId(event.target.value)}>
                                {editCategories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                            </select>
                        </label>
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Description
                            <Textarea required maxLength={500} value={editDescription} onChange={event => setEditDescription(event.target.value)} />
                        </label>
                    </>}
                    <div className="grid grid-cols-2 gap-3">
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Amount
                            <Input required type="number" min={editing?.kind === "obligation" && editing.item.type === "monthly_fee" ? "0" : "0.01"} step="0.01" value={editAmount} onChange={event => setEditAmount(event.target.value)} />
                        </label>
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">{editing?.kind === "payment" ? "Payment date" : "Due date"}
                            <Input required type="date" value={editDate} onChange={event => setEditDate(event.target.value)} />
                        </label>
                    </div>
                    {editing?.kind === "obligation" && editing.item.type === "monthly_fee" &&
                        <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">This changes only this student’s published fee for {shortDate(editing.item.month)}. The original bill remains in history. Use ₹0 for a full waiver.</p>}
                    {editing?.kind === "payment" && <>
                        <FeeReceiptBookFields
                            value={editWrittenReceipt}
                            onChange={setEditWrittenReceipt}
                            idPrefix="edit-payment"
                        />
                        <PaymentTenderPicker
                            value={editTenderState}
                            onChange={setEditTenderState}
                            accounts={paymentAccounts}
                            totalAmount={editPaymentTotal}
                        />
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">System receipt / ref
                            <Input value={editReceipt} onChange={event => setEditReceipt(event.target.value)} />
                        </label>
                        <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Notes
                            <Textarea value={editNotes} onChange={event => setEditNotes(event.target.value)} />
                        </label>
                        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
                            <p className="text-sm font-bold text-slate-900 dark:text-white">Payment allocation</p>
                            {(account?.obligation_history || []).filter(item => item.status !== "void" && Number(item.balance) >= 0).map(item => {
                                const originalAllocation = Number(editing.payment.allocations?.find(allocation =>
                                    (allocation.obligation_id || allocation.item_id || allocation.open_item_id) === item.id)?.amount || 0)
                                return <label key={item.id} className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                                    <span className="min-w-0 truncate">{item.description} · available {money(Number(item.balance) + originalAllocation)}</span>
                                    <Input className="h-9 w-24 shrink-0" aria-label={`Allocation for ${item.description}`} type="number" min="0" max={Number(item.balance) + originalAllocation} step="0.01"
                                        value={editAllocations[item.id] || ""} onChange={event => setEditAllocations(current => ({ ...current, [item.id]: event.target.value }))} />
                                </label>
                            })}
                            <p className="text-xs text-slate-600 dark:text-slate-400">Allocated {money(editAllocatedSum)} of {money(editPaymentTotal)}</p>
                            {editPaymentTotal - editAllocatedSum > 0.005 && (
                                <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-slate-700 dark:text-slate-300">
                                    <input type="checkbox" checked={editAllowUnapplied} onChange={e => setEditAllowUnapplied(e.target.checked)} />
                                    Keep unallocated difference ({money(editPaymentTotal - editAllocatedSum)}) as advance credit
                                </label>
                            )}
                        </div>
                    </>}
                    <label className="block space-y-1 text-sm font-semibold text-slate-900 dark:text-white">Reason for edit
                        <Textarea required minLength={3} maxLength={500} rows={2} value={editReason} onChange={event => setEditReason(event.target.value)} placeholder="Why is this correction needed?" />
                    </label>
                    <DialogFooter>
                        <Button type="button" variant="outline" disabled={editSaving} onClick={() => setEditing(null)}>Cancel</Button>
                        <Button type="submit" disabled={editSaving || editReason.trim().length < 3 || !editPaymentValid}>
                            {editSaving && <Loader2 className="h-4 w-4 animate-spin" />} Save correction
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
        </>
    )
}

function EmptyState({ icon: Icon, title, description }: { icon: typeof WalletCards; title: string; description: string }) {
    return (
        <div className="rounded-3xl border border-dashed border-slate-200 bg-slate-50 px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900">
            <Icon className="mx-auto h-10 w-10 text-slate-400" />
            <p className="mt-3 font-bold text-slate-900 dark:text-white">{title}</p>
            <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
    )
}
