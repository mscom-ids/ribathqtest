"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
    AlertCircle,
    CalendarClock,
    CheckCircle2,
    Loader2,
    MessageCircle,
    Plus,
    Printer,
    ReceiptText,
    Sparkles,
    Users,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import {
    createIdempotencyKey,
    decimalMoney,
    financeApi,
    financeErrorMessage,
    studentFinanceId,
    type ChargeCategory,
    type FinanceOpenItem,
    type FinancePayment,
    type FinanceStudentBalance,
    type PaymentAccount,
    type StudentFinanceAccount,
    type StudentMonthlyFeeQuote,
} from "@/lib/finance-api"
import {
    allocateOldestFirst,
    currentMonthValue,
    formatFeeReceiptLabel,
    formatPaymentTenders,
    money,
    printFinanceReceipt,
    shareReceiptOnWhatsApp,
    shortDate,
    summarizeMonthlyReceiptPeriod,
    summaryValue,
    todayValue,
} from "./finance-utils"
import {
    buildPaymentTenderPayload,
    createDefaultTenderState,
    FeeReceiptBookFields,
    isPaymentTenderValid,
    PaymentTenderPicker,
    type PaymentTenderState,
} from "./payment-tender-picker"
import { SearchableSelect } from "./searchable-select"

function useResponsiveSheetSide() {
    const [isDesktop, setIsDesktop] = useState(false)
    useEffect(() => {
        const media = window.matchMedia("(min-width: 640px)")
        const update = () => setIsDesktop(media.matches)
        update()
        media.addEventListener("change", update)
        return () => media.removeEventListener("change", update)
    }, [])
    return isDesktop ? "right" as const : "bottom" as const
}

function ActionStudentSelect({
    students,
    value,
    onChange,
    allowAlumni = true,
    defaultAudience,
}: {
    students: FinanceStudentBalance[]
    value: string
    onChange: (value: string) => void
    allowAlumni?: boolean
    defaultAudience?: "active" | "alumni"
}) {
    const hasAlumni = useMemo(
        () => allowAlumni && students.some(s => s.enrollment_status && s.enrollment_status !== "active"),
        [allowAlumni, students],
    )
    const activeCount = useMemo(
        () => students.filter(s => !s.enrollment_status || s.enrollment_status === "active").length,
        [students],
    )
    const alumniCount = useMemo(
        () => students.filter(s => s.enrollment_status && s.enrollment_status !== "active").length,
        [students],
    )

    const [audience, setAudience] = useState<"active" | "alumni" | "all">(() => {
        if (!allowAlumni) return "active"
        if (value) {
            const match = students.find(s => studentFinanceId(s) === value)
            if (match?.enrollment_status && match.enrollment_status !== "active") return "alumni"
        }
        return defaultAudience || "active"
    })
    const effectiveAudience: "active" | "alumni" | "all" = !allowAlumni
        ? "active"
        : defaultAudience && audience === "active" && !value
            ? defaultAudience
            : audience

    const scopedStudents = useMemo(() => {
        if (!allowAlumni || effectiveAudience === "active") {
            return students.filter(s => !s.enrollment_status || s.enrollment_status === "active")
        }
        if (effectiveAudience === "alumni") {
            return students.filter(s => s.enrollment_status && s.enrollment_status !== "active")
        }
        return students
    }, [allowAlumni, effectiveAudience, students])

    const items = useMemo(() => scopedStudents.map(student => {
        const id = studentFinanceId(student)
        const isAlumni = Boolean(student.enrollment_status && student.enrollment_status !== "active")
        const suffix = isAlumni
            ? ` · Alumni (${String(student.enrollment_status).replaceAll("_", " ")})`
            : student.standard
                ? ` · ${student.standard}`
                : ""
        return { id, label: `${student.name} (${id}${suffix})` }
    }), [scopedStudents])

    return (
        <div className="space-y-2">
            {hasAlumni && (
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-900">
                    {([
                        { id: "active", label: `Current (${activeCount})` },
                        { id: "alumni", label: `Alumni (${alumniCount})` },
                        { id: "all", label: `All (${students.length})` },
                    ] as const).map(opt => (
                        <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                                setAudience(opt.id)
                                if (value) {
                                    const current = students.find(s => studentFinanceId(s) === value)
                                    const isCurrentAlumni = Boolean(current?.enrollment_status && current.enrollment_status !== "active")
                                    if ((opt.id === "active" && isCurrentAlumni) || (opt.id === "alumni" && !isCurrentAlumni)) {
                                        onChange("")
                                    }
                                }
                            }}
                            className={`rounded-lg px-2 py-1.5 font-semibold transition ${effectiveAudience === opt.id
                                ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                                }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            )}
            <SearchableSelect
                label={effectiveAudience === "alumni" ? "Alumnus" : "Student"}
                placeholder={effectiveAudience === "alumni" ? "Choose an alumnus" : "Choose a student"}
                searchPlaceholder="Search by name or ID..."
                items={items}
                value={value}
                onChange={onChange}
            />
        </div>
    )
}

function actionSheetClass(side: "right" | "bottom") {
    return side === "right"
        ? "flex h-full w-full flex-col gap-0 border-slate-200 bg-white p-0 sm:max-w-lg dark:border-slate-800 dark:bg-slate-950"
        : "flex max-h-[92vh] flex-col gap-0 rounded-t-3xl border-slate-200 bg-white p-0 dark:border-slate-800 dark:bg-slate-950"
}

export type ChargeSheetMode = "charge" | "monthly_fee" | "opening_balance" | "batch"

function openItemTypeMeta(item: FinanceOpenItem) {
    const obligationType = item.obligation_type || item.type
    if (obligationType === "opening_balance") {
        return { label: "Opening balance", badgeClass: "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200" }
    }
    if (obligationType === "monthly_fee") {
        return { label: "Monthly fee", badgeClass: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200" }
    }
    return { label: item.category_name || "Charge", badgeClass: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" }
}

function defaultDueDateForMonth(monthValue: string) {
    return /^\d{4}-\d{2}$/.test(monthValue) ? `${monthValue}-10` : todayValue()
}

function formatOpenItemDisplay(item: FinanceOpenItem) {
    const obligationType = item.obligation_type || item.type
    const isMedicalCharge = obligationType === "charge" && /medical/i.test(item.category_name || "")
    if (isMedicalCharge) {
        return {
            title: `Medical Expense · ${shortDate(item.due_date || item.month || item.created_at)}`,
            subtitle: `${item.description} · balance ${money(item.balance)}`,
        }
    }
    return {
        title: item.description,
        subtitle: `Due ${shortDate(item.due_date || item.month)} · balance ${money(item.balance)}`,
    }
}

const MODE_KEY_PREFIX: Record<ChargeSheetMode, string> = {
    charge: "charge",
    monthly_fee: "student-monthly-fee",
    opening_balance: "opening-balance",
    batch: "batch-charge",
}

export function AddChargeSheet({
    open,
    onOpenChange,
    students,
    categories,
    initialStudentId,
    initialAudience,
    canManageSetup = false,
    initialMode = "charge",
    defaultMonth,
    onSuccess,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    students: FinanceStudentBalance[]
    categories: ChargeCategory[]
    initialStudentId?: string
    initialAudience?: "active" | "alumni"
    canManageSetup?: boolean
    initialMode?: ChargeSheetMode
    defaultMonth?: string
    onSuccess: (account?: StudentFinanceAccount) => void | Promise<void>
}) {
    const side = useResponsiveSheetSide()
    const [entryMode, setEntryMode] = useState<ChargeSheetMode>("charge")
    const mode: ChargeSheetMode = canManageSetup ? entryMode : "charge"
    const [studentId, setStudentId] = useState("")
    const [categoryId, setCategoryId] = useState("")
    const [amount, setAmount] = useState("")
    const [date, setDate] = useState(todayValue())
    const [dueDate, setDueDate] = useState(todayValue())
    const [dueDateTouched, setDueDateTouched] = useState(false)
    const [description, setDescription] = useState("")
    const [billingMonth, setBillingMonth] = useState(defaultMonth || currentMonthValue())
    const [monthlyDueDate, setMonthlyDueDate] = useState(defaultDueDateForMonth(defaultMonth || currentMonthValue()))
    const [openingCategoryId, setOpeningCategoryId] = useState("")
    const [quote, setQuote] = useState<StudentMonthlyFeeQuote | null>(null)
    const [quoteLoading, setQuoteLoading] = useState(false)
    const [saving, setSaving] = useState(false)
    const operationKey = useRef("")

    // Batch charge fields
    const [batchScope, setBatchScope] = useState<"all" | "standard" | "division" | "students">("standard")
    const [batchStandard, setBatchStandard] = useState("")
    const [batchDivision, setBatchDivision] = useState("")
    const [batchSearch, setBatchSearch] = useState("")
    const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([])

    // Medical-specific fields
    const [illness, setIllness] = useState("")
    const [travelledWith, setTravelledWith] = useState("")
    const [doctorHospital, setDoctorHospital] = useState("")
    const [doctorFee, setDoctorFee] = useState("")
    const [medicineCost, setMedicineCost] = useState("")
    const [xrayCost, setXrayCost] = useState("")
    const [transportCost, setTransportCost] = useState("")
    const [otherCost, setOtherCost] = useState("")

    const activeStudents = useMemo(
        () => students.filter(s => !s.enrollment_status || s.enrollment_status === "active"),
        [students],
    )
    const standards = useMemo(
        () => Array.from(new Set(activeStudents.map(s => s.standard).filter((v): v is string => Boolean(v)))).sort(),
        [activeStudents],
    )
    const divisions = useMemo(
        () => Array.from(new Set(
            activeStudents
                .filter(s => !batchStandard || s.standard === batchStandard)
                .map(s => s.division)
                .filter((v): v is string => Boolean(v)),
        )).sort(),
        [activeStudents, batchStandard],
    )
    const batchTargets = useMemo(() => {
        if (batchScope === "all") return activeStudents
        if (batchScope === "standard") return batchStandard ? activeStudents.filter(s => s.standard === batchStandard) : []
        if (batchScope === "division") {
            return batchStandard && batchDivision
                ? activeStudents.filter(s => s.standard === batchStandard && s.division === batchDivision)
                : []
        }
        return activeStudents.filter(s => batchSelectedIds.includes(studentFinanceId(s)))
    }, [activeStudents, batchScope, batchStandard, batchDivision, batchSelectedIds])

    const filteredBatchStudents = useMemo(() => {
        const q = batchSearch.trim().toLowerCase()
        if (!q) return activeStudents
        return activeStudents.filter(s =>
            s.name.toLowerCase().includes(q)
            || studentFinanceId(s).toLowerCase().includes(q)
            || (s.standard || "").toLowerCase().includes(q),
        )
    }, [activeStudents, batchSearch])

    const selectedCategory = categories.find(c => c.id === categoryId)
    const isMedical = mode === "charge" && Boolean(selectedCategory && /medical/i.test(selectedCategory.name))

    const medicalTotal = useMemo(() => {
        if (!isMedical) return 0
        return [doctorFee, medicineCost, xrayCost, transportCost, otherCost]
            .reduce((sum, v) => sum + (Number(v) || 0), 0)
    }, [isMedical, doctorFee, medicineCost, xrayCost, transportCost, otherCost])

    useEffect(() => {
        if (isMedical) setAmount(medicalTotal > 0 ? medicalTotal.toFixed(2) : "")
    }, [isMedical, medicalTotal])

    // Refresh idempotency key if user edits inputs so legitimate revised charges never collide
    useEffect(() => {
        if (!open) return
        operationKey.current = createIdempotencyKey(MODE_KEY_PREFIX[mode])
    }, [open, mode, studentId, categoryId, amount, date, dueDate, description, billingMonth, monthlyDueDate, openingCategoryId, batchScope, batchStandard, batchDivision, batchSelectedIds])

    function resetMedicalFields() {
        setIllness(""); setTravelledWith(""); setDoctorHospital("")
        setDoctorFee(""); setMedicineCost(""); setXrayCost("")
        setTransportCost(""); setOtherCost("")
    }

    function handleCategoryChange(nextCategoryId: string) {
        const prevMed = Boolean(categories.find(c => c.id === categoryId && /medical/i.test(c.name)))
        const nextMed = Boolean(categories.find(c => c.id === nextCategoryId && /medical/i.test(c.name)))
        setCategoryId(nextCategoryId)
        if (prevMed !== nextMed) {
            resetMedicalFields()
            setAmount("")
        }
    }

    function switchEntryMode(nextMode: ChargeSheetMode) {
        setEntryMode(nextMode)
        setQuote(null)
        setAmount("")
        setDescription("")
        resetMedicalFields()
        operationKey.current = createIdempotencyKey(MODE_KEY_PREFIX[nextMode])
    }

    useEffect(() => {
        if (!open) return
        const resolvedMode = canManageSetup ? initialMode : "charge"
        const resolvedMonth = defaultMonth || currentMonthValue()
        const today = todayValue()
        setEntryMode(resolvedMode)
        setStudentId(initialStudentId || "")
        setCategoryId(categories[0]?.id || "")
        setOpeningCategoryId("")
        setAmount("")
        setDate(today)
        setDueDate(today)
        setDueDateTouched(false)
        setBillingMonth(resolvedMonth)
        setMonthlyDueDate(defaultDueDateForMonth(resolvedMonth))
        setBatchScope(standards.length ? "standard" : "all")
        setBatchStandard(standards[0] || "")
        setBatchDivision("")
        setBatchSearch("")
        setBatchSelectedIds([])
        setQuote(null)
        setDescription("")
        resetMedicalFields()
        operationKey.current = createIdempotencyKey(MODE_KEY_PREFIX[resolvedMode])
    }, [open, initialStudentId, categories, canManageSetup, initialMode, defaultMonth, standards])

    useEffect(() => {
        if (!open || mode !== "monthly_fee" || !studentId || !/^\d{4}-\d{2}$/.test(billingMonth)) {
            setQuote(null)
            setQuoteLoading(false)
            return
        }
        let active = true
        setQuoteLoading(true)
        financeApi.getStudentMonthlyFeeQuote(studentId, billingMonth)
            .then(result => {
                if (!active) return
                if (!result.success) throw new Error(result.error || "Could not load fee rule")
                setQuote(result.quote)
                if (!result.quote.existing_obligation) {
                    const suggested = Number(result.quote.suggested_amount)
                    setAmount(Number.isFinite(suggested) && suggested >= 0 ? String(suggested) : "")
                    setMonthlyDueDate(result.quote.due_date || defaultDueDateForMonth(billingMonth))
                } else {
                    setAmount("")
                }
            })
            .catch(error => {
                if (!active) return
                setQuote(null)
                toast.error(financeErrorMessage(error, "Could not load monthly fee quote"))
            })
            .finally(() => { if (active) setQuoteLoading(false) })
        return () => { active = false }
    }, [open, mode, studentId, billingMonth])

    function buildDescription() {
        if (!isMedical) return description.trim() || undefined
        const parts: string[] = []
        if (illness.trim()) parts.push(`Illness: ${illness.trim()}`)
        if (travelledWith.trim()) parts.push(`Travelled with: ${travelledWith.trim()}`)
        if (doctorHospital.trim()) parts.push(`Doctor/Hospital: ${doctorHospital.trim()}`)
        const costs: string[] = []
        if (Number(doctorFee) > 0) costs.push(`Doctor fee: ₹${Number(doctorFee).toFixed(2)}`)
        if (Number(medicineCost) > 0) costs.push(`Medicine: ₹${Number(medicineCost).toFixed(2)}`)
        if (Number(xrayCost) > 0) costs.push(`X-ray: ₹${Number(xrayCost).toFixed(2)}`)
        if (Number(transportCost) > 0) costs.push(`Transport: ₹${Number(transportCost).toFixed(2)}`)
        if (Number(otherCost) > 0) costs.push(`Other: ₹${Number(otherCost).toFixed(2)}`)
        if (costs.length) parts.push(costs.join(", "))
        if (description.trim()) parts.push(description.trim())
        return parts.join(" | ") || "Medical charge"
    }

    const hasMonthlyFeeConflict = mode === "monthly_fee" && Boolean(quote?.existing_obligation)
    const hasMonthlyCampusIneligible = mode === "monthly_fee" && quote?.campus_eligible === false
    const parsedAmount = Number(amount)
    const canSubmit =
        !saving && (
            mode === "batch"
                ? Boolean(categoryId) && parsedAmount > 0 && Boolean(date) && Boolean(dueDate) && batchTargets.length > 0
                : Boolean(studentId) && (
                    mode === "monthly_fee"
                        ? amount.trim() !== "" && Number.isFinite(parsedAmount) && parsedAmount >= 0 && /^\d{4}-\d{2}$/.test(billingMonth) && Boolean(monthlyDueDate) && !quoteLoading && !hasMonthlyFeeConflict && !hasMonthlyCampusIneligible
                        : mode === "charge"
                            ? Boolean(categoryId) && parsedAmount > 0 && Boolean(date) && Boolean(dueDate)
                            : parsedAmount > 0 && Boolean(date)
                )
        )

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        if (!canSubmit) return
        setSaving(true)
        try {
            if (mode === "batch") {
                const result = await financeApi.addBatchCharge({
                    category_id: categoryId,
                    amount: decimalMoney(amount),
                    date,
                    due_date: dueDate || date,
                    description: description.trim() || undefined,
                    scope_type: batchScope,
                    standard: batchScope === "standard" || batchScope === "division" ? batchStandard : undefined,
                    division: batchScope === "division" ? batchDivision : undefined,
                    student_ids: batchScope === "students" ? batchSelectedIds : undefined,
                    idempotency_key: operationKey.current || (operationKey.current = createIdempotencyKey("batch-charge")),
                })
                if (!result.success) throw new Error(result.error || "Could not post batch charge")
                toast.success(result.message || `Batch charge created for ${result.created_count || batchTargets.length} student(s)`)
                operationKey.current = ""
                await onSuccess()
                onOpenChange(false)
                return
            }

            if (mode === "monthly_fee") {
                const result = await financeApi.addStudentMonthlyFee({
                    student_id: studentId,
                    month: billingMonth,
                    amount: decimalMoney(amount),
                    due_date: monthlyDueDate,
                    description: description.trim() || undefined,
                    idempotency_key: operationKey.current || (operationKey.current = createIdempotencyKey("student-monthly-fee")),
                })
                if (!result.success) throw new Error(result.error || "Could not add monthly fee")
                toast.success(result.message || "Monthly fee added")
                operationKey.current = ""
                await onSuccess(result.account)
                onOpenChange(false)
                return
            }

            if (mode === "opening_balance") {
                const result = await financeApi.addOpeningBalances({
                    as_of_date: date,
                    entries: [{
                        student_id: studentId,
                        amount: decimalMoney(amount),
                        category_id: openingCategoryId || undefined,
                        description: description.trim() || undefined,
                    }],
                    idempotency_key: operationKey.current || (operationKey.current = createIdempotencyKey("opening-balance")),
                })
                if (!result.success) throw new Error(result.error || "Could not add opening balance")
                toast.success(result.message || "Opening balance added")
                operationKey.current = ""
                await onSuccess(result.account)
                onOpenChange(false)
                return
            }

            const result = await financeApi.addCharge({
                student_id: studentId,
                category_id: categoryId,
                amount: decimalMoney(amount),
                date,
                due_date: dueDate || date,
                description: buildDescription(),
                idempotency_key: operationKey.current || (operationKey.current = createIdempotencyKey("charge")),
            })
            if (!result.success) throw new Error(result.error || "Could not add charge")
            toast.success(result.message || "Charge added")
            operationKey.current = ""
            await onSuccess(result.account)
            onOpenChange(false)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not save charge"))
        } finally {
            setSaving(false)
        }
    }

    const medicalInputClass = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
    const sheetTitle = mode === "monthly_fee"
        ? "Add student monthly fee"
        : mode === "opening_balance"
            ? "Add opening balance"
            : mode === "batch"
                ? "Batch charge group"
                : "Add charge"
    const sheetDescription = mode === "monthly_fee"
        ? "Charge an earlier or current month's monthly fee directly to a student account."
        : mode === "opening_balance"
            ? "Record a carry-forward opening balance due on a student's ledger."
            : mode === "batch"
                ? "Apply a fee or charge across an entire class, division, or selected group of active students."
                : isMedical
                    ? "Record a medical expense with itemized costs."
                    : "Add an authorized medical, store, laundry, or other item to the student account."

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side={side} className={actionSheetClass(side)}>
                <SheetHeader className="border-b border-slate-200 px-5 pb-4 pt-6 text-left dark:border-slate-800">
                    <SheetTitle>{sheetTitle}</SheetTitle>
                    <SheetDescription>{sheetDescription}</SheetDescription>
                </SheetHeader>
                <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
                    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
                        {canManageSetup && (
                            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:grid-cols-4 dark:bg-slate-900">
                                {([
                                    { id: "charge", label: "Extra charge" },
                                    { id: "monthly_fee", label: "Monthly fee" },
                                    { id: "opening_balance", label: "Opening balance" },
                                    { id: "batch", label: "Batch group" },
                                ] as const).map(option => (
                                    <button
                                        key={option.id}
                                        type="button"
                                        onClick={() => switchEntryMode(option.id)}
                                        className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${mode === option.id
                                            ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                                            : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                                            }`}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                        )}

                        {open && mode !== "batch" && (
                            <ActionStudentSelect
                                key={`${initialStudentId || ""}:${initialAudience || ""}`}
                                students={students}
                                value={studentId}
                                onChange={setStudentId}
                                allowAlumni={mode !== "monthly_fee"}
                                defaultAudience={initialAudience}
                            />
                        )}

                        {mode === "batch" ? (
                            <>
                                <div className="space-y-2">
                                    <Label htmlFor="batch-category">Category</Label>
                                    <select
                                        id="batch-category"
                                        required
                                        value={categoryId}
                                        onChange={event => setCategoryId(event.target.value)}
                                        className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                    >
                                        {!categories.length && <option value="">No categories available</option>}
                                        {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                                    </select>
                                </div>

                                <div className="space-y-2">
                                    <Label htmlFor="batch-scope">Target students</Label>
                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                        {([
                                            { id: "standard", label: "By class" },
                                            { id: "division", label: "By division" },
                                            { id: "students", label: "Pick list" },
                                            { id: "all", label: "All active" },
                                        ] as const).map(opt => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() => { setBatchScope(opt.id); setBatchDivision("") }}
                                                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${batchScope === opt.id
                                                    ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-200"
                                                    : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
                                                    }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {(batchScope === "standard" || batchScope === "division") && (
                                    <div className={`grid gap-3 ${batchScope === "division" ? "sm:grid-cols-2" : ""}`}>
                                        <div className="space-y-1.5">
                                            <Label htmlFor="batch-standard">Standard / Class</Label>
                                            <select
                                                id="batch-standard"
                                                value={batchStandard}
                                                onChange={e => { setBatchStandard(e.target.value); setBatchDivision("") }}
                                                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                            >
                                                <option value="">Choose standard</option>
                                                {standards.map(s => <option key={s} value={s}>{s}</option>)}
                                            </select>
                                        </div>
                                        {batchScope === "division" && (
                                            <div className="space-y-1.5">
                                                <Label htmlFor="batch-division">Division</Label>
                                                <select
                                                    id="batch-division"
                                                    value={batchDivision}
                                                    onChange={e => setBatchDivision(e.target.value)}
                                                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                                >
                                                    <option value="">Choose division</option>
                                                    {divisions.map(d => <option key={d} value={d}>{d}</option>)}
                                                </select>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {batchScope === "students" && (
                                    <div className="space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
                                        <div className="flex items-center justify-between gap-2">
                                            <Input
                                                value={batchSearch}
                                                onChange={e => setBatchSearch(e.target.value)}
                                                placeholder="Filter students..."
                                                className="h-8 text-xs"
                                            />
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="xs"
                                                onClick={() => {
                                                    const visibleIds = filteredBatchStudents.map(s => studentFinanceId(s))
                                                    const allSelected = visibleIds.every(id => batchSelectedIds.includes(id))
                                                    setBatchSelectedIds(allSelected ? [] : Array.from(new Set([...batchSelectedIds, ...visibleIds])))
                                                }}
                                            >
                                                Toggle shown
                                            </Button>
                                        </div>
                                        <div className="max-h-40 space-y-1 overflow-y-auto">
                                            {filteredBatchStudents.map(student => {
                                                const sid = studentFinanceId(student)
                                                const checked = batchSelectedIds.includes(sid)
                                                return (
                                                    <label key={sid} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-900">
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => setBatchSelectedIds(prev => checked ? prev.filter(x => x !== sid) : [...prev, sid])}
                                                            className="rounded border-slate-300"
                                                        />
                                                        <span className="min-w-0 flex-1 truncate font-medium text-slate-900 dark:text-white">{student.name}</span>
                                                        <span className="shrink-0 text-slate-500">{sid}{student.standard ? ` · ${student.standard}` : ""}</span>
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    </div>
                                )}

                                <div className="grid gap-4 sm:grid-cols-3">
                                    <div className="space-y-2">
                                        <Label htmlFor="batch-amount">Amount per student</Label>
                                        <Input id="batch-amount" inputMode="decimal" type="number" min="0.01" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="batch-date">Charge date</Label>
                                        <Input id="batch-date" type="date" required value={date} onChange={e => { setDate(e.target.value); if (!dueDateTouched) setDueDate(e.target.value) }} />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="batch-due">Due date</Label>
                                        <Input id="batch-due" type="date" required value={dueDate} onChange={e => { setDueDate(e.target.value); setDueDateTouched(true) }} />
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    <Label htmlFor="batch-desc">Description</Label>
                                    <Textarea id="batch-desc" rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="e.g. Exam fee, Kitabh set, Annual day" />
                                </div>

                                <div className="flex items-center justify-between rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-semibold text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
                                    <span className="flex items-center gap-2">
                                        <Users className="h-4 w-4 shrink-0" />
                                        Targets {batchTargets.length} active student{batchTargets.length === 1 ? "" : "s"}
                                    </span>
                                    <span>{parsedAmount > 0 ? `Total: ${money(parsedAmount * batchTargets.length)}` : "—"}</span>
                                </div>
                            </>
                        ) : mode === "monthly_fee" ? (
                            <>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div className="space-y-2">
                                        <Label htmlFor="monthly-fee-month">Billing month</Label>
                                        <Input
                                            id="monthly-fee-month"
                                            type="month"
                                            required
                                            value={billingMonth}
                                            onChange={event => setBillingMonth(event.target.value)}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="monthly-fee-due">Due date</Label>
                                        <Input
                                            id="monthly-fee-due"
                                            type="date"
                                            required
                                            value={monthlyDueDate}
                                            onChange={event => setMonthlyDueDate(event.target.value)}
                                        />
                                    </div>
                                </div>

                                {studentId && (
                                    <div className={`rounded-2xl border p-3.5 text-xs ${hasMonthlyFeeConflict || hasMonthlyCampusIneligible
                                        ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
                                        : "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300"
                                        }`}>
                                        {quoteLoading ? (
                                            <span className="flex items-center gap-2">
                                                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                                                Checking fee rule and existing bill for this month…
                                            </span>
                                        ) : quote?.campus_eligible === false ? (
                                            <div className="flex items-start gap-2.5">
                                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                                                <div className="space-y-1">
                                                    <p className="font-semibold">Monthly fee skipped for this month.</p>
                                                    <p>{quote.campus_reason || "Student was not on campus during this month."}</p>
                                                </div>
                                            </div>
                                        ) : quote?.existing_obligation ? (
                                            <div className="flex items-start gap-2.5">
                                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                                                <div className="space-y-1">
                                                    <p className="font-semibold">A monthly fee entry already exists for this month.</p>
                                                    <p>
                                                        Status: <span className="font-semibold capitalize">{quote.existing_obligation.status}</span> · Billed {money(quote.existing_obligation.amount)} · Balance {money(quote.existing_obligation.balance)}.
                                                    </p>
                                                    <p className="opacity-80">Open the student ledger to view, edit, or collect payment on that month.</p>
                                                </div>
                                            </div>
                                        ) : quote ? (
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="flex items-center gap-2">
                                                    <CalendarClock className="h-4 w-4 shrink-0 text-blue-600" />
                                                    <span>{quote.source_label || "Configured fee rule"}</span>
                                                </div>
                                                <span className="font-bold text-slate-950 dark:text-white">
                                                    Suggested {money(quote.suggested_amount)}
                                                </span>
                                            </div>
                                        ) : (
                                            <span>Select an earlier or current month to check the student&apos;s fee rate.</span>
                                        )}
                                    </div>
                                )}

                                <div className="space-y-2">
                                    <Label htmlFor="monthly-fee-amount">Monthly fee amount (enter 0 to waive)</Label>
                                    <Input
                                        id="monthly-fee-amount"
                                        inputMode="decimal"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        required
                                        disabled={hasMonthlyFeeConflict || hasMonthlyCampusIneligible}
                                        value={amount}
                                        onChange={event => setAmount(event.target.value)}
                                        placeholder="0.00"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="monthly-fee-description">Description (optional)</Label>
                                    <Textarea
                                        id="monthly-fee-description"
                                        rows={2}
                                        value={description}
                                        onChange={event => setDescription(event.target.value)}
                                        placeholder="Defaults to Monthly fee - Month Year"
                                    />
                                </div>
                            </>
                        ) : mode === "opening_balance" ? (
                            <>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div className="space-y-2">
                                        <Label htmlFor="opening-amount">Opening balance amount</Label>
                                        <Input
                                            id="opening-amount"
                                            inputMode="decimal"
                                            type="number"
                                            min="0.01"
                                            step="0.01"
                                            required
                                            value={amount}
                                            onChange={event => setAmount(event.target.value)}
                                            placeholder="0.00"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="opening-date">As-of / due date</Label>
                                        <Input
                                            id="opening-date"
                                            type="date"
                                            required
                                            value={date}
                                            onChange={event => setDate(event.target.value)}
                                        />
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="opening-category">Category (optional)</Label>
                                    <select
                                        id="opening-category"
                                        value={openingCategoryId}
                                        onChange={event => setOpeningCategoryId(event.target.value)}
                                        className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                    >
                                        <option value="">General opening balance</option>
                                        {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="opening-description">Description (optional)</Label>
                                    <Textarea
                                        id="opening-description"
                                        rows={2}
                                        value={description}
                                        onChange={event => setDescription(event.target.value)}
                                        placeholder="Previous term balance / carry-forward due"
                                    />
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="space-y-2">
                                    <Label htmlFor="charge-category">Category</Label>
                                    <select
                                        id="charge-category"
                                        required
                                        value={categoryId}
                                        onChange={event => handleCategoryChange(event.target.value)}
                                        className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                    >
                                        {!categories.length && <option value="">No authorized categories</option>}
                                        {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                                    </select>
                                </div>

                                {isMedical ? (
                                    <>
                                        <div className="space-y-2">
                                            <Label htmlFor="med-illness">Illness / Medical condition</Label>
                                            <Input id="med-illness" value={illness} onChange={e => setIllness(e.target.value)} placeholder="e.g. Fever, fracture, eye infection" />
                                        </div>
                                        <div className="grid gap-4 sm:grid-cols-2">
                                            <div className="space-y-2">
                                                <Label htmlFor="med-travelled">Travelled with (mentor)</Label>
                                                <Input id="med-travelled" value={travelledWith} onChange={e => setTravelledWith(e.target.value)} placeholder="Mentor name" />
                                            </div>
                                            <div className="space-y-2">
                                                <Label htmlFor="med-doctor">Doctor / Hospital name</Label>
                                                <Input id="med-doctor" value={doctorHospital} onChange={e => setDoctorHospital(e.target.value)} placeholder="Doctor or hospital" />
                                            </div>
                                        </div>

                                        <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
                                            <p className="mb-3 text-sm font-semibold text-slate-700 dark:text-slate-300">Cost breakdown</p>
                                            <div className="grid gap-3 sm:grid-cols-2">
                                                <div className="space-y-1">
                                                    <Label htmlFor="med-doctor-fee" className="text-xs">Doctor fee</Label>
                                                    <input id="med-doctor-fee" type="number" inputMode="decimal" min="0" step="0.01" value={doctorFee} onChange={e => setDoctorFee(e.target.value)} placeholder="0.00" className={medicalInputClass} />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label htmlFor="med-medicine" className="text-xs">Medicine</Label>
                                                    <input id="med-medicine" type="number" inputMode="decimal" min="0" step="0.01" value={medicineCost} onChange={e => setMedicineCost(e.target.value)} placeholder="0.00" className={medicalInputClass} />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label htmlFor="med-xray" className="text-xs">X-ray</Label>
                                                    <input id="med-xray" type="number" inputMode="decimal" min="0" step="0.01" value={xrayCost} onChange={e => setXrayCost(e.target.value)} placeholder="0.00" className={medicalInputClass} />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label htmlFor="med-transport" className="text-xs">Auto / Transport</Label>
                                                    <input id="med-transport" type="number" inputMode="decimal" min="0" step="0.01" value={transportCost} onChange={e => setTransportCost(e.target.value)} placeholder="0.00" className={medicalInputClass} />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label htmlFor="med-other" className="text-xs">Other charges</Label>
                                                    <input id="med-other" type="number" inputMode="decimal" min="0" step="0.01" value={otherCost} onChange={e => setOtherCost(e.target.value)} placeholder="0.00" className={medicalInputClass} />
                                                </div>
                                                <div className="flex items-end">
                                                    <div className="w-full rounded-lg bg-emerald-50 px-3 py-2.5 text-center dark:bg-emerald-950/40">
                                                        <p className="text-[10px] font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Total</p>
                                                        <p className="text-lg font-black text-emerald-700 dark:text-emerald-300">₹{medicalTotal.toFixed(2)}</p>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="grid gap-4 sm:grid-cols-2">
                                            <div className="space-y-2">
                                                <Label htmlFor="charge-date">Charge date</Label>
                                                <Input id="charge-date" type="date" required value={date} onChange={event => { setDate(event.target.value); if (!dueDateTouched) setDueDate(event.target.value) }} />
                                            </div>
                                            <div className="space-y-2">
                                                <Label htmlFor="charge-due-date">Due date</Label>
                                                <Input id="charge-due-date" type="date" required value={dueDate} onChange={event => { setDueDate(event.target.value); setDueDateTouched(true) }} />
                                            </div>
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="charge-description">Additional notes</Label>
                                            <Textarea id="charge-description" rows={2} value={description} onChange={event => setDescription(event.target.value)} placeholder="Any extra details (optional)" />
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="grid gap-4 sm:grid-cols-3">
                                            <div className="space-y-2">
                                                <Label htmlFor="charge-amount">Amount</Label>
                                                <Input id="charge-amount" inputMode="decimal" type="number" min="0.01" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)} placeholder="0.00" />
                                            </div>
                                            <div className="space-y-2">
                                                <Label htmlFor="charge-date">Charge date</Label>
                                                <Input id="charge-date" type="date" required value={date} onChange={event => { setDate(event.target.value); if (!dueDateTouched) setDueDate(event.target.value) }} />
                                            </div>
                                            <div className="space-y-2">
                                                <Label htmlFor="charge-due-date">Due date</Label>
                                                <Input id="charge-due-date" type="date" required value={dueDate} onChange={event => { setDueDate(event.target.value); setDueDateTouched(true) }} />
                                            </div>
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="charge-description">Description</Label>
                                            <Textarea id="charge-description" rows={3} value={description} onChange={event => setDescription(event.target.value)} placeholder="Short reason or bill reference" />
                                        </div>
                                    </>
                                )}
                            </>
                        )}

                        <div className="rounded-2xl bg-blue-50 p-4 text-sm text-blue-800 dark:bg-blue-950/30 dark:text-blue-200">
                            {mode === "opening_balance"
                                ? "This posts an audited opening balance obligation to the student account so payments can be allocated against it immediately."
                                : mode === "monthly_fee"
                                    ? "This bills the selected month using the student's applicable fee rule without changing other months or existing receipts."
                                    : mode === "batch"
                                        ? "One charge item per selected student will be posted atomically using today's idempotency lock."
                                        : "This creates a new ledger item. Existing dues and payments are not changed."}
                        </div>
                    </div>
                    <SheetFooter className="border-t border-slate-200 p-4 dark:border-slate-800">
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                        <Button type="submit" disabled={!canSubmit} className="gap-2 bg-blue-600 text-white hover:bg-blue-700">
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                            {saving
                                ? "Saving…"
                                : mode === "monthly_fee"
                                    ? "Add monthly fee"
                                    : mode === "opening_balance"
                                        ? "Add opening balance"
                                        : mode === "batch"
                                            ? `Post batch charge (${batchTargets.length})`
                                            : "Add charge"}
                        </Button>
                    </SheetFooter>
                </form>
            </SheetContent>
        </Sheet>
    )
}

export function CollectPaymentSheet({
    open,
    onOpenChange,
    students,
    accounts,
    initialStudentId,
    initialAudience,
    initialObligationId,
    initialAccount,
    onSuccess,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    students: FinanceStudentBalance[]
    accounts: PaymentAccount[]
    initialStudentId?: string
    initialAudience?: "active" | "alumni"
    initialObligationId?: string
    initialAccount?: StudentFinanceAccount | null
    onSuccess: (account?: StudentFinanceAccount) => void | Promise<void>
}) {
    const side = useResponsiveSheetSide()
    const [studentId, setStudentId] = useState("")
    const [studentAccount, setStudentAccount] = useState<StudentFinanceAccount | null>(null)
    const [accountLoading, setAccountLoading] = useState(false)
    const [amount, setAmount] = useState("")
    const [paymentDate, setPaymentDate] = useState(todayValue())
    const [tenderState, setTenderState] = useState<PaymentTenderState>(createDefaultTenderState)
    const [reference, setReference] = useState("")
    const [writtenReceipt, setWrittenReceipt] = useState("")
    const [notes, setNotes] = useState("")
    const [allocationAmounts, setAllocationAmounts] = useState<Record<string, string>>({})
    const [allowUnapplied, setAllowUnapplied] = useState(false)
    const [applyingCredit, setApplyingCredit] = useState(false)
    const [saving, setSaving] = useState(false)
    const [recordedReceipt, setRecordedReceipt] = useState<{
        account: StudentFinanceAccount
        payment: FinancePayment
    } | null>(null)
    const operationKey = useRef("")
    const prefilledObligation = useRef<string | null>(null)
    const accountRequestId = useRef(0)

    function resetForNewPayment(nextStudent: string, keepAccount?: StudentFinanceAccount | null) {
        accountRequestId.current += 1
        prefilledObligation.current = null
        setAccountLoading(false)
        setStudentId(nextStudent)
        setAmount("")
        setPaymentDate(todayValue())
        setTenderState(createDefaultTenderState())
        setReference("")
        setWrittenReceipt("")
        setNotes("")
        setAllocationAmounts({})
        setAllowUnapplied(false)
        setRecordedReceipt(null)
        setStudentAccount(keepAccount && studentFinanceId(keepAccount.student) === nextStudent ? keepAccount : null)
        operationKey.current = createIdempotencyKey("payment")
    }

    const wasOpenRef = useRef(false)
    useEffect(() => {
        if (open && !wasOpenRef.current) {
            resetForNewPayment(initialStudentId || "", initialAccount || null)
        }
        wasOpenRef.current = open
    }, [open, initialStudentId, initialAccount])

    const loadedStudentId = studentFinanceId(studentAccount?.student)

    useEffect(() => {
        if (!open || !studentId) {
            accountRequestId.current += 1
            setStudentAccount(null)
            setAccountLoading(false)
            return
        }
        if (loadedStudentId === studentId) {
            setAccountLoading(false)
            return
        }
        let active = true
        const requestId = ++accountRequestId.current
        setAccountLoading(true)
        financeApi.getStudentAccount(studentId)
            .then(result => {
                if (!active || requestId !== accountRequestId.current) return
                if (!result.success) throw new Error(result.error || "Could not load account")
                setStudentAccount(result.account)
                setAccountLoading(false)
            })
            .catch(error => {
                if (!active || requestId !== accountRequestId.current) return
                toast.error(financeErrorMessage(error, "Could not load account"))
                setAccountLoading(false)
            })
            .finally(() => {
                if (active && requestId === accountRequestId.current) setAccountLoading(false)
            })
        return () => { active = false }
    }, [open, studentId, loadedStudentId])

    const availableCredit = summaryValue(studentAccount?.summary, "credit_balance", "credits")
    const openItems = useMemo(() => studentAccount?.open_items || [], [studentAccount?.open_items])

    useEffect(() => {
        if (!open || !initialObligationId || !studentAccount) return
        if (studentFinanceId(studentAccount.student) !== studentId) return
        if (prefilledObligation.current === initialObligationId) return
        const target = openItems.find(item => (item.obligation_id || item.id) === initialObligationId)
        if (!target) return
        const targetKey = target.obligation_id || target.id
        const balance = Math.round((Number(target.balance) || 0) * 100) / 100
        if (balance <= 0) return
        prefilledObligation.current = initialObligationId
        const value = String(balance)
        setAmount(value)
        setAllocationAmounts({ [targetKey]: value })
    }, [open, initialObligationId, studentAccount, studentId, openItems])

    // Refresh idempotency key on edits so repeated submissions with altered amounts are distinct
    useEffect(() => {
        if (!open || recordedReceipt) return
        operationKey.current = createIdempotencyKey("payment")
    }, [open, recordedReceipt, studentId, amount, paymentDate, tenderState, reference, writtenReceipt, notes, allocationAmounts, allowUnapplied])

    const allocationEntries = useMemo(() => {
        const result: Array<{ item: FinanceOpenItem; obligationId: string; amount: number }> = []
        for (const item of openItems) {
            const obligationId = item.obligation_id || item.id
            const enteredPaise = Math.max(0, Math.round((Number(allocationAmounts[obligationId] || 0)) * 100))
            if (enteredPaise <= 0) continue
            const balancePaise = Math.max(0, Math.round((Number(item.balance) || 0) * 100))
            const appliedPaise = Math.min(enteredPaise, balancePaise)
            if (appliedPaise > 0) {
                result.push({ item, obligationId, amount: appliedPaise / 100 })
            }
        }
        return result
    }, [openItems, allocationAmounts])
    const allocatedAmount = useMemo(
        () => Math.round(allocationEntries.reduce((total, entry) => total + entry.amount, 0) * 100) / 100,
        [allocationEntries],
    )
    const receiptPeriodSummary = useMemo(
        () => summarizeMonthlyReceiptPeriod(allocationEntries.map(entry => entry.item)),
        [allocationEntries],
    )
    const paymentAmount = Number(amount) || 0
    const tenderValid = isPaymentTenderValid(tenderState, paymentAmount, accounts)
    const unappliedDelta = Math.round((paymentAmount - allocatedAmount) * 100) / 100
    const overAllocated = allocatedAmount - paymentAmount > 0.005
    const exactMatch = paymentAmount > 0 && Math.abs(unappliedDelta) < 0.005
    const validWithAdvance = paymentAmount > 0 && !overAllocated && (exactMatch || (allowUnapplied && unappliedDelta > 0))

    function formatAmountText(value: number) {
        const rounded = Math.round(value * 100) / 100
        return rounded > 0 ? String(rounded) : ""
    }

    function updateAllocationAmount(obligationId: string, rawValue: string, itemBalance: number) {
        if (rawValue === "") {
            setAllocationAmounts(current => ({ ...current, [obligationId]: "" }))
            return
        }
        const requested = Number(rawValue)
        if (!Number.isFinite(requested)) return
        const currentValue = Number(allocationAmounts[obligationId] || 0)
        const allocatedToOtherItems = Math.max(0, Math.round((allocatedAmount - currentValue) * 100) / 100)
        const outstandingBalance = Math.max(0, Math.round((Number(itemBalance) || 0) * 100) / 100)
        const nextValue = Math.max(0, Math.min(Math.round(requested * 100) / 100, outstandingBalance))
        const nextTotal = Math.round((allocatedToOtherItems + nextValue) * 100) / 100

        setAllocationAmounts(current => ({ ...current, [obligationId]: String(nextValue) }))
        if (!amount.trim() || paymentAmount < nextTotal) {
            setAmount(formatAmountText(nextTotal))
        }
    }

    function applyRowBalance(obligationId: string, itemBalance: number) {
        const currentValue = Number(allocationAmounts[obligationId] || 0)
        if (currentValue > 0) {
            setAllocationAmounts(current => ({ ...current, [obligationId]: "" }))
            return
        }
        const allocatedToOtherItems = Math.max(0, Math.round((allocatedAmount - currentValue) * 100) / 100)
        const outstandingBalance = Math.max(0, Math.round((Number(itemBalance) || 0) * 100) / 100)
        const remainingCash = Math.max(0, Math.round((paymentAmount - allocatedToOtherItems) * 100) / 100)
        const targetAmount = paymentAmount > 0 && remainingCash > 0 && remainingCash < outstandingBalance
            ? remainingCash
            : outstandingBalance
        const nextTotal = Math.round((allocatedToOtherItems + targetAmount) * 100) / 100

        setAllocationAmounts(current => ({ ...current, [obligationId]: String(targetAmount) }))
        if (!amount.trim() || paymentAmount < nextTotal) {
            setAmount(formatAmountText(nextTotal))
        }
    }

    function autoAllocateOldest() {
        if (!openItems.length) return
        if (paymentAmount <= 0) {
            const next: Record<string, string> = {}
            let total = 0
            for (const item of openItems) {
                const bal = Math.max(0, Math.round((Number(item.balance) || 0) * 100) / 100)
                if (bal <= 0) continue
                next[item.obligation_id || item.id] = String(bal)
                total = Math.round((total + bal) * 100) / 100
            }
            setAllocationAmounts(next)
            setAmount(formatAmountText(total))
            return
        }

        const preview = allocateOldestFirst(openItems, paymentAmount)
        const next: Record<string, string> = {}
        for (const entry of preview.allocations) {
            if (entry.amount > 0) next[entry.item.obligation_id || entry.item.id] = String(entry.amount)
        }
        setAllocationAmounts(next)
        if (preview.credit > 0) setAllowUnapplied(true)
    }

    async function applyAvailableCredit() {
        if (!studentId || availableCredit <= 0 || !openItems.length) return
        setApplyingCredit(true)
        try {
            const preview = allocateOldestFirst(openItems, availableCredit)
            const result = await financeApi.applyCredit({
                student_id: studentId,
                allocations: preview.allocations.map(entry => ({
                    obligation_id: entry.item.obligation_id || entry.item.id,
                    amount: decimalMoney(entry.amount),
                })),
                idempotency_key: createIdempotencyKey("apply-credit"),
            })
            if (!result.success) throw new Error(result.error || "Could not apply credit")
            toast.success(result.message || `Applied ${money(Number(result.applied_amount || 0))} from advance credit`)
            setAllocationAmounts({})
            if (result.account) setStudentAccount(result.account)
            await onSuccess(result.account)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not apply advance credit"))
        } finally {
            setApplyingCredit(false)
        }
    }

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        if (!studentId || paymentAmount <= 0 || !validWithAdvance || !tenderValid) return
        const previousPaymentIds = new Set((studentAccount?.payments || []).map(p => p.id))
        const hadLoadedAccount = Boolean(studentAccount && studentFinanceId(studentAccount.student) === studentId)
        setSaving(true)
        try {
            const tenderPayload = buildPaymentTenderPayload(tenderState, accounts)
            const result = await financeApi.recordPayment({
                student_id: studentId,
                amount: decimalMoney(amount),
                ...tenderPayload,
                date: paymentDate,
                reference_number: reference.trim() || undefined,
                fee_receipt_number: writtenReceipt.trim() || undefined,
                notes: notes.trim() || undefined,
                allow_unapplied: allowUnapplied || undefined,
                allocations: allocationEntries.map(({ obligationId, amount: allocationAmount }) => ({
                    obligation_id: obligationId,
                    amount: decimalMoney(allocationAmount),
                })),
                idempotency_key: operationKey.current || (operationKey.current = createIdempotencyKey("payment")),
            })
            if (!result.success) throw new Error(result.error || "Could not record payment")
            toast.success(result.message || "Payment recorded")
            operationKey.current = ""
            const nextAccount = result.account
            await onSuccess(nextAccount)
            const recordedId = result.payment?.id
            const createdPayment =
                (recordedId ? nextAccount?.payments?.find(p => p.id === recordedId) : undefined) ||
                result.payment ||
                (hadLoadedAccount
                    ? nextAccount?.payments?.find(p => p.status !== "reversed" && !previousPaymentIds.has(p.id))
                    : undefined) ||
                null
            if (nextAccount && createdPayment) {
                setStudentAccount(nextAccount)
                setRecordedReceipt({ account: nextAccount, payment: createdPayment })
            } else {
                onOpenChange(false)
            }
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not record payment"))
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side={side} className={actionSheetClass(side)}>
                <SheetHeader className="border-b border-slate-200 px-5 pb-4 pt-6 text-left dark:border-slate-800">
                    <SheetTitle>{recordedReceipt ? "Payment recorded" : "Collect payment"}</SheetTitle>
                    <SheetDescription>
                        {recordedReceipt
                            ? "Receipt issued and saved to the immutable ledger."
                            : "Choose which due items receive this payment or keep surplus as advance credit."}
                    </SheetDescription>
                </SheetHeader>

                {recordedReceipt ? (
                    <div className="flex min-h-0 flex-1 flex-col">
                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                            <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-5 text-center dark:border-emerald-900/60 dark:bg-emerald-950/30">
                                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400" />
                                <p className="mt-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                                    Receipt {recordedReceipt.payment.receipt_number || "Issued"}
                                    {formatFeeReceiptLabel(recordedReceipt.payment) ? ` · ${formatFeeReceiptLabel(recordedReceipt.payment)}` : ""}
                                </p>
                                <p className="mt-1 text-3xl font-black text-slate-950 dark:text-white">
                                    {money(recordedReceipt.payment.amount)}
                                </p>
                                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                                    {recordedReceipt.account.student.name} · {shortDate(recordedReceipt.payment.date || recordedReceipt.payment.created_at)} · {formatPaymentTenders(recordedReceipt.payment)}
                                </p>
                            </div>

                            {!!recordedReceipt.payment.splits?.length && (
                                <div className="space-y-1.5 rounded-2xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                                    <p className="font-bold text-slate-900 dark:text-white">Split accounts</p>
                                    {recordedReceipt.payment.splits.map((sp, idx) => (
                                        <div key={sp.id || idx} className="flex justify-between gap-4 text-slate-600 dark:text-slate-300">
                                            <span className="truncate">
                                                {sp.method === "cash" ? "By hand (Cash)" : `${String(sp.method).toUpperCase()}${sp.account_name ? ` · ${sp.account_name}` : ""}`}
                                                {sp.reference_number ? ` · ${sp.reference_number}` : ""}
                                            </span>
                                            <span className="font-semibold text-slate-900 dark:text-white">{money(sp.amount)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {!!recordedReceipt.payment.allocations?.length && (
                                <div className="space-y-1.5 rounded-2xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                                    <p className="font-bold text-slate-900 dark:text-white">Applied to dues</p>
                                    {recordedReceipt.payment.allocations.map((a, idx) => (
                                        <div key={a.id || idx} className="flex justify-between gap-4 text-slate-600 dark:text-slate-300">
                                            <span className="truncate">{a.description || "Fee item"}</span>
                                            <span className="font-semibold text-slate-900 dark:text-white">{money(a.amount)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {Number(recordedReceipt.payment.unapplied_amount || 0) > 0 && (
                                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                                    Advance credit stored on account: {money(recordedReceipt.payment.unapplied_amount)}
                                </div>
                            )}

                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="flex-1 gap-2"
                                    onClick={() => {
                                        const ok = printFinanceReceipt({
                                            student: recordedReceipt.account.student,
                                            payment: recordedReceipt.payment,
                                        })
                                        if (!ok) toast.error("Allow popups in your browser to print the receipt")
                                    }}
                                >
                                    <Printer className="h-4 w-4" /> Print PDF
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="flex-1 gap-2 border-emerald-200 bg-emerald-50 font-semibold text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                                    onClick={() => {
                                        void shareReceiptOnWhatsApp({
                                            student: recordedReceipt.account.student,
                                            payment: recordedReceipt.payment,
                                            summary: recordedReceipt.account.summary,
                                            accounts,
                                        })
                                    }}
                                >
                                    <MessageCircle className="h-4 w-4" /> WhatsApp
                                </Button>
                            </div>
                        </div>
                        <SheetFooter className="flex-col gap-2 border-t border-slate-200 p-4 sm:flex-row sm:flex-wrap sm:justify-between dark:border-slate-800">
                            <div className="flex flex-1 flex-wrap gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="flex-1 sm:flex-initial"
                                    onClick={() => resetForNewPayment("", null)}
                                >
                                    Another student
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="flex-1 border-emerald-200 bg-emerald-50 font-semibold text-emerald-800 hover:bg-emerald-100 sm:flex-initial dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/60"
                                    onClick={() => {
                                        const sameStudentId = studentFinanceId(recordedReceipt.account.student) || studentId
                                        resetForNewPayment(sameStudentId, recordedReceipt.account)
                                    }}
                                >
                                    Collect for same
                                </Button>
                            </div>
                            <Button type="button" className="bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950" onClick={() => onOpenChange(false)}>
                                Done
                            </Button>
                        </SheetFooter>
                    </div>
                ) : (
                    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
                        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
                            {open && (
                                <ActionStudentSelect
                                    key={`${initialStudentId || ""}:${initialAudience || ""}`}
                                    students={students}
                                    value={studentId}
                                    onChange={value => { setStudentId(value); setStudentAccount(null); setAllocationAmounts({}); setAllowUnapplied(false) }}
                                    allowAlumni={true}
                                    defaultAudience={initialAudience}
                                />
                            )}

                            {availableCredit > 0 && openItems.length > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
                                    <div>
                                        <p className="font-bold text-emerald-900 dark:text-emerald-200">Advance credit available: {money(availableCredit)}</p>
                                        <p className="text-emerald-700 dark:text-emerald-300">Apply existing student credit before collecting fresh cash.</p>
                                    </div>
                                    <Button type="button" size="xs" disabled={applyingCredit} className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700" onClick={applyAvailableCredit}>
                                        {applyingCredit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                                        Apply credit
                                    </Button>
                                </div>
                            )}

                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="payment-amount">Amount received</Label>
                                    <Input id="payment-amount" inputMode="decimal" type="number" min="0.01" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)} placeholder="0.00" />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="payment-date">Payment date</Label>
                                    <Input id="payment-date" type="date" required value={paymentDate} onChange={event => setPaymentDate(event.target.value)} />
                                </div>
                            </div>

                            <FeeReceiptBookFields
                                value={writtenReceipt}
                                onChange={setWrittenReceipt}
                                qualifies={receiptPeriodSummary.qualifies}
                                periodLabel={receiptPeriodSummary.periodLabel}
                                includesAdFee={receiptPeriodSummary.includesAdFee}
                                idPrefix="collect-payment"
                            />

                            <PaymentTenderPicker
                                value={tenderState}
                                onChange={setTenderState}
                                accounts={accounts}
                                totalAmount={paymentAmount}
                            />

                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="payment-reference">System receipt / reference</Label>
                                    <Input id="payment-reference" value={reference} onChange={event => setReference(event.target.value)} placeholder="Auto RQ-YYMM-XXXX if blank" />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="payment-notes">Notes</Label>
                                    <Input id="payment-notes" value={notes} onChange={event => setNotes(event.target.value)} placeholder="Optional" />
                                </div>
                            </div>

                            <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white">Manual payment allocation</p>
                                        <p className="text-xs text-slate-500">Enter or click an item (opening balance, monthly fee, or charge) to apply payment.</p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {Boolean(openItems.length) && (
                                            <Button type="button" variant="outline" size="xs" onClick={autoAllocateOldest}>
                                                {paymentAmount > 0 ? "Auto-fill oldest" : "Pay all dues"}
                                            </Button>
                                        )}
                                        {accountLoading && <Loader2 className="h-4 w-4 animate-spin text-blue-600" />}
                                    </div>
                                </div>
                                {!studentId ? (
                                    <p className="mt-4 text-sm text-slate-500">Choose a student to allocate their payment.</p>
                                ) : !openItems.length ? (
                                    <div className="mt-4 space-y-3">
                                        <p className="text-sm text-slate-500">This student has no outstanding due items.</p>
                                        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                                            <input type="checkbox" checked={allowUnapplied} onChange={e => setAllowUnapplied(e.target.checked)} className="mt-0.5" />
                                            <span>
                                                <strong className="text-slate-900 dark:text-white">Record as Advance Credit</strong>
                                                <span className="block text-slate-500">Stores the full payment on the student&apos;s advance wallet for future fees.</span>
                                            </span>
                                        </label>
                                    </div>
                                ) : (
                                    <div className="mt-4 space-y-2">
                                        {openItems.map(item => {
                                            const obligationId = item.obligation_id || item.id
                                            const itemBalance = Math.max(0, Math.round((Number(item.balance) || 0) * 100) / 100)
                                            const badge = openItemTypeMeta(item)
                                            const display = formatOpenItemDisplay(item)
                                            const currentAllocation = Number(allocationAmounts[obligationId] || 0)
                                            return (
                                                <div key={obligationId} className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2.5 text-sm dark:bg-slate-950">
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <Badge className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.badgeClass}`}>
                                                                {badge.label}
                                                            </Badge>
                                                            <p className="truncate font-semibold text-slate-800 dark:text-slate-200">{display.title}</p>
                                                        </div>
                                                        <p className="mt-0.5 truncate text-xs text-slate-500">{display.subtitle}</p>
                                                    </div>
                                                    <div className="flex shrink-0 items-center gap-1.5">
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="xs"
                                                            onClick={() => applyRowBalance(obligationId, itemBalance)}
                                                            className={currentAllocation > 0 ? "text-slate-500 hover:text-slate-800" : "text-blue-600 hover:bg-blue-50 hover:text-blue-700 dark:text-blue-400"}
                                                        >
                                                            {currentAllocation > 0 ? "Clear" : "Fill"}
                                                        </Button>
                                                        <Input
                                                            aria-label={`Amount for ${display.title}`}
                                                            className="h-9 w-24 shrink-0 text-right sm:w-28"
                                                            inputMode="decimal"
                                                            type="number"
                                                            min="0"
                                                            max={itemBalance}
                                                            step="0.01"
                                                            value={allocationAmounts[obligationId] || ""}
                                                            onChange={event => updateAllocationAmount(obligationId, event.target.value, itemBalance)}
                                                            placeholder="0.00"
                                                        />
                                                    </div>
                                                </div>
                                            )
                                        })}

                                        <div className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold ${overAllocated
                                            ? "bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
                                            : validWithAdvance
                                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"
                                                : "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                                            }`}>
                                            <span className="flex items-center gap-2">
                                                {validWithAdvance && <CheckCircle2 className="h-4 w-4" />}
                                                {overAllocated ? "Exceeds amount received" : "Allocated"}
                                            </span>
                                            <span>{money(allocatedAmount)} of {money(paymentAmount)}</span>
                                        </div>

                                        {paymentAmount > 0 && unappliedDelta > 0.005 && (
                                            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                                                <input type="checkbox" checked={allowUnapplied} onChange={e => setAllowUnapplied(e.target.checked)} className="mt-0.5" />
                                                <span>
                                                    <strong className="text-slate-900 dark:text-white">Keep {money(unappliedDelta)} remaining as Advance Credit</strong>
                                                    <span className="block text-slate-500">Checked = extra cash stays as refundable advance credit instead of requiring 100% allocation.</span>
                                                </span>
                                            </label>
                                        )}
                                    </div>
                                )}
                            </section>
                        </div>
                        <SheetFooter className="border-t border-slate-200 p-4 dark:border-slate-800">
                            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                            <Button type="submit" disabled={saving || accountLoading || !studentId || !validWithAdvance || !tenderValid} className="gap-2 bg-emerald-600 text-white hover:bg-emerald-700">
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ReceiptText className="h-4 w-4" />}
                                {saving ? "Recording…" : "Record payment"}
                            </Button>
                        </SheetFooter>
                    </form>
                )}
            </SheetContent>
        </Sheet>
    )
}
