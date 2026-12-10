"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
    Archive,
    Banknote,
    Calendar,
    CalendarCheck2,
    CheckCircle2,
    ClipboardList,
    IndianRupee,
    Loader2,
    Plus,
    Search,
    ShieldCheck,
    Tag,
    Upload,
    UserRoundCog,
    X,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
    createIdempotencyKey,
    decimalMoney,
    financeApi,
    financeErrorMessage,
    studentFinanceId,
    type FeeSchedule,
    type FinancePermission,
    type FinanceSetup,
    type FinanceStudentBalance,
    type OpeningBalanceInput,
    type StudentFeeAgreement,
    type StudentFeeAgreementInput,
} from "@/lib/finance-api"
import { currentMonthValue, money, monthLabel, nextMonthValue, shortDate, todayValue } from "./finance-utils"
import { SearchableSelect } from "./searchable-select"

type SetupSection = "billing" | "rules" | "access" | "opening"

function billingDueDate(month: string) {
    return `${month}-10`
}

function monthEndDate(month: string) {
    if (!/^\d{4}-\d{2}$/.test(month)) return ""
    const [y, m] = month.split("-").map(Number)
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return `${month}-${String(lastDay).padStart(2, "0")}`
}

export function FinanceSetupPanel({
    month,
    setup,
    students,
    onRefresh,
}: {
    month: string
    setup: FinanceSetup
    students: FinanceStudentBalance[]
    onRefresh: () => Promise<void> | void
}) {
    const [section, setSection] = useState<SetupSection>("billing")

    return (
        <div className="space-y-5">
            <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-950">
                {([
                    ["billing", "Monthly billing", CalendarCheck2],
                    ["rules", "Fee rules", IndianRupee],
                    ["access", "Categories & access", ShieldCheck],
                    ["opening", "Opening balances", ClipboardList],
                ] as const).map(([value, label, Icon]) => (
                    <button
                        type="button"
                        key={value}
                        onClick={() => setSection(value)}
                        className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-bold transition ${section === value
                            ? "bg-slate-950 text-white shadow-sm dark:bg-white dark:text-slate-950"
                            : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-900"
                            }`}
                    >
                        <Icon className="h-4 w-4" /> {label}
                    </button>
                ))}
            </div>

            {section === "billing" && <MonthlyBillingSection month={month} onRefresh={onRefresh} />}
            {section === "rules" && <FeeRulesSection setup={setup} students={students} onRefresh={onRefresh} />}
            {section === "access" && <AccessSection setup={setup} onRefresh={onRefresh} />}
            {section === "opening" && <OpeningBalanceSection students={students} categories={setup.categories || []} onRefresh={onRefresh} />}
        </div>
    )
}

function MonthlyBillingSection({ month, onRefresh }: { month: string; onRefresh: () => Promise<void> | void }) {
    const [billingMonth, setBillingMonth] = useState(month)
    const [previewing, setPreviewing] = useState(false)
    const [publishing, setPublishing] = useState(false)
    const [preview, setPreview] = useState<Record<string, unknown> | null>(null)
    const [confirmingPublish, setConfirmingPublish] = useState(false)
    const [dueDate, setDueDate] = useState(billingDueDate(month))
    const publishKey = useRef("")

    useEffect(() => {
        setBillingMonth(month)
    }, [month])

    useEffect(() => {
        setPreview(null)
        setConfirmingPublish(false)
        setDueDate(billingDueDate(billingMonth))
        publishKey.current = ""
    }, [billingMonth])

    async function loadPreview() {
        setPreviewing(true)
        try {
            const result = await financeApi.previewMonthlyFees(billingMonth)
            if (!result.success) throw new Error(result.error || "Could not preview monthly fees")
            const raw = result.preview ?? result.data ?? result
            setPreview(typeof raw === "object" && raw ? raw as Record<string, unknown> : {})
            setConfirmingPublish(false)
            publishKey.current = createIdempotencyKey(`monthly-fees:${billingMonth}`)
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not preview monthly fees"))
        } finally {
            setPreviewing(false)
        }
    }

    async function publish() {
        if (!preview) return
        setPublishing(true)
        try {
            const key = publishKey.current || createIdempotencyKey(`monthly-fees:${billingMonth}`)
            publishKey.current = key
            const result = await financeApi.publishMonthlyFees(billingMonth, dueDate, key)
            if (!result.success) throw new Error(result.error || "Could not publish monthly fees")
            toast.success(result.message || "Monthly fees published")
            setPreview(null)
            publishKey.current = ""
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not publish monthly fees"))
        } finally {
            setPublishing(false)
        }
    }

    const previewStudents = Number(preview?.student_count ?? preview?.students ?? preview?.to_create ?? 0)
    const previewTotal = Number(preview?.total_amount ?? preview?.total ?? 0)
    const previewExisting = Number(preview?.existing_count ?? preview?.existing ?? preview?.skipped ?? 0)
    const previewAdjusted = Number(preview?.exception_count ?? preview?.adjusted ?? 0)
    const previewUnconfigured = Number(preview?.unconfigured_count ?? preview?.unconfigured ?? 0)
    const eligibleCount = Number(preview?.eligible_count ?? previewStudents + previewExisting)
    const monthlyFeeTotal = Number(preview?.monthly_fee_total ?? previewTotal)
    const excludedStudents = Array.isArray(preview?.excluded_students)
        ? preview.excluded_students as Array<{ student_id: string; student_name: string; reason: string }>
        : []

    return (
        <SetupCard icon={CalendarCheck2} title="Preview and publish monthly fees" description="Publishing is idempotent. Existing published, partial, and paid dues remain unchanged.">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Billing month</p>
                    <p className="mt-1 text-xl font-black text-slate-950 dark:text-white">{monthLabel(billingMonth)}</p>
                    <p className="mt-1 text-sm text-slate-500">Fee schedules and individual agreements active for this month (including earlier unbilled months) will be snapshotted.</p>
                    <div className="mt-3 grid max-w-md gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <label htmlFor="monthly-billing-month" className="text-sm font-medium leading-none">Billing month</label>
                            <Input id="monthly-billing-month" type="month" required value={billingMonth} onChange={event => { if (event.target.value) setBillingMonth(event.target.value) }} />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="monthly-fee-due-date" className="text-sm font-medium leading-none">Payment due date</label>
                            <Input
                                id="monthly-fee-due-date"
                                type="date"
                                required
                                min={`${billingMonth}-01`}
                                max={monthEndDate(billingMonth) || undefined}
                                value={dueDate}
                                onChange={event => setDueDate(event.target.value)}
                            />
                        </div>
                    </div>
                </div>
                <Button variant="outline" onClick={loadPreview} disabled={previewing} className="gap-2">
                    {previewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardList className="h-4 w-4" />}
                    Preview
                </Button>
            </div>
            {preview && (
                <div className="mt-5 rounded-2xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                        <PreviewMetric label="New dues" value={previewStudents} />
                        <PreviewMetric label="Total" value={money(previewTotal)} />
                        <PreviewMetric label="Individual rules" value={previewAdjusted} />
                        <PreviewMetric label="Already exists" value={previewExisting} />
                        <PreviewMetric label="No fee rule" value={previewUnconfigured} />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-blue-900 dark:text-blue-100">
                        {eligibleCount} eligible students · Monthly fee total {money(monthlyFeeTotal)}
                        {previewExisting > 0 ? ` (${previewExisting} already billed)` : ""}
                    </p>
                    {!!excludedStudents.length && (
                        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
                            <p className="font-bold">{excludedStudents.length} active student{excludedStudents.length === 1 ? " is" : "s are"} outside this billing month:</p>
                            <ul className="mt-1 list-disc pl-5">
                                {excludedStudents.map(student => <li key={student.student_id}>{student.student_name} ({student.student_id}) — {student.reason}</li>)}
                            </ul>
                        </div>
                    )}
                    {previewUnconfigured > 0 && (
                        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                            Publishing is blocked: {previewUnconfigured} student{previewUnconfigured === 1 ? "" : "s"} have no active fee rule for this month.
                        </div>
                    )}
                    {previewUnconfigured === 0 && previewStudents === 0 && (
                        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                            All eligible students already have a monthly due for this month. Nothing new needs to be published.
                        </div>
                    )}
                    <div className="mt-4 border-t border-blue-200 pt-4 dark:border-blue-900/60">
                        {!confirmingPublish ? (
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <p className="text-xs text-blue-800 dark:text-blue-200">{previewUnconfigured > 0 ? "Add the missing fee rules, then preview again." : previewStudents === 0 ? "No missing monthly dues were found." : "Individual agreements are already included. Publishing will create only the missing dues and leave existing dues unchanged."}</p>
                                <Button onClick={() => setConfirmingPublish(true)} disabled={previewUnconfigured > 0 || previewStudents === 0} className="gap-2 bg-blue-600 text-white hover:bg-blue-700">
                                    <CheckCircle2 className="h-4 w-4" /> Review publish
                                </Button>
                            </div>
                        ) : (
                            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
                                <p className="font-bold text-amber-950 dark:text-amber-100">Publish monthly fees for this month?</p>
                                <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">This posts immutable student dues. Future fee revisions will not change these published amounts.</p>
                                <div className="mt-3 flex justify-end gap-2">
                                    <Button variant="outline" onClick={() => setConfirmingPublish(false)} disabled={publishing}>Go back</Button>
                                    <Button onClick={publish} disabled={publishing} className="gap-2 bg-amber-700 text-white hover:bg-amber-800">
                                        {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                                        {publishing ? "Publishing…" : "Confirm publish"}
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </SetupCard>
    )
}

function FeeRulesSection({ setup, students, onRefresh }: { setup: FinanceSetup; students: FinanceStudentBalance[]; onRefresh: () => Promise<void> | void }) {
    const [schedule, setSchedule] = useState({
        name: "",
        scope_type: "institution" as "institution" | "standard" | "division",
        standard: "",
        division: "",
        amount: "",
        effective_from: nextMonthValue(),
        effective_until: "",
    })
    const [agreement, setAgreement] = useState({ student_id: "", adjustment_type: "fixed" as StudentFeeAgreementInput["adjustment_type"], amount: "", effective_from: currentMonthValue(), effective_until: "", reason: "" })
    const [saving, setSaving] = useState<"schedule" | "agreement" | null>(null)
    const [onlySelectedMonth, setOnlySelectedMonth] = useState(false)
    const [agreementSearch, setAgreementSearch] = useState("")
    const [scheduleActionId, setScheduleActionId] = useState<string | null>(null)

    const [endDateModal, setEndDateModal] = useState<
        | { kind: "schedule"; item: FeeSchedule }
        | { kind: "agreement"; item: StudentFeeAgreement }
        | null
    >(null)
    const [endMonthValue, setEndMonthValue] = useState("")
    const [endDateSaving, setEndDateSaving] = useState(false)

    const standards = useMemo(
        () => Array.from(new Set(students.map(s => s.standard).filter((v): v is string => Boolean(v)))).sort(),
        [students],
    )
    const divisions = useMemo(
        () => Array.from(new Set(
            students
                .filter(s => !schedule.standard || s.standard === schedule.standard)
                .map(s => s.division)
                .filter((v): v is string => Boolean(v)),
        )).sort(),
        [students, schedule.standard],
    )

    const visibleAgreements = useMemo(() => {
        const needle = agreementSearch.trim().toLowerCase()
        return (setup.agreements || []).filter(item => !needle || [
            item.student_name,
            item.student_id,
            item.standard,
            item.division,
            item.reason,
            item.adjustment_type,
        ].some(value => String(value || "").toLowerCase().includes(needle)))
    }, [agreementSearch, setup.agreements])

    async function addSchedule(event: React.FormEvent) {
        event.preventDefault()
        setSaving("schedule")
        try {
            const result = await financeApi.addFeeSchedule({
                name: schedule.name.trim(),
                scope_type: schedule.scope_type,
                standard: schedule.scope_type === "standard" || schedule.scope_type === "division" ? schedule.standard : undefined,
                division: schedule.scope_type === "division" ? schedule.division : undefined,
                effective_from: `${schedule.effective_from}-01`,
                effective_until: schedule.effective_until ? `${schedule.effective_until}-01` : undefined,
                amount: decimalMoney(schedule.amount),
            })
            if (!result.success) throw new Error(result.error || "Could not add fee schedule")
            toast.success(result.message || "Fee schedule added")
            setSchedule(current => ({ ...current, name: "", amount: "", effective_until: "" }))
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not add fee schedule"))
        } finally {
            setSaving(null)
        }
    }

    async function handleArchiveSchedule(item: FeeSchedule) {
        if (!window.confirm(`Archive "${item.name || item.label || "this fee schedule"}"? Published historical months remain untouched.`)) return
        setScheduleActionId(item.id)
        try {
            const res = await financeApi.archiveFeeSchedule(item.id)
            if (!res.success) throw new Error(res.error || "Could not archive schedule")
            toast.success(res.message || "Fee schedule archived")
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not archive fee schedule"))
        } finally {
            setScheduleActionId(null)
        }
    }

    async function handleArchiveAgreement(item: StudentFeeAgreement) {
        if (!window.confirm(`Archive agreement for ${item.student_name}? Published historical months remain untouched.`)) return
        setScheduleActionId(item.id)
        try {
            const res = await financeApi.archiveStudentFeeAgreement(item.id)
            if (!res.success) throw new Error(res.error || "Could not archive agreement")
            toast.success(res.message || "Agreement archived")
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not archive agreement"))
        } finally {
            setScheduleActionId(null)
        }
    }

    function openEndDateDialog(target: { kind: "schedule"; item: FeeSchedule } | { kind: "agreement"; item: StudentFeeAgreement }) {
        setEndDateModal(target)
        setEndMonthValue(target.item.effective_until ? String(target.item.effective_until).slice(0, 7) : "")
    }

    async function saveEndMonth(event: React.FormEvent) {
        event.preventDefault()
        if (!endDateModal) return
        setEndDateSaving(true)
        try {
            const payload = endMonthValue ? `${endMonthValue}-01` : null
            const res = endDateModal.kind === "schedule"
                ? await financeApi.updateFeeScheduleEndDate(endDateModal.item.id, payload)
                : await financeApi.updateStudentFeeAgreementEndDate(endDateModal.item.id, payload)
            if (!res.success) throw new Error(res.error || "Could not update end month")
            toast.success(res.message || "End month updated")
            setEndDateModal(null)
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not update end month"))
        } finally {
            setEndDateSaving(false)
        }
    }

    async function addAgreement(event: React.FormEvent) {
        event.preventDefault()
        setSaving("agreement")
        try {
            const result = await financeApi.addStudentFeeAgreement({
                ...agreement,
                effective_from: `${agreement.effective_from}-01`,
                effective_until: onlySelectedMonth ? `${agreement.effective_from}-01` : agreement.effective_until ? `${agreement.effective_until}-01` : undefined,
                amount: agreement.adjustment_type === "waiver" ? "0.00" : decimalMoney(agreement.amount),
            })
            if (!result.success) throw new Error(result.error || "Could not add agreement")
            toast.success(result.message || "Individual fee agreement added")
            setAgreement(current => ({ ...current, student_id: "", amount: "", effective_until: "", reason: "" }))
            setOnlySelectedMonth(false)
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not add agreement"))
        } finally {
            setSaving(null)
        }
    }

    return (
        <>
        <div className="grid gap-5 xl:grid-cols-2">
            <SetupCard icon={IndianRupee} title="Base & class fee schedules" description="Configure institution, class/standard, or division fee schedules. Historical published months are never altered.">
                <div className="mb-5 max-h-[380px] space-y-2 overflow-y-auto pr-1">
                    {(setup.schedules || []).map(item => {
                        const starts = String(item.effective_from || "").slice(0, 10)
                        const ends = item.effective_until ? String(item.effective_until).slice(0, 10) : ""
                        const currentMonthStart = `${currentMonthValue()}-01`
                        const isArchived = item.status === "archived" || item.is_active === false
                        const isCurrent = !isArchived && starts <= currentMonthStart && (!ends || ends >= currentMonthStart)
                        const isScheduled = !isArchived && starts > currentMonthStart
                        const isEnded = !isArchived && Boolean(ends) && ends < currentMonthStart
                        const scopeBadge = item.scope_type === "division"
                            ? `${item.standard || ""} ${item.division || ""}`.trim()
                            : item.scope_type === "standard"
                                ? `${item.standard || "Standard"}`
                                : "Institution"
                        return (
                            <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-3 dark:border-slate-800">
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{item.name || item.label || "Base monthly fee"}</p>
                                        <Badge variant="outline" className="text-[10px]">{scopeBadge}</Badge>
                                    </div>
                                    <p className="mt-0.5 text-xs text-slate-500">
                                        From {shortDate(item.effective_from)}
                                        {item.effective_until ? ` · Until ${shortDate(item.effective_until)}` : ""}
                                    </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                    <div className="text-right">
                                        <p className="font-black text-slate-950 dark:text-white">{money(item.amount)}</p>
                                        {isCurrent && <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">Current</Badge>}
                                        {isScheduled && <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100">Scheduled</Badge>}
                                        {isEnded && <Badge variant="outline" className="text-slate-500">Ended</Badge>}
                                        {isArchived && <Badge variant="outline" className="border-rose-200 text-rose-600">Archived</Badge>}
                                    </div>
                                    {!isArchived && (
                                        <div className="flex flex-col gap-1">
                                            <Button type="button" size="xs" variant="ghost" title="Set end month" onClick={() => openEndDateDialog({ kind: "schedule", item })} className="h-6 px-2 text-[11px]">
                                                <Calendar className="h-3 w-3" /> End
                                            </Button>
                                            <Button type="button" size="xs" variant="ghost" disabled={scheduleActionId === item.id} onClick={() => handleArchiveSchedule(item)} className="h-6 px-2 text-[11px] text-rose-600 hover:text-rose-700">
                                                <Archive className="h-3 w-3" /> Archive
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )
                    })}
                    {!setup.schedules?.length && <p className="rounded-xl border border-dashed p-4 text-sm text-slate-500">No fee schedule is configured.</p>}
                </div>

                <form onSubmit={addSchedule} className="grid gap-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-900">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">Add fee schedule</p>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Scope">
                            <select
                                value={schedule.scope_type}
                                onChange={e => setSchedule({ ...schedule, scope_type: e.target.value as "institution" | "standard" | "division", division: "" })}
                                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                            >
                                <option value="institution">Institution</option>
                                <option value="standard">By standard</option>
                                <option value="division">By division</option>
                            </select>
                        </Field>
                        {(schedule.scope_type === "standard" || schedule.scope_type === "division") && (
                            <Field label="Standard">
                                <select
                                    required
                                    value={schedule.standard}
                                    onChange={e => setSchedule({ ...schedule, standard: e.target.value, division: "" })}
                                    className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                                >
                                    <option value="">Choose class</option>
                                    {standards.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </Field>
                        )}
                        {schedule.scope_type === "division" && (
                            <Field label="Division">
                                <select
                                    required
                                    value={schedule.division}
                                    onChange={e => setSchedule({ ...schedule, division: e.target.value })}
                                    className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                                >
                                    <option value="">Choose division</option>
                                    {divisions.map(d => <option key={d} value={d}>{d}</option>)}
                                </select>
                            </Field>
                        )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Monthly amount"><Input type="number" min="0.01" step="0.01" required value={schedule.amount} onChange={event => setSchedule({ ...schedule, amount: event.target.value })} /></Field>
                        <Field label="Effective from"><Input type="month" required value={schedule.effective_from} onChange={event => setSchedule({ ...schedule, effective_from: event.target.value })} /></Field>
                        <Field label="Ends (optional)"><Input type="month" value={schedule.effective_until} onChange={event => setSchedule({ ...schedule, effective_until: event.target.value })} /></Field>
                    </div>
                    <Field label="Label"><Input required value={schedule.name} onChange={event => setSchedule({ ...schedule, name: event.target.value })} placeholder="Example: 2027 base fee or 10th Std fee" /></Field>
                    <Button
                        type="submit"
                        disabled={saving === "schedule" || Number(schedule.amount) <= 0 || (schedule.scope_type !== "institution" && !schedule.standard) || (schedule.scope_type === "division" && !schedule.division)}
                        className="justify-self-end gap-2"
                    >
                        {saving === "schedule" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add schedule
                    </Button>
                </form>
            </SetupCard>

            <SetupCard icon={UserRoundCog} title="Individual fee agreement" description="Use a dated agreement when a student pays more or less than the base schedule.">
                <form onSubmit={addAgreement} className="grid gap-4">
                    <SearchableSelect
                        label="Student"
                        placeholder="Choose student"
                        searchPlaceholder="Search by name or ID..."
                        items={students.map(student => { const id = studentFinanceId(student); return { id, label: `${student.name} (${id})` } })}
                        value={agreement.student_id}
                        onChange={v => setAgreement({ ...agreement, student_id: v })}
                        required
                        inputClassName="flex h-10 w-full items-center justify-between rounded-md border border-slate-200 bg-white px-3 text-left text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Agreement type">
                            <select
                                value={agreement.adjustment_type}
                                onChange={event => {
                                    const adjustmentType = event.target.value as StudentFeeAgreementInput["adjustment_type"]
                                    setAgreement({ ...agreement, adjustment_type: adjustmentType, amount: adjustmentType === "waiver" ? "0" : agreement.amount })
                                }}
                                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                            >
                                <option value="fixed">Fixed monthly fee</option>
                                <option value="discount_amount">₹ discount</option>
                                <option value="discount_percent">% discount</option>
                                <option value="surcharge">₹ surcharge</option>
                                <option value="waiver">Full waiver</option>
                            </select>
                        </Field>
                        <Field label={agreement.adjustment_type === "discount_percent" ? "Percentage" : "Amount"}>
                            <Input
                                type="number"
                                min={agreement.adjustment_type === "waiver" ? "0" : "0.01"}
                                max={agreement.adjustment_type === "discount_percent" ? "100" : undefined}
                                step="0.01"
                                required={agreement.adjustment_type !== "waiver"}
                                disabled={agreement.adjustment_type === "waiver"}
                                value={agreement.amount}
                                onChange={event => setAgreement({ ...agreement, amount: event.target.value })}
                            />
                        </Field>
                        <Field label="Starts"><Input type="month" required value={agreement.effective_from} onChange={event => setAgreement({ ...agreement, effective_from: event.target.value })} /></Field>
                        <Field label="Ends (optional)"><Input type="month" disabled={onlySelectedMonth} value={onlySelectedMonth ? agreement.effective_from : agreement.effective_until} onChange={event => setAgreement({ ...agreement, effective_until: event.target.value })} /></Field>
                    </div>
                    <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
                        <input type="checkbox" checked={onlySelectedMonth} onChange={event => setOnlySelectedMonth(event.target.checked)} className="mt-1" />
                        <span>Apply only for the selected month (for vacation, illness, or temporary concession). Previous rule resumes afterward.</span>
                    </label>
                    <p className="text-xs text-amber-700 dark:text-amber-300">Set a concession before publishing that month. Already published fee amounts stay unchanged.</p>
                    <Field label="Reason"><Textarea rows={3} required value={agreement.reason} onChange={event => setAgreement({ ...agreement, reason: event.target.value })} placeholder="Approved reason for this fee" /></Field>
                    <Button type="submit" disabled={saving === "agreement" || !agreement.student_id || (agreement.adjustment_type !== "waiver" && Number(agreement.amount) <= 0)} className="justify-self-end gap-2">
                        {saving === "agreement" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add agreement
                    </Button>
                </form>
            </SetupCard>

            <SetupCard className="xl:col-span-2" icon={UserRoundCog} title={`Student-specific fee rules (${setup.agreements?.length || 0})`} description="Search, set end months, or archive student fee agreements.">
                <div className="relative mb-4">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input value={agreementSearch} onChange={event => setAgreementSearch(event.target.value)} placeholder="Search student, admission number, class, or reason..." className="pl-9" />
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                    <div className="hidden grid-cols-[minmax(200px,1.4fr)_minmax(140px,1fr)_100px_160px_minmax(160px,1fr)_120px] gap-3 bg-slate-50 px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-500 md:grid dark:bg-slate-900">
                        <span>Student</span><span>Rule</span><span>Amount</span><span>Period</span><span>Reason</span><span className="text-right">Actions</span>
                    </div>
                    <div className="max-h-[420px] divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
                        {visibleAgreements.map(item => {
                            const start = String(item.effective_from).slice(0, 10)
                            const end = item.effective_until ? String(item.effective_until).slice(0, 10) : ""
                            const current = `${currentMonthValue()}-01`
                            const state = item.status !== "active" ? "Archived" : start > current ? "Scheduled" : end && end < current ? "Ended" : "Active"
                            const ruleLabel = ({ fixed: "Fixed monthly fee", discount_amount: "Amount discount", discount_percent: "Percentage discount", surcharge: "Surcharge", waiver: "Full waiver" } as const)[item.adjustment_type]
                            const amountLabel = item.adjustment_type === "waiver" ? "₹0" : item.adjustment_type === "discount_percent" ? `${Number(item.amount)}%` : money(item.amount)
                            return (
                                <div key={item.id} className="grid gap-2 px-4 py-3 text-sm md:grid-cols-[minmax(200px,1.4fr)_minmax(140px,1fr)_100px_160px_minmax(160px,1fr)_120px] md:items-center md:gap-3">
                                    <div className="min-w-0"><p className="truncate font-bold text-slate-950 dark:text-white">{item.student_name}</p><p className="text-xs text-slate-500">{item.student_id}{item.standard ? ` · ${item.standard}` : ""}{item.division ? ` / ${item.division}` : ""}</p></div>
                                    <div><p className="font-semibold text-slate-800 dark:text-slate-200">{ruleLabel}</p><Badge variant="outline" className="mt-1 text-[10px]">{state}</Badge></div>
                                    <p className="font-black text-slate-950 dark:text-white">{amountLabel}</p>
                                    <p className="text-xs text-slate-600 dark:text-slate-300">{shortDate(item.effective_from)} — {item.effective_until ? shortDate(item.effective_until) : "Ongoing"}</p>
                                    <p className="line-clamp-2 text-xs text-slate-600 dark:text-slate-300">{item.reason}</p>
                                    <div className="flex justify-end gap-1">
                                        {item.status === "active" && (
                                            <>
                                                <Button type="button" size="xs" variant="ghost" onClick={() => openEndDateDialog({ kind: "agreement", item })} title="Set end month">End</Button>
                                                <Button type="button" size="xs" variant="ghost" disabled={scheduleActionId === item.id} onClick={() => handleArchiveAgreement(item)} className="text-rose-600 hover:text-rose-700" title="Archive">Archive</Button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                        {!visibleAgreements.length && <p className="p-6 text-center text-sm text-slate-500">{setup.agreements?.length ? "No agreements match this search." : "No student-specific fee agreements have been added."}</p>}
                    </div>
                </div>
            </SetupCard>
        </div>

        <Dialog open={Boolean(endDateModal)} onOpenChange={open => { if (!open && !endDateSaving) setEndDateModal(null) }}>
            <DialogContent className="sm:max-w-sm">
                <form onSubmit={saveEndMonth} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Update effective end month</DialogTitle>
                        <DialogDescription>Leave blank to make this rule ongoing until archived or superseded.</DialogDescription>
                    </DialogHeader>
                    <label className="block space-y-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                        End month (inclusive)
                        <Input type="month" value={endMonthValue} onChange={e => setEndMonthValue(e.target.value)} />
                    </label>
                    <DialogFooter>
                        <Button type="button" variant="outline" disabled={endDateSaving} onClick={() => setEndDateModal(null)}>Cancel</Button>
                        <Button type="submit" disabled={endDateSaving}>
                            {endDateSaving && <Loader2 className="h-4 w-4 animate-spin" />} Save end month
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
        </>
    )
}

function AccessSection({ setup, onRefresh }: { setup: FinanceSetup; onRefresh: () => Promise<void> | void }) {
    const categories = setup.categories || []
    const [form, setForm] = useState({ staff_id: "", capability: "charge:create", category_id: "", student_scope: "assigned", max_amount: "" })
    const [saving, setSaving] = useState(false)
    const [revoking, setRevoking] = useState<string | null>(null)
    const [categoryForm, setCategoryForm] = useState({ name: "", description: "" })
    const [accountForm, setAccountForm] = useState({ account_holder: "", account_type: "upi" as "upi" | "bank", details: "" })
    const [configSaving, setConfigSaving] = useState<string | null>(null)

    const permissionRows = useMemo(
        () => (setup.permissions || []).filter(permission => permission.is_active !== false),
        [setup.permissions],
    )

    async function grant(event: React.FormEvent) {
        event.preventDefault()
        setSaving(true)
        try {
            const result = await financeApi.grantPermission({
                staff_id: form.staff_id,
                capability: form.capability,
                category_id: form.capability === "charge:create" ? (form.category_id || null) : null,
                student_scope: form.student_scope,
                amount_limit: form.max_amount ? decimalMoney(form.max_amount) : undefined,
            })
            if (!result.success) throw new Error(result.error || "Could not grant access")
            toast.success(result.message || "Finance access granted")
            setForm(current => ({ ...current, staff_id: "", category_id: "", max_amount: "" }))
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not grant access"))
        } finally {
            setSaving(false)
        }
    }

    async function addCategory(event: React.FormEvent) {
        event.preventDefault()
        if (!categoryForm.name.trim()) return
        setConfigSaving("category:new")
        try {
            const result = await financeApi.addCategory({
                name: categoryForm.name.trim(),
                description: categoryForm.description.trim() || undefined,
            })
            if (!result.success) throw new Error(result.error || "Could not add category")
            toast.success(result.message || "Charge category added")
            setCategoryForm({ name: "", description: "" })
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not add category"))
        } finally {
            setConfigSaving(null)
        }
    }

    async function toggleCategory(categoryId: string, isActive: boolean) {
        if (!isActive && !window.confirm("Disable this charge category? Existing ledger items will remain unchanged.")) return
        setConfigSaving("category:" + categoryId)
        try {
            const result = await financeApi.toggleCategory(categoryId, isActive)
            if (!result.success) throw new Error(result.error || "Could not update category")
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not update category"))
        } finally {
            setConfigSaving(null)
        }
    }

    async function addAccount(event: React.FormEvent) {
        event.preventDefault()
        if (!accountForm.account_holder.trim()) return
        setConfigSaving("account:new")
        try {
            const result = await financeApi.addPaymentAccount({
                account_holder: accountForm.account_holder.trim(),
                account_type: accountForm.account_type,
                details: accountForm.details.trim() || undefined,
            })
            if (!result.success) throw new Error(result.error || "Could not add receiving account")
            toast.success(result.message || "Receiving account added")
            setAccountForm({ account_holder: "", account_type: "upi", details: "" })
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not add receiving account"))
        } finally {
            setConfigSaving(null)
        }
    }

    async function toggleAccount(accountId: string, isActive: boolean) {
        if (!isActive && !window.confirm("Disable this receiving account? Existing payments will remain unchanged.")) return
        setConfigSaving("account:" + accountId)
        try {
            const result = await financeApi.togglePaymentAccount(accountId, isActive)
            if (!result.success) throw new Error(result.error || "Could not update receiving account")
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not update receiving account"))
        } finally {
            setConfigSaving(null)
        }
    }

    async function revoke(permission: FinancePermission) {
        setRevoking(permission.id)
        try {
            const result = await financeApi.revokePermission(permission.id)
            if (!result.success) throw new Error(result.error || "Could not revoke access")
            toast.success(result.message || "Access revoked")
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not revoke access"))
        } finally {
            setRevoking(null)
        }
    }

    return (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,.75fr)]">
            <SetupCard icon={ShieldCheck} title="Staff finance access" description="Grant charge, payment, or ledger visibility permissions. Charge grants can cover all categories or one specific category.">
                <form onSubmit={grant} className="grid gap-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-900 sm:grid-cols-2">
                    <SearchableSelect
                        label="Staff"
                        placeholder="Choose staff"
                        searchPlaceholder="Search by name or role..."
                        items={(setup.staff || []).map(staff => ({ id: staff.id, label: `${staff.name}${staff.role ? ` · ${staff.role}` : ""}` }))}
                        value={form.staff_id}
                        onChange={v => setForm({ ...form, staff_id: v })}
                        required
                        inputClassName="flex h-10 w-full items-center justify-between rounded-md border border-slate-200 bg-white px-3 text-left text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <Field label="Action">
                        <select value={form.capability} onChange={event => setForm({ ...form, capability: event.target.value, category_id: "" })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950">
                            <option value="charge:create">Add charge</option>
                            <option value="payment:collect">Collect payment</option>
                            <option value="ledger:view">View student ledger</option>
                        </select>
                    </Field>
                    {form.capability === "charge:create" && (
                        <Field label="Category scope">
                            <select value={form.category_id} onChange={event => setForm({ ...form, category_id: event.target.value })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950">
                                <option value="">All active categories</option>
                                {categories.filter(c => c.is_active !== false).map(c => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                        </Field>
                    )}
                    <Field label="Student scope">
                        <select value={form.student_scope} onChange={event => setForm({ ...form, student_scope: event.target.value })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950">
                            <option value="assigned">Assigned students only</option>
                            <option value="all">All students</option>
                        </select>
                    </Field>
                    <Field label="Maximum per entry (optional)"><Input type="number" min="0.01" step="0.01" value={form.max_amount} onChange={event => setForm({ ...form, max_amount: event.target.value })} /></Field>
                    <div className="flex items-end sm:col-span-2 sm:justify-end">
                        <Button type="submit" disabled={saving || !form.staff_id} className="w-full gap-2 sm:w-auto">
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Grant access
                        </Button>
                    </div>
                </form>

                <div className="mt-5 space-y-2">
                    {!permissionRows.length ? <p className="rounded-xl border border-dashed p-4 text-sm text-slate-500">No staff finance grants yet.</p> : permissionRows.map(permission => (
                        <div key={permission.id} className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-3 py-3 dark:border-slate-800">
                            <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{permission.staff_name || setup.staff?.find(staff => staff.id === permission.staff_id)?.name || "Staff"}</p>
                                <p className="mt-0.5 text-xs text-slate-500">
                                    {permission.capability || (permission.can_collect_payment ? "Collect payment" : "Add charge")}
                                    {permission.capability === "charge:create" ? ` · ${permission.category_name || "All categories"}` : ""}
                                    {` · ${permission.scope_type || permission.student_scope || "assigned"}`}
                                    {permission.amount_limit ? ` · max ${money(permission.amount_limit)}` : ""}
                                </p>
                            </div>
                            <Button size="icon" variant="ghost" aria-label="Revoke finance access" disabled={revoking === permission.id} onClick={() => revoke(permission)} className="shrink-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/30">
                                {revoking === permission.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                            </Button>
                        </div>
                    ))}
                </div>
            </SetupCard>

            <div className="space-y-5">
                <SetupCard icon={Tag} title="Charge categories" description="Define medical, laundry, store, programme, textbook, or any other ledger item.">
                    <details className="group mb-4 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
                        <summary className="cursor-pointer text-sm font-bold text-blue-700 dark:text-blue-300">Add charge category</summary>
                        <form onSubmit={addCategory} className="mt-3 grid gap-3">
                            <Input required value={categoryForm.name} onChange={event => setCategoryForm({ ...categoryForm, name: event.target.value })} placeholder="Category name" />
                            <Textarea rows={2} value={categoryForm.description} onChange={event => setCategoryForm({ ...categoryForm, description: event.target.value })} placeholder="Optional description" />
                            <Button type="submit" size="sm" disabled={configSaving === "category:new" || !categoryForm.name.trim()} className="justify-self-end gap-2">
                                {configSaving === "category:new" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add
                            </Button>
                        </form>
                    </details>
                    <div className="space-y-2">
                        {categories.map(category => (
                            <div key={category.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-800">
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{category.name}</p>
                                    <p className="text-xs text-slate-500">
                                        {category.is_active === false ? "Disabled — hidden from new charges" : "Active for authorized staff"}
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={configSaving === "category:" + category.id}
                                    onClick={() => toggleCategory(category.id, category.is_active === false)}
                                    className={category.is_active === false ? "text-slate-500" : "text-emerald-700 dark:text-emerald-400"}
                                >
                                    {configSaving === "category:" + category.id ? <Loader2 className="h-4 w-4 animate-spin" /> : category.is_active === false ? "Enable" : "Disable"}
                                </Button>
                            </div>
                        ))}
                        {!categories.length && <p className="text-sm text-slate-500">No categories configured.</p>}
                    </div>
                </SetupCard>

                <SetupCard icon={Banknote} title="Receiving accounts" description="Manage UPI and bank destinations available during collection and shown in parent notices.">
                    <details className="group mb-4 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
                        <summary className="cursor-pointer text-sm font-bold text-blue-700 dark:text-blue-300">Add receiving account</summary>
                        <form onSubmit={addAccount} className="mt-3 grid gap-3">
                            <Input required value={accountForm.account_holder} onChange={event => setAccountForm({ ...accountForm, account_holder: event.target.value })} placeholder="Account holder or label" />
                            <select value={accountForm.account_type} onChange={event => setAccountForm({ ...accountForm, account_type: event.target.value as "upi" | "bank" })} className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950">
                                <option value="upi">UPI</option>
                                <option value="bank">Bank</option>
                            </select>
                            <Textarea rows={2} value={accountForm.details} onChange={event => setAccountForm({ ...accountForm, details: event.target.value })} placeholder="UPI ID (e.g. school@upi) or A/c + IFSC" />
                            <Button type="submit" size="sm" disabled={configSaving === "account:new" || !accountForm.account_holder.trim()} className="justify-self-end gap-2">
                                {configSaving === "account:new" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add
                            </Button>
                        </form>
                    </details>
                    <div className="space-y-2">
                        {(setup.accounts || []).map(account => (
                            <div key={account.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm dark:border-slate-800">
                                <div className="min-w-0">
                                    <p className="truncate font-bold text-slate-900 dark:text-white">{account.account_name || account.account_holder || "Account"}</p>
                                    <p className="truncate text-xs text-slate-500">
                                        <span className="uppercase">{account.account_type}</span>
                                        {account.details ? ` · ${account.details}` : ""}
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={configSaving === "account:" + account.id}
                                    onClick={() => toggleAccount(account.id, account.is_active === false)}
                                    className={account.is_active === false ? "text-slate-500" : "text-emerald-700 dark:text-emerald-400"}
                                >
                                    {configSaving === "account:" + account.id ? <Loader2 className="h-4 w-4 animate-spin" /> : account.is_active === false ? "Enable" : "Disable"}
                                </Button>
                            </div>
                        ))}
                        {!setup.accounts?.length && <p className="text-sm text-slate-500">No receiving accounts configured.</p>}
                    </div>
                </SetupCard>
            </div>
        </div>
    )
}

function OpeningBalanceSection({ students, categories, onRefresh }: { students: FinanceStudentBalance[]; categories: FinanceSetup["categories"]; onRefresh: () => Promise<void> | void }) {
    const [tab, setTab] = useState<"manual" | "bulk">("manual")
    const [form, setForm] = useState({ student_id: "", amount: "", as_of_date: todayValue(), month: "", category_id: "", description: "Opening balance imported at finance launch" })
    const [staged, setStaged] = useState<OpeningBalanceInput["entries"]>([])
    const [saving, setSaving] = useState(false)
    const [bulkText, setBulkText] = useState("")
    const [bulkAsOfDate, setBulkAsOfDate] = useState(todayValue())
    const [bulkSaving, setBulkSaving] = useState(false)
    const operationKey = useRef("")

    const studentMap = useMemo(() => {
        const m = new Map<string, FinanceStudentBalance>()
        for (const s of students) {
            const id = studentFinanceId(s)
            if (id) m.set(id.toUpperCase(), s)
        }
        return m
    }, [students])

    const parsedBulkRows = useMemo(() => {
        const lines = bulkText.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
        return lines.map((line, idx) => {
            const cols = line.split(/[,\t|]+/).map(c => c.trim())
            const rawAdm = (cols[0] || "").toUpperCase()
            if (idx === 0 && /^(ADM|ADMISSION|STUDENT)/.test(rawAdm)) {
                return null // skip header row
            }
            const amount = Number(cols[1] || "")
            const month = cols[2] && /^\d{4}-\d{2}$/.test(cols[2]) ? cols[2] : undefined
            const description = cols[3] || undefined
            const student = studentMap.get(rawAdm)
            const valid = Boolean(student) && Number.isFinite(amount) && amount > 0
            return {
                lineNo: idx + 1,
                admNo: student ? studentFinanceId(student) : rawAdm,
                studentName: student?.name || "Unknown student",
                amount,
                month,
                description,
                valid,
                error: !student ? "Admission no not found" : (!Number.isFinite(amount) || amount <= 0) ? "Invalid amount" : "",
            }
        }).filter((row): row is NonNullable<typeof row> => Boolean(row))
    }, [bulkText, studentMap])

    const validBulkRows = parsedBulkRows.filter(r => r.valid)

    const draftValid = Boolean(form.student_id) && Number(form.amount) > 0
    const entryCount = staged.length + (draftValid ? 1 : 0)

    function updateForm(patch: Partial<typeof form>) {
        operationKey.current = ""
        setForm(current => ({ ...current, ...patch }))
    }

    function buildEntry(): OpeningBalanceInput["entries"][number] {
        return {
            student_id: form.student_id,
            amount: decimalMoney(form.amount),
            month: form.month || undefined,
            category_id: form.category_id || undefined,
            description: form.description.trim() || undefined,
        }
    }

    function stageDraft() {
        if (!draftValid) return
        setStaged(current => [...current, buildEntry()])
        operationKey.current = ""
        setForm(current => ({ ...current, student_id: "", amount: "", month: "", category_id: "" }))
    }

    function removeStaged(index: number) {
        setStaged(current => current.filter((_, itemIndex) => itemIndex !== index))
        operationKey.current = ""
    }

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        const entries = draftValid ? [...staged, buildEntry()] : staged
        if (!entries.length) return
        setSaving(true)
        try {
            const result = await financeApi.addOpeningBalances({
                as_of_date: form.as_of_date,
                idempotency_key: operationKey.current || (operationKey.current = createIdempotencyKey("opening-balance")),
                entries,
            })
            if (!result.success) throw new Error(result.error || "Could not add opening balances")
            toast.success(result.message || (entries.length === 1 ? "Opening balance added" : "Opening balances added"))
            operationKey.current = ""
            setStaged([])
            setForm(current => ({ ...current, student_id: "", amount: "", month: "", category_id: "" }))
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not add opening balances"))
        } finally {
            setSaving(false)
        }
    }

    async function handleBulkCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return
        try {
            const text = await file.text()
            setBulkText(text)
        } catch {
            toast.error("Could not read CSV file")
        }
        e.target.value = ""
    }

    async function submitBulkImport() {
        if (!validBulkRows.length || parsedBulkRows.some(r => !r.valid)) return
        setBulkSaving(true)
        try {
            const result = await financeApi.addOpeningBalances({
                as_of_date: bulkAsOfDate,
                idempotency_key: createIdempotencyKey("opening-balance-bulk"),
                entries: validBulkRows.map(r => ({
                    student_id: r.admNo,
                    amount: decimalMoney(r.amount),
                    month: r.month,
                    description: r.description || "Opening balance imported",
                })),
            })
            if (!result.success) throw new Error(result.error || "Could not import opening balances")
            toast.success(`Imported ${validBulkRows.length} opening balance(s)`)
            setBulkText("")
            await onRefresh()
        } catch (error) {
            toast.error(financeErrorMessage(error, "Could not import opening balances"))
        } finally {
            setBulkSaving(false)
        }
    }

    return (
        <SetupCard icon={ClipboardList} title="Opening balances" description="Bring earlier pending amounts into the new ledger without rewriting fake payment history.">
            <div className="mb-5 flex gap-1 rounded-xl bg-slate-100 p-1 sm:w-fit dark:bg-slate-900">
                <button type="button" onClick={() => setTab("manual")} className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${tab === "manual" ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white" : "text-slate-600 dark:text-slate-400"}`}>
                    Single / Staged Entry
                </button>
                <button type="button" onClick={() => setTab("bulk")} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${tab === "bulk" ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white" : "text-slate-600 dark:text-slate-400"}`}>
                    <Upload className="h-3.5 w-3.5" /> Bulk CSV / Paste Import
                </button>
            </div>

            {tab === "manual" ? (
                <>
                    <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                        Use a due month and category when known. You can stage several student balances and post them together. An unpaid opening balance is corrected with an audited void, not a payment reversal or deletion.
                    </div>
                    <form onSubmit={submit} className="grid gap-4 lg:grid-cols-2">
                        <Field label="Balance as of">
                            <Input type="date" required value={form.as_of_date} onChange={event => updateForm({ as_of_date: event.target.value })} />
                        </Field>
                        <div className="hidden lg:block" />
                        <SearchableSelect
                            label="Student"
                            placeholder="Choose student"
                            searchPlaceholder="Search by name or ID..."
                            items={students.map(student => {
                                const id = studentFinanceId(student)
                                const isAlumni = Boolean(student.enrollment_status && student.enrollment_status !== "active")
                                return {
                                    id,
                                    label: `${student.name} (${id}${isAlumni ? ` · Alumni · ${String(student.enrollment_status).replaceAll("_", " ")}` : student.standard ? ` · ${student.standard}` : ""})`,
                                }
                            })}
                            value={form.student_id}
                            onChange={v => updateForm({ student_id: v })}
                            inputClassName="flex h-10 w-full items-center justify-between rounded-md border border-slate-200 bg-white px-3 text-left text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <Field label="Pending amount"><Input type="number" min="0.01" step="0.01" required={staged.length === 0} value={form.amount} onChange={event => updateForm({ amount: event.target.value })} /></Field>
                        <Field label="Known due month (optional)"><Input type="month" value={form.month} onChange={event => updateForm({ month: event.target.value })} /></Field>
                        <Field label="Category (optional)">
                            <select value={form.category_id} onChange={event => updateForm({ category_id: event.target.value })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900">
                                <option value="">General opening balance</option>
                                {(categories || []).filter(category => category.is_active !== false).map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                            </select>
                        </Field>
                        <div className="lg:col-span-2"><Field label="Description"><Textarea rows={2} value={form.description} onChange={event => updateForm({ description: event.target.value })} /></Field></div>

                        {!!staged.length && (
                            <div className="space-y-2 rounded-2xl bg-slate-50 p-3 lg:col-span-2 dark:bg-slate-900">
                                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Ready to post · {staged.length}</p>
                                {staged.map((entry, index) => {
                                    const studentName = students.find(student => studentFinanceId(student) === entry.student_id)?.name || entry.student_id
                                    const categoryName = (categories || []).find(category => category.id === entry.category_id)?.name || "General"
                                    return (
                                        <div key={entry.student_id + ":" + index} className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2.5 text-sm dark:bg-slate-950">
                                            <div className="min-w-0"><p className="truncate font-bold text-slate-900 dark:text-white">{studentName}</p><p className="truncate text-xs text-slate-500">{categoryName}{entry.month ? " · " + entry.month : ""}</p></div>
                                            <div className="flex shrink-0 items-center gap-2"><span className="font-black">{money(entry.amount)}</span><Button type="button" size="icon" variant="ghost" aria-label="Remove staged balance" onClick={() => removeStaged(index)}><X className="h-4 w-4" /></Button></div>
                                        </div>
                                    )
                                })}
                            </div>
                        )}

                        <div className="flex flex-col gap-2 lg:col-span-2 sm:flex-row sm:justify-end">
                            <Button type="button" variant="outline" disabled={!draftValid || saving} onClick={stageDraft} className="gap-2"><Plus className="h-4 w-4" /> Add another</Button>
                            <Button type="submit" disabled={saving || entryCount === 0} className="gap-2">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Post {entryCount || ""} balance{entryCount === 1 ? "" : "s"}</Button>
                        </div>
                    </form>
                </>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                        <Field label="As-of / due date for imported entries">
                            <Input type="date" value={bulkAsOfDate} onChange={e => setBulkAsOfDate(e.target.value)} className="sm:w-48" />
                        </Field>
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900">
                            <Upload className="h-4 w-4" /> Load CSV File
                            <input type="file" accept=".csv,.txt" onChange={handleBulkCsvFile} className="hidden" />
                        </label>
                    </div>

                    <Field label="Paste CSV or Spreadsheet lines (ADM_NO, AMOUNT, OPTIONAL_YYYY-MM, OPTIONAL_DESCRIPTION)">
                        <Textarea
                            rows={6}
                            value={bulkText}
                            onChange={e => setBulkText(e.target.value)}
                            placeholder={`R399, 12000, 2026-10, Previous term carry forward\nR263, 8500`}
                            className="font-mono text-xs"
                        />
                    </Field>

                    {Boolean(parsedBulkRows.length) && (
                        <div className="max-h-60 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 text-left text-slate-500 dark:bg-slate-900">
                                    <tr>
                                        <th className="px-3 py-2">Adm No</th>
                                        <th className="px-3 py-2">Student</th>
                                        <th className="px-3 py-2 text-right">Amount</th>
                                        <th className="px-3 py-2">Month</th>
                                        <th className="px-3 py-2">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                    {parsedBulkRows.map(row => (
                                        <tr key={row.lineNo}>
                                            <td className="px-3 py-2 font-mono">{row.admNo}</td>
                                            <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">{row.studentName}</td>
                                            <td className="px-3 py-2 text-right font-bold">{Number.isFinite(row.amount) ? money(row.amount) : "—"}</td>
                                            <td className="px-3 py-2">{row.month || "—"}</td>
                                            <td className="px-3 py-2">
                                                {row.valid ? (
                                                    <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">Ready</Badge>
                                                ) : (
                                                    <Badge variant="destructive">{row.error}</Badge>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <div className="flex justify-end">
                        <Button
                            type="button"
                            disabled={bulkSaving || !validBulkRows.length || parsedBulkRows.some(r => !r.valid)}
                            onClick={submitBulkImport}
                            className="gap-2"
                        >
                            {bulkSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                            Import {validBulkRows.length} Valid Balance{validBulkRows.length === 1 ? "" : "s"}
                        </Button>
                    </div>
                </div>
            )}
        </SetupCard>
    )
}

function SetupCard({ icon: Icon, title, description, children, className = "" }: { icon: typeof IndianRupee; title: string; description: string; children: React.ReactNode; className?: string }) {
    return (
        <section className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950 sm:p-6 ${className}`}>
            <div className="mb-5 flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"><Icon className="h-5 w-5" /></span>
                <div><h3 className="font-black text-slate-950 dark:text-white">{title}</h3><p className="mt-1 text-sm leading-relaxed text-slate-500">{description}</p></div>
            </div>
            {children}
        </section>
    )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return <label className="block space-y-1.5"><span className="text-sm font-medium leading-none">{label}</span>{children}</label>
}

function PreviewMetric({ label, value }: { label: string; value: string | number }) {
    return <div><p className="text-xs font-bold uppercase tracking-wide text-blue-600/70 dark:text-blue-300/70">{label}</p><p className="mt-1 text-xl font-black text-blue-950 dark:text-blue-100">{value}</p></div>
}
