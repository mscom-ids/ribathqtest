"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { isAxiosError } from "axios"
import {
    AlertCircle,
    ArrowRight,
    BarChart3,
    CalendarClock,
    CalendarDays,
    CreditCard,
    Download,
    GraduationCap,
    Grid2X2,
    IndianRupee,
    Landmark,
    Plus,
    ReceiptText,
    RefreshCw,
    Search,
    Settings2,
    ShieldAlert,
    Tag,
    TrendingDown,
    Users,
    WalletCards,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import {
    allowedFinanceCategoryIds,
    financeApi,
    financeErrorMessage,
    hasFinanceCapability,
    studentFinanceId,
    type FinanceActivity,
    type FinanceMode,
    type FinanceStudentBalance,
    type FinanceView,
    type FinanceWorkspaceResponse,
    type StudentDirectoryEntry,
    type StudentFinanceAccount,
} from "@/lib/finance-api"
import { AddChargeSheet, CollectPaymentSheet, type ChargeSheetMode } from "./finance-action-sheets"
import { BillingGridPanel } from "./finance-billing-grid"
import { FinanceReportsPanel } from "./finance-reports"
import { FinanceSetupPanel } from "./finance-setup"
import { currentMonthValue, downloadFinanceCsv, money, shortDate, shortDateTime, summaryValue, todayValue } from "./finance-utils"
import { StudentAccountSheet } from "./student-account-sheet"

type WorkspaceAction = ChargeSheetMode | "payment" | null

const VIEW_META: Record<FinanceView, { label: string; icon: typeof Landmark }> = {
    overview: { label: "Overview", icon: Landmark },
    dues: { label: "Dues", icon: WalletCards },
    alumni: { label: "Alumni", icon: GraduationCap },
    billing: { label: "Billing matrix", icon: Grid2X2 },
    reports: { label: "Reports", icon: BarChart3 },
    transactions: { label: "Recent activity", icon: ReceiptText },
    setup: { label: "Setup", icon: Settings2 },
}

const VALID_VIEWS = new Set<FinanceView>(["overview", "dues", "alumni", "billing", "reports", "transactions", "setup"])

export function FinanceWorkspace({ mode, initialView = "overview" }: { mode: FinanceMode; initialView?: FinanceView }) {
    const [view, setView] = useState<FinanceView>(() => {
        if (typeof window !== "undefined") {
            const urlView = new URLSearchParams(window.location.search).get("view")
            if (urlView && VALID_VIEWS.has(urlView as FinanceView)) {
                if (mode === "staff" && (urlView === "setup" || urlView === "billing")) return "overview"
                if (mode === "leadership" && (urlView === "setup" || urlView === "billing")) return "overview"
                return urlView as FinanceView
            }
        }
        return mode !== "admin" && (initialView === "setup" || initialView === "billing") ? "overview" : initialView
    })
    const [month, setMonth] = useState(currentMonthValue())
    const [search, setSearch] = useState("")
    const [debouncedSearch, setDebouncedSearch] = useState("")
    const [status, setStatus] = useState("")
    const [alumniBalanceFilter, setAlumniBalanceFilter] = useState<"alumni" | "alumni_due" | "alumni_clear" | "alumni_credit">("alumni")
    const [alumniStatusFilter, setAlumniStatusFilter] = useState("")
    const [standardFilter, setStandardFilter] = useState("")
    const [workspace, setWorkspace] = useState<FinanceWorkspaceResponse | null>(null)
    const [directoryStudents, setDirectoryStudents] = useState<StudentDirectoryEntry[]>([])
    const [loading, setLoading] = useState(true)
    const [refreshing, setRefreshing] = useState(false)
    const [error, setError] = useState("")
    const [errorStatus, setErrorStatus] = useState<number | null>(null)
    const [isDelegatedStaff, setIsDelegatedStaff] = useState(false)
    const [accountOpen, setAccountOpen] = useState(false)
    const [accountLoading, setAccountLoading] = useState(false)
    const [account, setAccount] = useState<StudentFinanceAccount | null>(null)
    const [action, setAction] = useState<WorkspaceAction>(null)
    const [actionStudentId, setActionStudentId] = useState("")
    const [actionObligationId, setActionObligationId] = useState("")
    const [actionMonth, setActionMonth] = useState<string | undefined>(undefined)
    const [actionAudience, setActionAudience] = useState<"active" | "alumni" | undefined>(undefined)
    const workspaceRequest = useRef(0)
    const deepLinkedStudentHandled = useRef(false)

    useEffect(() => {
        if (typeof window !== "undefined") {
            setIsDelegatedStaff(Boolean(sessionStorage.getItem("delegationToken")))
        }
    }, [])

    useEffect(() => {
        const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300)
        return () => window.clearTimeout(timer)
    }, [search])

    const loadDirectory = useCallback(async () => {
        try {
            const res = await financeApi.getStudentDirectory(true, true)
            if (res.success && Array.isArray(res.data)) {
                setDirectoryStudents(res.data)
            }
        } catch {
            // Fall back silently to workspace.students when directory is unavailable
        }
    }, [])

    const loadWorkspace = useCallback(async (silent = false) => {
        const requestId = ++workspaceRequest.current
        if (silent) setRefreshing(true)
        else setLoading(true)
        setError("")
        setErrorStatus(null)
        try {
            const isAlumniView = view === "alumni"
            const result = await financeApi.getWorkspace({
                month,
                search: debouncedSearch || undefined,
                status: isAlumniView ? alumniBalanceFilter : (status || undefined),
                alumni_status: isAlumniView && alumniStatusFilter ? alumniStatusFilter : undefined,
                standard: isAlumniView ? undefined : (standardFilter || undefined),
                limit: 1000,
            })
            if (requestId !== workspaceRequest.current) return
            if (!result.success) throw new Error(result.error || "Finance workspace could not be loaded")
            setWorkspace(result)
        } catch (requestError) {
            if (requestId !== workspaceRequest.current) return
            const httpStatus = isAxiosError(requestError) ? requestError.response?.status ?? null : null
            setErrorStatus(httpStatus)
            setError(financeErrorMessage(requestError, "Finance workspace could not be loaded"))
        } finally {
            if (requestId === workspaceRequest.current) {
                setLoading(false)
                setRefreshing(false)
            }
        }
    }, [month, debouncedSearch, status, standardFilter, view, alumniBalanceFilter, alumniStatusFilter])

    useEffect(() => { void loadWorkspace() }, [loadWorkspace])
    useEffect(() => { void loadDirectory() }, [loadDirectory])

    const effectiveMode: FinanceMode = workspace?.mode || mode
    const capabilities = workspace?.capabilities
    const capability = useCallback((keys: string[], adminFallback = true) => {
        if (!capabilities) return effectiveMode === "admin" && adminFallback
        return keys.some(key => hasFinanceCapability(capabilities, key, false))
    }, [capabilities, effectiveMode])

    const canViewOverview = effectiveMode === "leadership" || capability(["can_view_overview", "view_overview", "finance:view"])
    const canViewDues = effectiveMode === "leadership" || capability(["can_view_dues", "view_dues", "ledger:view", "can_collect_payment", "can_add_charge"])
    const canViewTransactions = effectiveMode === "leadership" || capability(["can_view_transactions", "view_transactions", "transactions:view", "can_collect_payment", "can_add_charge"])
    const canAddCharge = effectiveMode !== "leadership" && capability(["can_add_charge", "add_charge", "charge:create"], effectiveMode === "admin")
    const canCollectPayment = effectiveMode !== "leadership" && capability(["can_collect_payment", "can_record_payment", "collect_payment", "payment:collect"], effectiveMode === "admin")
    const canManageFinance = effectiveMode === "admin" && capability(["can_manage_setup", "manage_setup", "finance:manage"])
    const canManageSetup = effectiveMode === "admin" && canManageFinance
    const canViewReports = effectiveMode === "admin" || effectiveMode === "leadership" || canCollectPayment || capability(["ledger:view"])

    const availableViews = useMemo(() => {
        const values: FinanceView[] = []
        if (canViewOverview) values.push("overview")
        if (canViewDues) {
            values.push("dues")
            values.push("alumni")
        }
        if (canManageSetup) values.push("billing")
        if (canViewReports) values.push("reports")
        if (canViewTransactions) values.push("transactions")
        if (canManageSetup) values.push("setup")
        return values
    }, [canViewOverview, canViewDues, canManageSetup, canViewReports, canViewTransactions])

    useEffect(() => {
        if (availableViews.length && !availableViews.includes(view)) setView(availableViews[0])
    }, [availableViews, view])

    const students = workspace?.students || []
    const pickerStudents: FinanceStudentBalance[] = useMemo(
        () => (directoryStudents.length ? directoryStudents : workspace?.students || []),
        [directoryStudents, workspace?.students],
    )
    const standards = useMemo(
        () => Array.from(new Set(
            pickerStudents
                .filter(s => !s.enrollment_status || s.enrollment_status === "active")
                .map(s => s.standard)
                .filter((v): v is string => Boolean(v)),
        )).sort(),
        [pickerStudents],
    )

    const setup = workspace?.setup || {}
    const categories = useMemo(() => {
        const source = setup.categories || workspace?.categories || []
        if (effectiveMode === "admin") return source.filter(category => category.is_active !== false)
        const allowed = allowedFinanceCategoryIds(capabilities)
        return source.filter(category => category.is_active !== false && (!allowed.length || allowed.includes(category.id)))
    }, [setup.categories, workspace?.categories, effectiveMode, capabilities])
    const accounts = (setup.accounts || workspace?.accounts || []).filter(account => account.is_active !== false)

    function selectView(next: FinanceView) {
        setView(next)
        if (typeof window !== "undefined") {
            const url = new URL(window.location.href)
            url.searchParams.set("view", next)
            window.history.replaceState(window.history.state, "", url)
        }
    }

    const openStudentAccount = useCallback(async (student: FinanceStudentBalance | string) => {
        const studentId = typeof student === "string" ? student : studentFinanceId(student)
        if (!studentId) return
        setAccountOpen(true)
        setAccountLoading(true)
        setAccount(null)
        try {
            const result = await financeApi.getStudentAccount(studentId)
            if (!result.success) throw new Error(result.error || "Student account could not be loaded")
            setAccount(result.account)
        } catch (requestError) {
            setError(financeErrorMessage(requestError, "Student account could not be loaded"))
        } finally {
            setAccountLoading(false)
        }
    }, [])

    useEffect(() => {
        if (deepLinkedStudentHandled.current || typeof window === "undefined") return
        const studentParam = new URLSearchParams(window.location.search).get("student")
        if (!studentParam) {
            deepLinkedStudentHandled.current = true
            return
        }
        if (workspace || !loading) {
            deepLinkedStudentHandled.current = true
            void openStudentAccount(studentParam)
        }
    }, [workspace, loading, openStudentAccount])

    function openAction(
        nextAction: Exclude<WorkspaceAction, null>,
        studentId = "",
        obligationId = "",
        targetMonth?: string,
        audience?: "active" | "alumni",
    ) {
        setActionStudentId(studentId)
        setActionObligationId(obligationId)
        setActionMonth(targetMonth)
        setActionAudience(audience)
        setAction(nextAction)
    }

    async function afterMutation(nextAccount?: StudentFinanceAccount) {
        if (nextAccount) setAccount(nextAccount)
        await Promise.all([loadWorkspace(true), loadDirectory()])
    }

    async function afterCorrection(studentId: string) {
        setAccountLoading(true)
        try {
            const [result] = await Promise.all([
                financeApi.getStudentAccount(studentId),
                loadWorkspace(true),
                loadDirectory(),
            ])
            if (!result.success) throw new Error(result.error || "Student account could not be refreshed")
            setAccount(result.account)
        } catch (requestError) {
            setError(financeErrorMessage(requestError, "The correction was recorded, but the student account could not be refreshed"))
        } finally {
            setAccountLoading(false)
        }
    }

    if (isDelegatedStaff && mode === "staff") {
        return <FinanceDelegationBlockedState />
    }

    if (loading && !workspace) return <FinanceWorkspaceSkeleton />

    if (!workspace && error) {
        if (errorStatus === 403) return <FinanceAccessState />
        return <FinanceErrorState message={error} onRetry={() => loadWorkspace()} />
    }

    if (!loading && effectiveMode === "staff" && !availableViews.length && !canAddCharge && !canCollectPayment) {
        return <FinanceAccessState />
    }

    const headerTitle = effectiveMode === "leadership"
        ? "Finance Overview"
        : effectiveMode === "admin"
            ? "Finance"
            : "Student finance"
    const headerSubtitle = effectiveMode === "leadership"
        ? "Read-only fee tracking, collections & reports"
        : effectiveMode === "admin"
            ? "Fees, collections and student accounts"
            : "Authorized finance actions"

    return (
        <div className="min-h-full bg-slate-50 px-3 py-4 dark:bg-slate-950 sm:px-5 sm:py-6 lg:px-8">
            <div className="mx-auto w-full max-w-[1500px] space-y-5">
                <header className="sticky top-0 z-30 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-950/95 sm:p-4 lg:top-[60px]">
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
                        <div className="flex min-w-0 items-center gap-3 xl:w-72">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"><Landmark className="h-5 w-5" /></span>
                            <div className="min-w-0">
                                <h1 className="truncate text-lg font-black text-slate-950 dark:text-white">{headerTitle}</h1>
                                <p className="truncate text-xs text-slate-500">{headerSubtitle}</p>
                            </div>
                        </div>

                        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
                            <label className="relative min-w-0 flex-1">
                                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                <input
                                    value={search}
                                    onChange={event => setSearch(event.target.value)}
                                    placeholder="Search student name or admission number"
                                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-800 dark:bg-slate-900 dark:focus:ring-blue-950"
                                />
                            </label>
                            <label className="relative shrink-0">
                                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="month"
                                    value={month}
                                    onChange={event => { if (event.target.value) setMonth(event.target.value) }}
                                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm font-semibold outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-slate-900 sm:w-44"
                                />
                            </label>
                            {(canAddCharge || canCollectPayment || canManageSetup) && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button className="h-10 shrink-0 gap-2 bg-slate-950 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"><Plus className="h-4 w-4" /> New</Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-56">
                                        <DropdownMenuLabel>Finance action</DropdownMenuLabel>
                                        <DropdownMenuSeparator />
                                        {canAddCharge && <DropdownMenuItem onSelect={() => openAction("charge")}><Tag className="mr-2 h-4 w-4" /> Add student charge</DropdownMenuItem>}
                                        {canManageSetup && <DropdownMenuItem onSelect={() => openAction("batch")}><Users className="mr-2 h-4 w-4" /> Batch group charge</DropdownMenuItem>}
                                        {canManageSetup && <DropdownMenuItem onSelect={() => openAction("monthly_fee")}><CalendarClock className="mr-2 h-4 w-4" /> Add monthly fee</DropdownMenuItem>}
                                        {canManageSetup && <DropdownMenuItem onSelect={() => openAction("opening_balance")}><WalletCards className="mr-2 h-4 w-4" /> Add opening balance</DropdownMenuItem>}
                                        {canCollectPayment && <DropdownMenuItem onSelect={() => openAction("payment")}><CreditCard className="mr-2 h-4 w-4" /> Collect payment</DropdownMenuItem>}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                            <Button variant="outline" size="icon" aria-label="Refresh finance workspace" disabled={refreshing} onClick={() => loadWorkspace(true)} className="hidden h-10 w-10 shrink-0 sm:inline-flex">
                                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
                            </Button>
                        </div>
                    </div>

                    <div className="mt-3 flex gap-1 overflow-x-auto border-t border-slate-100 pt-3 dark:border-slate-800">
                        {availableViews.map(value => {
                            const meta = VIEW_META[value]
                            const Icon = meta.icon
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => selectView(value)}
                                    className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-bold transition ${view === value
                                        ? "bg-blue-600 text-white shadow-sm"
                                        : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-900 dark:hover:text-white"
                                        }`}
                                >
                                    <Icon className="h-4 w-4" /> {meta.label}
                                </button>
                            )
                        })}
                    </div>
                </header>

                {error && (
                    <div className="flex items-start justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                        <span className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</span>
                        <button onClick={() => setError("")} className="font-bold">Dismiss</button>
                    </div>
                )}

                {view === "overview" && (
                    <OverviewPanel
                        mode={effectiveMode}
                        workspace={workspace}
                        canViewSummary={canViewOverview}
                        canAddCharge={canAddCharge}
                        canCollectPayment={canCollectPayment}
                        canManageSetup={canManageSetup}
                        onAction={(next, sid, audience) => openAction(next, sid, "", undefined, audience)}
                        onOpenView={selectView}
                        onOpenStudent={openStudentAccount}
                    />
                )}
                {view === "dues" && (
                    <DuesPanel
                        students={students}
                        standards={standards}
                        standardFilter={standardFilter}
                        onStandardFilterChange={setStandardFilter}
                        status={status}
                        onStatusChange={setStatus}
                        canCollectPayment={canCollectPayment}
                        onOpenAlumniTab={() => selectView("alumni")}
                        onOpenStudent={openStudentAccount}
                        onQuickCollect={sid => openAction("payment", sid)}
                    />
                )}
                {view === "alumni" && (
                    <AlumniPanel
                        students={students}
                        summary={workspace?.summary}
                        balanceFilter={alumniBalanceFilter}
                        onBalanceFilterChange={setAlumniBalanceFilter}
                        alumniStatusFilter={alumniStatusFilter}
                        onAlumniStatusFilterChange={setAlumniStatusFilter}
                        canAddCharge={canAddCharge}
                        canManageSetup={canManageSetup}
                        canCollectPayment={canCollectPayment}
                        onOpenStudent={openStudentAccount}
                        onAddOpeningBalance={sid => openAction("opening_balance", sid, "", undefined, "alumni")}
                        onAddCharge={sid => openAction("charge", sid, "", undefined, "alumni")}
                        onQuickCollect={sid => openAction("payment", sid, "", undefined, "alumni")}
                    />
                )}
                {view === "billing" && canManageSetup && (
                    <BillingGridPanel
                        standards={standards}
                        todayIso={todayValue()}
                        onOpenStudent={sid => openStudentAccount(sid)}
                        onCollectObligation={(sid, oblId) => openAction("payment", sid, oblId)}
                        onBillStudentMonth={(sid, m) => openAction("monthly_fee", sid, "", m)}
                    />
                )}
                {view === "reports" && canViewReports && (
                    <FinanceReportsPanel
                        standards={standards}
                        onOpenStudent={sid => openStudentAccount(sid)}
                    />
                )}
                {view === "transactions" && (
                    <TransactionsPanel activity={workspace?.recent_activity || []} onOpenStudent={openStudentAccount} />
                )}
                {view === "setup" && canManageSetup && (
                    <FinanceSetupPanel month={month} setup={setup} students={pickerStudents} onRefresh={() => afterMutation()} />
                )}
            </div>

            <StudentAccountSheet
                open={accountOpen}
                onOpenChange={setAccountOpen}
                account={account}
                loading={accountLoading}
                canAddCharge={canAddCharge}
                canCollectPayment={canCollectPayment}
                canManageCorrections={canManageFinance}
                categories={categories}
                paymentAccounts={accounts}
                onAction={(nextAction, studentId, obligationId) => { setAccountOpen(false); openAction(nextAction, studentId, obligationId) }}
                onCorrectionSuccess={afterCorrection}
            />
            <AddChargeSheet
                open={action === "charge" || action === "monthly_fee" || action === "opening_balance" || action === "batch"}
                onOpenChange={open => { if (!open) { setAction(null); setActionObligationId(""); setActionMonth(undefined); setActionAudience(undefined) } }}
                students={pickerStudents}
                categories={categories}
                initialStudentId={actionStudentId}
                initialAudience={actionAudience}
                canManageSetup={canManageSetup}
                initialMode={action === "monthly_fee" || action === "opening_balance" || action === "batch" ? action : "charge"}
                defaultMonth={actionMonth || month}
                onSuccess={afterMutation}
            />
            <CollectPaymentSheet
                open={action === "payment"}
                onOpenChange={open => { if (!open) { setAction(null); setActionObligationId(""); setActionAudience(undefined) } }}
                students={pickerStudents}
                accounts={accounts}
                initialStudentId={actionStudentId}
                initialAudience={actionAudience}
                initialObligationId={actionObligationId || undefined}
                initialAccount={account}
                onSuccess={afterMutation}
            />
        </div>
    )
}

function OverviewPanel({
    mode,
    workspace,
    canViewSummary,
    canAddCharge,
    canCollectPayment,
    canManageSetup,
    onAction,
    onOpenView,
    onOpenStudent,
}: {
    mode: FinanceMode
    workspace: FinanceWorkspaceResponse | null
    canViewSummary: boolean
    canAddCharge: boolean
    canCollectPayment: boolean
    canManageSetup: boolean
    onAction: (action: "charge" | "opening_balance" | "payment", studentId?: string, audience?: "active" | "alumni") => void
    onOpenView: (view: FinanceView) => void
    onOpenStudent: (studentId: string) => void
}) {
    const summary = workspace?.summary
    const expected = summaryValue(summary, "expected")
    const monthlyFees = summaryValue(summary, "monthly_fees")
    const otherCharges = summaryValue(summary, "other_charges")
    const collected = summaryValue(summary, "collected")
    const alumniCollected = summaryValue(summary, "alumni_collected")
    const cashCollected = summaryValue(summary, "cash_collected")
    const upiCollected = summaryValue(summary, "upi_collected")
    const bankCollected = summaryValue(summary, "bank_collected")
    const activeOutstanding = summaryValue(summary, "active_outstanding", "outstanding", "pending")
    const alumniOutstanding = summaryValue(summary, "alumni_outstanding", "inactive_outstanding")
    const activeOverdue = summaryValue(summary, "active_overdue", "overdue")
    const activeStudentsDue = summaryValue(summary, "active_students_due", "students_due")
    const alumniStudentsDue = summaryValue(summary, "alumni_students_due", "inactive_students_due")
    const alumniTotalCount = summaryValue(summary, "alumni_total_count")

    return (
        <div className="space-y-5">
            {canViewSummary && (
                <>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <MetricCard
                            label="Monthly fees this month"
                            value={money(monthlyFees)}
                            sub={`Other charges ${money(otherCharges)} · Expected ${money(expected)}`}
                            icon={IndianRupee}
                            tone="blue"
                        />
                        <MetricCard
                            label="Collected this month"
                            value={money(collected)}
                            sub={`Cash ${money(cashCollected)} · UPI ${money(upiCollected)} · Bank ${money(bankCollected)}${alumniCollected > 0 ? ` · Alumni ${money(alumniCollected)}` : ""}`}
                            icon={CreditCard}
                            tone="emerald"
                        />
                        <MetricCard
                            label="Outstanding all time"
                            value={money(activeOutstanding)}
                            sub="Across current active student ledgers"
                            icon={WalletCards}
                            tone="amber"
                        />
                        <MetricCard
                            label="Overdue all time"
                            value={money(activeOverdue)}
                            sub={`${activeStudentsDue} active student${activeStudentsDue === 1 ? "" : "s"} due`}
                            icon={TrendingDown}
                            tone="rose"
                        />
                    </div>

                    <div className="flex flex-col gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900/50 dark:bg-amber-950/20">
                        <div className="flex items-start gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                <GraduationCap className="h-5 w-5" />
                            </span>
                            <div>
                                <p className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">Alumni pending accounts (separated from active students)</p>
                                <p className="mt-0.5 text-sm font-black text-slate-950 dark:text-white">
                                    {money(alumniOutstanding)}{" "}
                                    <span className="font-medium text-slate-600 dark:text-slate-300">
                                        {alumniStudentsDue > 0
                                            ? `pending across ${alumniStudentsDue} alum${alumniStudentsDue === 1 ? "nus" : "ni"} (${alumniTotalCount} total alumni)`
                                            : `pending · ${alumniTotalCount} alumni records tracked without billing`}
                                    </span>
                                </p>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {canManageSetup && (
                                <Button type="button" variant="outline" size="sm" onClick={() => onAction("opening_balance", "", "alumni")} className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/40">
                                    + Add alumni pending
                                </Button>
                            )}
                            <Button type="button" size="sm" onClick={() => onOpenView("alumni")} className="gap-1.5 bg-amber-700 text-white hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-700">
                                Open Alumni finance <ArrowRight className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>
                </>
            )}

            {mode === "staff" && (
                <section className="rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900/60 dark:bg-blue-950/30">
                    <p className="text-xs font-bold uppercase tracking-wide text-blue-600 dark:text-blue-300">Your authorized actions</p>
                    <h2 className="mt-1 text-xl font-black text-blue-950 dark:text-blue-100">Record finance items without viewing institution totals</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-blue-800 dark:text-blue-200">Only categories and student scope approved by the administrator are available. Every entry records who created it.</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                        {canAddCharge && <Button onClick={() => onAction("charge")} className="gap-2 bg-blue-600 text-white hover:bg-blue-700"><Tag className="h-4 w-4" /> Add charge</Button>}
                        {canCollectPayment && <Button onClick={() => onAction("payment")} className="gap-2 bg-emerald-600 text-white hover:bg-emerald-700"><CreditCard className="h-4 w-4" /> Collect payment</Button>}
                    </div>
                </section>
            )}

            <ActivityPanel
                activity={workspace?.recent_activity || []}
                title={mode === "staff" ? "Your recent finance work" : "Recent finance activity"}
                onOpenStudent={onOpenStudent}
            />
        </div>
    )
}

function DuesPanel({
    students,
    standards,
    standardFilter,
    onStandardFilterChange,
    status,
    onStatusChange,
    canCollectPayment,
    onOpenAlumniTab,
    onOpenStudent,
    onQuickCollect,
}: {
    students: FinanceStudentBalance[]
    standards: string[]
    standardFilter: string
    onStandardFilterChange: (value: string) => void
    status: string
    onStatusChange: (value: string) => void
    canCollectPayment: boolean
    onOpenAlumniTab: () => void
    onOpenStudent: (student: FinanceStudentBalance) => void
    onQuickCollect: (studentId: string) => void
}) {
    function exportDuesCsv() {
        if (!students.length) return
        downloadFinanceCsv(
            `student-dues-${todayValue()}`,
            ["Adm No", "Student Name", "Standard", "Division", "Enrollment Status", "Current Month Due", "Overdue", "Total Due", "Advance Credit"],
            students.map(s => [
                studentFinanceId(s),
                s.name,
                s.standard || "",
                s.division || "",
                s.enrollment_status || "active",
                Number(s.current_month_due || 0),
                Number(s.overdue || 0),
                Number(s.total_due ?? s.outstanding ?? 0),
                Number(s.credit_balance || 0),
            ]),
        )
    }

    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
                <div>
                    <h2 className="font-black text-slate-950 dark:text-white">Current student dues ({students.length})</h2>
                    <p className="text-sm text-slate-500">
                        Active campus students only. For completed or left students, open{" "}
                        <button type="button" onClick={onOpenAlumniTab} className="font-semibold text-amber-700 underline underline-offset-2 dark:text-amber-300">
                            Alumni finance
                        </button>
                        .
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <select
                        value={standardFilter}
                        onChange={e => onStandardFilterChange(e.target.value)}
                        aria-label="Filter by standard"
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                        <option value="">All standards</option>
                        {standards.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <select
                        value={status}
                        onChange={event => onStatusChange(event.target.value)}
                        aria-label="Filter by balance status"
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                        <option value="">All active balances</option>
                        <option value="pending">Has pending due</option>
                        <option value="overdue">Overdue</option>
                        <option value="credit">Has advance credit</option>
                        <option value="clear">Cleared (₹0)</option>
                    </select>
                    <Button type="button" variant="outline" size="sm" onClick={exportDuesCsv} disabled={!students.length} className="h-9 gap-1.5 text-xs">
                        <Download className="h-3.5 w-3.5" /> CSV
                    </Button>
                </div>
            </div>

            {!students.length ? (
                <div className="flex min-h-64 flex-col items-center justify-center p-8 text-center">
                    <WalletCards className="h-9 w-9 text-slate-300" />
                    <p className="mt-3 font-bold text-slate-900 dark:text-white">No matching students</p>
                    <p className="mt-1 text-sm text-slate-500">Adjust the search, standard, or balance filter.</p>
                </div>
            ) : (
                <>
                    <div className="hidden overflow-x-auto md:block">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900">
                                <tr>
                                    <th className="px-5 py-3">Student</th>
                                    <th className="px-4 py-3">Current month</th>
                                    <th className="px-4 py-3">Overdue</th>
                                    <th className="px-4 py-3">Total due</th>
                                    <th className="px-4 py-3">Credit</th>
                                    <th className="px-5 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {students.map(student => {
                                    const id = studentFinanceId(student)
                                    const totalDue = Number(student.total_due ?? student.outstanding ?? 0)
                                    const credit = Number(student.credit_balance || 0)
                                    return (
                                        <tr key={id} className="hover:bg-slate-50 dark:hover:bg-slate-900/70">
                                            <td className="px-5 py-4">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <p className="font-bold text-slate-900 dark:text-white">{student.name}</p>
                                                    {student.enrollment_status && student.enrollment_status !== "active" && (
                                                        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-[10px] text-amber-800 dark:border-amber-900 dark:text-amber-300">
                                                            {student.enrollment_status}
                                                        </Badge>
                                                    )}
                                                </div>
                                                <p className="text-xs text-slate-500">{id}{student.standard ? ` · ${student.standard}` : ""}{student.division ? ` ${student.division}` : ""}</p>
                                            </td>
                                            <td className="px-4 py-4 font-semibold">{money(student.current_month_due)}</td>
                                            <td className={`px-4 py-4 font-semibold ${Number(student.overdue) > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-500"}`}>{money(student.overdue)}</td>
                                            <td className="px-4 py-4 font-black text-slate-950 dark:text-white">{money(totalDue)}</td>
                                            <td className="px-4 py-4">
                                                {credit > 0 ? <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:text-emerald-300">{money(credit)}</Badge> : <span className="text-xs text-slate-400">—</span>}
                                            </td>
                                            <td className="px-5 py-4 text-right">
                                                <div className="flex justify-end gap-1">
                                                    {canCollectPayment && totalDue > 0 && (
                                                        <Button size="sm" variant="outline" onClick={() => onQuickCollect(id)} className="gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300">
                                                            <CreditCard className="h-3.5 w-3.5" /> Collect
                                                        </Button>
                                                    )}
                                                    <Button size="sm" variant="ghost" onClick={() => onOpenStudent(student)} className="gap-1 text-blue-700 dark:text-blue-300">
                                                        View <ArrowRight className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                    <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                        {students.map(student => {
                            const id = studentFinanceId(student)
                            const totalDue = Number(student.total_due ?? student.outstanding ?? 0)
                            return (
                                <div key={id} className="p-4 hover:bg-slate-50 dark:hover:bg-slate-900">
                                    <button type="button" onClick={() => onOpenStudent(student)} className="block w-full text-left">
                                        <div className="flex items-start justify-between gap-4">
                                            <div>
                                                <p className="font-bold text-slate-950 dark:text-white">{student.name}</p>
                                                <p className="mt-0.5 text-xs text-slate-500">{id}{student.standard ? ` · ${student.standard}` : ""}</p>
                                            </div>
                                            <p className="font-black text-rose-600">{money(totalDue)}</p>
                                        </div>
                                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                                            <span>Overdue {money(student.overdue)}{Number(student.credit_balance) > 0 ? ` · Credit ${money(student.credit_balance)}` : ""}</span>
                                            <span className="inline-flex items-center gap-1 font-bold text-blue-700 dark:text-blue-300">Open account <ArrowRight className="h-3.5 w-3.5" /></span>
                                        </div>
                                    </button>
                                </div>
                            )
                        })}
                    </div>
                </>
            )}
        </section>
    )
}

function AlumniPanel({
    students,
    summary,
    balanceFilter,
    onBalanceFilterChange,
    alumniStatusFilter,
    onAlumniStatusFilterChange,
    canAddCharge,
    canManageSetup,
    canCollectPayment,
    onOpenStudent,
    onAddOpeningBalance,
    onAddCharge,
    onQuickCollect,
}: {
    students: FinanceStudentBalance[]
    summary?: FinanceWorkspaceResponse["summary"]
    balanceFilter: "alumni" | "alumni_due" | "alumni_clear" | "alumni_credit"
    onBalanceFilterChange: (value: "alumni" | "alumni_due" | "alumni_clear" | "alumni_credit") => void
    alumniStatusFilter: string
    onAlumniStatusFilterChange: (value: string) => void
    canAddCharge: boolean
    canManageSetup: boolean
    canCollectPayment: boolean
    onOpenStudent: (student: FinanceStudentBalance) => void
    onAddOpeningBalance: (studentId: string) => void
    onAddCharge: (studentId: string) => void
    onQuickCollect: (studentId: string) => void
}) {
    const alumniOutstanding = summaryValue(summary, "alumni_outstanding", "inactive_outstanding")
    const alumniStudentsDue = summaryValue(summary, "alumni_students_due", "inactive_students_due")
    const alumniTotalCount = summaryValue(summary, "alumni_total_count")

    function exportAlumniCsv() {
        if (!students.length) return
        downloadFinanceCsv(
            `alumni-finance-${todayValue()}`,
            ["Adm No", "Student Name", "Alumni Status", "Leaving Date", "Overdue", "Pending Balance", "Advance Credit"],
            students.map(s => [
                studentFinanceId(s),
                s.name,
                s.enrollment_status || "alumni",
                s.exit_date ? String(s.exit_date).slice(0, 10) : "",
                Number(s.overdue || 0),
                Number(s.total_due ?? s.outstanding ?? 0),
                Number(s.credit_balance || 0),
            ]),
        )
    }

    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-black text-slate-950 dark:text-white">Alumni accounts ({students.length})</h2>
                        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-xs font-bold text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                            Pending: {money(alumniOutstanding)} · {alumniStudentsDue}/{alumniTotalCount} due
                        </Badge>
                    </div>
                    <p className="mt-0.5 text-sm text-slate-500">
                        Keep past pending balances, additional charges, and collections separate from current students. Alumni never receive monthly billing runs.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <select
                        value={alumniStatusFilter}
                        onChange={e => onAlumniStatusFilterChange(e.target.value)}
                        aria-label="Filter by alumni status"
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                        <option value="">All alumni statuses</option>
                        <option value="completed">Completed</option>
                        <option value="dropout">Dropout</option>
                        <option value="higher_education">Higher Education</option>
                        <option value="stopped">Stopped</option>
                    </select>
                    <select
                        value={balanceFilter}
                        onChange={e => onBalanceFilterChange(e.target.value as "alumni" | "alumni_due" | "alumni_clear" | "alumni_credit")}
                        aria-label="Filter alumni by balance"
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                        <option value="alumni">All alumni ({alumniTotalCount || students.length})</option>
                        <option value="alumni_due">With pending due ({alumniStudentsDue})</option>
                        <option value="alumni_clear">Cleared (₹0)</option>
                        <option value="alumni_credit">Has advance credit</option>
                    </select>
                    <Button type="button" variant="outline" size="sm" onClick={exportAlumniCsv} disabled={!students.length} className="h-9 gap-1.5 text-xs">
                        <Download className="h-3.5 w-3.5" /> CSV
                    </Button>
                </div>
            </div>

            {!students.length ? (
                <div className="flex min-h-64 flex-col items-center justify-center p-8 text-center">
                    <GraduationCap className="h-9 w-9 text-slate-300" />
                    <p className="mt-3 font-bold text-slate-900 dark:text-white">No matching alumni</p>
                    <p className="mt-1 text-sm text-slate-500">Adjust the search query or alumni filters above.</p>
                </div>
            ) : (
                <>
                    <div className="hidden overflow-x-auto md:block">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900">
                                <tr>
                                    <th className="px-5 py-3">Alumnus</th>
                                    <th className="px-4 py-3">Left campus</th>
                                    <th className="px-4 py-3">Overdue</th>
                                    <th className="px-4 py-3">Pending balance</th>
                                    <th className="px-4 py-3">Credit</th>
                                    <th className="px-5 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {students.map(student => {
                                    const id = studentFinanceId(student)
                                    const totalDue = Number(student.total_due ?? student.outstanding ?? 0)
                                    const credit = Number(student.credit_balance || 0)
                                    return (
                                        <tr key={id} className="hover:bg-slate-50 dark:hover:bg-slate-900/70">
                                            <td className="px-5 py-4">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <p className="font-bold text-slate-900 dark:text-white">{student.name}</p>
                                                    <Badge variant="outline" className="border-amber-200 bg-amber-50 text-[10px] capitalize text-amber-800 dark:border-amber-900 dark:text-amber-300">
                                                        {String(student.enrollment_status || "alumni").replaceAll("_", " ")}
                                                    </Badge>
                                                </div>
                                                <p className="text-xs text-slate-500">{id}{student.standard ? ` · ${student.standard}` : ""}</p>
                                            </td>
                                            <td className="px-4 py-4 text-xs text-slate-600 dark:text-slate-300">
                                                {student.exit_date ? shortDate(student.exit_date) : "—"}
                                            </td>
                                            <td className={`px-4 py-4 font-semibold ${Number(student.overdue) > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-500"}`}>{money(student.overdue)}</td>
                                            <td className="px-4 py-4 font-black text-slate-950 dark:text-white">{money(totalDue)}</td>
                                            <td className="px-4 py-4">
                                                {credit > 0 ? <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:text-emerald-300">{money(credit)}</Badge> : <span className="text-xs text-slate-400">—</span>}
                                            </td>
                                            <td className="px-5 py-4 text-right">
                                                <div className="flex flex-wrap justify-end gap-1">
                                                    {canManageSetup && (
                                                        <Button size="sm" variant="outline" onClick={() => onAddOpeningBalance(id)} className="gap-1 border-amber-200 text-amber-800 hover:bg-amber-50 dark:border-amber-900 dark:text-amber-300">
                                                            <WalletCards className="h-3.5 w-3.5" /> Add pending
                                                        </Button>
                                                    )}
                                                    {canAddCharge && (
                                                        <Button size="sm" variant="outline" onClick={() => onAddCharge(id)} className="gap-1">
                                                            <Tag className="h-3.5 w-3.5" /> Charge
                                                        </Button>
                                                    )}
                                                    {canCollectPayment && totalDue > 0 && (
                                                        <Button size="sm" variant="outline" onClick={() => onQuickCollect(id)} className="gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300">
                                                            <CreditCard className="h-3.5 w-3.5" /> Collect
                                                        </Button>
                                                    )}
                                                    <Button size="sm" variant="ghost" onClick={() => onOpenStudent(student)} className="gap-1 text-blue-700 dark:text-blue-300">
                                                        View <ArrowRight className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                    <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                        {students.map(student => {
                            const id = studentFinanceId(student)
                            const totalDue = Number(student.total_due ?? student.outstanding ?? 0)
                            return (
                                <div key={id} className="space-y-2 p-4 hover:bg-slate-50 dark:hover:bg-slate-900">
                                    <button type="button" onClick={() => onOpenStudent(student)} className="block w-full text-left">
                                        <div className="flex items-start justify-between gap-4">
                                            <div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <p className="font-bold text-slate-950 dark:text-white">{student.name}</p>
                                                    <Badge variant="outline" className="border-amber-200 bg-amber-50 text-[10px] capitalize text-amber-800 dark:border-amber-900 dark:text-amber-300">
                                                        {String(student.enrollment_status || "alumni").replaceAll("_", " ")}
                                                    </Badge>
                                                </div>
                                                <p className="mt-0.5 text-xs text-slate-500">
                                                    {id}{student.exit_date ? ` · Left ${shortDate(student.exit_date)}` : ""}
                                                </p>
                                            </div>
                                            <p className={`font-black ${totalDue > 0 ? "text-rose-600" : "text-slate-500"}`}>{money(totalDue)}</p>
                                        </div>
                                    </button>
                                    <div className="flex flex-wrap gap-1.5">
                                        {canManageSetup && (
                                            <Button size="xs" variant="outline" onClick={() => onAddOpeningBalance(id)} className="border-amber-200 text-amber-800">
                                                + Pending
                                            </Button>
                                        )}
                                        {canAddCharge && (
                                            <Button size="xs" variant="outline" onClick={() => onAddCharge(id)}>
                                                + Charge
                                            </Button>
                                        )}
                                        {canCollectPayment && totalDue > 0 && (
                                            <Button size="xs" variant="outline" onClick={() => onQuickCollect(id)} className="border-emerald-200 text-emerald-700">
                                                Collect
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </>
            )}
        </section>
    )
}

function TransactionsPanel({ activity, onOpenStudent }: { activity: FinanceActivity[]; onOpenStudent: (studentId: string) => void }) {
    return <ActivityPanel activity={activity} title="Recent activity" onOpenStudent={onOpenStudent} />
}

function ActivityPanel({ activity, title, onOpenStudent }: { activity: FinanceActivity[]; title: string; onOpenStudent: (studentId: string) => void }) {
    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
            <div className="border-b border-slate-200 p-4 sm:p-5 dark:border-slate-800">
                <h2 className="font-black text-slate-950 dark:text-white">{title}</h2>
                <p className="mt-1 text-sm text-slate-500">Latest 30 permitted payments and charges. Click any item to open the student&apos;s ledger.</p>
            </div>
            {!activity.length ? (
                <div className="flex min-h-56 flex-col items-center justify-center p-8 text-center">
                    <ReceiptText className="h-9 w-9 text-slate-300" />
                    <p className="mt-3 font-bold text-slate-900 dark:text-white">No recent activity</p>
                </div>
            ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activity.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            disabled={!item.student_id}
                            onClick={() => item.student_id && onOpenStudent(item.student_id)}
                            className="flex w-full items-start justify-between gap-4 p-4 text-left transition hover:bg-slate-50 sm:px-5 dark:hover:bg-slate-900/60 disabled:cursor-default"
                        >
                            <div className="flex min-w-0 items-start gap-3">
                                <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${item.type?.includes("payment") ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40" : "bg-amber-50 text-amber-700 dark:bg-amber-950/40"}`}>
                                    {item.type?.includes("payment") ? <CreditCard className="h-4 w-4" /> : <Tag className="h-4 w-4" />}
                                </span>
                                <div className="min-w-0">
                                    <p className="truncate font-bold text-slate-900 dark:text-white">{item.student_name || item.description || "Finance activity"}</p>
                                    <p className="mt-0.5 truncate text-sm text-slate-500">{item.description || item.category_name || item.type?.replaceAll("_", " ")}</p>
                                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                        {item.type?.includes("payment") && item.date
                                            ? `Paid ${shortDate(item.date)}${item.created_at && shortDate(item.created_at) !== shortDate(item.date) ? ` · Logged ${shortDateTime(item.created_at)}` : ""}`
                                            : shortDateTime(item.created_at || item.date)}
                                        {item.recorded_by_name ? ` · ${item.recorded_by_name}` : ""}
                                    </p>
                                </div>
                            </div>
                            <p className={`shrink-0 font-black ${item.type?.includes("payment") ? "text-emerald-600 dark:text-emerald-300" : "text-slate-950 dark:text-white"}`}>{money(item.amount)}</p>
                        </button>
                    ))}
                </div>
            )}
        </section>
    )
}

function MetricCard({ label, value, sub, icon: Icon, tone }: { label: string; value: string; sub?: string; icon: typeof IndianRupee; tone: "blue" | "emerald" | "amber" | "rose" }) {
    const tones = {
        blue: "bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300",
        emerald: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300",
        amber: "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
        rose: "bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300",
    }
    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950 sm:p-5">
            <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p>
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}><Icon className="h-4 w-4" /></span>
            </div>
            <p className="mt-3 break-words text-xl font-black leading-tight text-slate-950 dark:text-white sm:text-2xl">{value}</p>
            {sub && <p className="mt-1.5 text-[11px] leading-snug text-slate-500">{sub}</p>}
        </div>
    )
}

function FinanceAccessState() {
    return (
        <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center bg-slate-50 p-5 dark:bg-slate-950">
            <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300"><ShieldAlert className="h-7 w-7" /></span>
                <h1 className="mt-5 text-xl font-black text-slate-950 dark:text-white">Finance access is not assigned</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-500">An administrator can authorize a specific action such as Medical charges, Store charges, or payment collection. No finance data is exposed until access is granted.</p>
            </div>
        </div>
    )
}

function FinanceDelegationBlockedState() {
    return (
        <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center bg-slate-50 p-5 dark:bg-slate-950">
            <div className="w-full max-w-lg rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-sm dark:border-amber-900/60 dark:bg-slate-900">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300"><ShieldAlert className="h-7 w-7" /></span>
                <h1 className="mt-5 text-xl font-black text-slate-950 dark:text-white">Finance disabled in Delegation Mode</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-500">For audit integrity, financial charges and collections cannot be recorded while acting under a delegated mentor token. Exit delegation mode first.</p>
            </div>
        </div>
    )
}

function FinanceErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
    return (
        <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center bg-slate-50 p-5 dark:bg-slate-950">
            <div className="w-full max-w-lg rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-sm dark:border-rose-900/60 dark:bg-slate-900">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"><AlertCircle className="h-7 w-7" /></span>
                <h1 className="mt-5 text-xl font-black text-slate-950 dark:text-white">Could not load Finance</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-500">{message}</p>
                <Button type="button" onClick={onRetry} className="mt-5 gap-2">
                    <RefreshCw className="h-4 w-4" /> Retry
                </Button>
            </div>
        </div>
    )
}

function FinanceWorkspaceSkeleton() {
    return (
        <div className="min-h-full bg-slate-50 p-4 dark:bg-slate-950 sm:p-6">
            <div className="mx-auto max-w-[1500px] space-y-5">
                <div className="rounded-2xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
                    <div className="flex gap-3">
                        <Skeleton className="h-10 w-64" />
                        <Skeleton className="h-10 flex-1" />
                        <Skeleton className="h-10 w-36" />
                    </div>
                    <Skeleton className="mt-4 h-10 w-96 max-w-full" />
                </div>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-28 rounded-2xl" />)}
                </div>
                <Skeleton className="h-72 rounded-2xl" />
            </div>
        </div>
    )
}
