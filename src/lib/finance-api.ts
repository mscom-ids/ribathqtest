import api from "@/lib/api"

export type FinanceMode = "admin" | "leadership" | "staff"
export type FinanceView = "overview" | "dues" | "alumni" | "billing" | "reports" | "transactions" | "setup"

export type FinanceCapabilities = Record<string, boolean | string[] | number | null | undefined> & {
    can_view_overview?: boolean
    can_view_dues?: boolean
    can_view_transactions?: boolean
    can_add_charge?: boolean
    can_collect_payment?: boolean
    can_manage_setup?: boolean
    allowed_category_ids?: string[]
}

export type FinanceCapabilityRow = {
    capability: string
    category_id?: string | null
    student_scope?: string | null
    amount_limit?: number | string | null
}

export type FinanceSummary = {
    expected?: number
    monthly_fees?: number
    other_charges?: number
    alumni_charges_this_month?: number
    collected?: number
    active_collected?: number
    alumni_collected?: number
    cash_collected?: number
    upi_collected?: number
    bank_collected?: number
    outstanding?: number
    active_outstanding?: number
    inactive_outstanding?: number
    alumni_outstanding?: number
    combined_outstanding?: number
    pending?: number
    overdue?: number
    active_overdue?: number
    alumni_overdue?: number
    total_due?: number
    credits?: number
    credit_balance?: number
    collection_rate?: number
    students_due?: number
    active_students_due?: number
    inactive_students_due?: number
    alumni_students_due?: number
    alumni_total_count?: number
}

export type StudentCampusPeriod = {
    id: string
    student_id: string
    started_on: string
    ended_on: string | null
    entry_type: "admission" | "readmission" | "backfill" | string
    exit_status?: string | null
    exit_reason?: string | null
    skip_start_month_billing?: boolean
}

export type FinanceStudentBalance = {
    id?: string
    student_id?: string
    adm_no?: string
    name: string
    standard?: string | null
    division?: string | null
    photo_url?: string | null
    phone?: string | null
    status?: string
    enrollment_status?: string
    admission_date?: string | null
    exit_date?: string | null
    leaving_date?: string | null
    exit_reason?: string | null
    latest_campus_start?: string | null
    latest_campus_end?: string | null
    total_due?: number
    outstanding?: number
    overdue?: number
    current_month_due?: number
    credit_balance?: number
    last_payment_at?: string | null
}

export type StudentDirectoryEntry = {
    adm_no: string
    id: string
    student_id: string
    name: string
    standard?: string | null
    division?: string | null
    photo_url?: string | null
    enrollment_status?: string
    exit_date?: string | null
    outstanding?: number
    credit_balance?: number
}

export type FinanceActivity = {
    id: string
    type?: string
    student_id?: string
    student_name?: string
    description?: string
    category_name?: string
    amount?: number
    date?: string
    created_at?: string
    recorded_by_name?: string
}

export type FeeSchedule = {
    id: string
    name?: string
    label?: string
    amount: number
    effective_from: string
    effective_until?: string | null
    scope_type?: string
    scope_value?: string | null
    standard?: string | null
    division?: string | null
    status?: string
    is_active?: boolean
}

export type StudentFeeAgreement = {
    id: string
    student_id: string
    student_name: string
    standard?: string | null
    division?: string | null
    adjustment_type: "fixed" | "discount_amount" | "discount_percent" | "surcharge" | "waiver"
    amount: number
    effective_from: string
    effective_until?: string | null
    reason: string
    status: string
    created_at?: string
    created_by_name?: string | null
}

export type ChargeCategory = {
    id: string
    name: string
    description?: string | null
    is_active?: boolean
    authorized_staff_count?: number
}

export type PaymentAccount = {
    id: string
    account_holder?: string
    account_name?: string
    account_type: string
    details?: string | null
    is_active?: boolean
}

export type ChargeCategoryInput = {
    name: string
    description?: string
}

export type PaymentAccountInput = {
    account_holder: string
    account_type: "upi" | "bank"
    details?: string
}

export type FinanceStaff = {
    id: string
    name: string
    role?: string
    photo_url?: string | null
}

export type FinancePermission = {
    id: string
    staff_id: string
    staff_name?: string
    category_id?: string | null
    category_name?: string | null
    can_add_charge?: boolean
    can_collect_payment?: boolean
    student_scope?: string
    amount_limit?: number | null
    approval_threshold?: number | null
    is_active?: boolean
    capability?: string
    scope_type?: string
    scope_value?: string | null
    max_amount?: number | null
}

export type FinanceSetup = {
    schedules?: FeeSchedule[]
    agreements?: StudentFeeAgreement[]
    categories?: ChargeCategory[]
    accounts?: PaymentAccount[]
    staff?: FinanceStaff[]
    permissions?: FinancePermission[]
}

export type FinanceWorkspaceResponse = {
    success: boolean
    mode: FinanceMode
    capabilities: FinanceCapabilities | string[] | FinanceCapabilityRow[]
    summary?: FinanceSummary
    students?: FinanceStudentBalance[]
    recent_activity?: FinanceActivity[]
    setup?: FinanceSetup
    categories?: ChargeCategory[]
    accounts?: PaymentAccount[]
    error?: string
}

export type FinanceOpenItem = {
    id: string
    obligation_id?: string
    type: string
    obligation_type?: string
    category_id?: string | null
    category_name?: string | null
    description: string
    amount: number
    original_amount?: number
    paid_amount?: number
    balance: number
    due_date?: string | null
    month?: string | null
    service_month?: string | null
    status?: string
    void_reason?: string | null
    created_at?: string
    priority?: number
    allocation_priority?: number
}

export type PaymentAllocation = {
    id?: string
    open_item_id?: string
    item_id?: string
    obligation_id?: string
    description?: string
    amount: number
}

export type PaymentSplit = {
    id?: string
    method: "cash" | "upi" | "bank" | string
    payment_account_id?: string | null
    account_name?: string | null
    amount: number | string
    reference_number?: string | null
}

export type FinancePayment = {
    id: string
    amount: number
    allocated_amount?: number
    unapplied_amount?: number
    refunded_amount?: number
    status?: "posted" | "reversed" | string
    allocation_status?: "strict" | "legacy_snapshot" | string
    payment_method?: string
    method?: string
    payment_account_id?: string | null
    account_name?: string | null
    receipt_number?: string | null
    written_receipt_number?: string | null
    fee_receipt_number?: number | string | null
    fee_receipt_book_number?: number | string | null
    reference_number?: string | null
    notes?: string | null
    date?: string
    created_at?: string
    reversed_at?: string | null
    reversal_reason?: string | null
    allocations?: PaymentAllocation[]
    splits?: PaymentSplit[]
}

export type FinanceCreditRefund = {
    id: string
    payment_id?: string
    amount: number
    method: string
    payment_account_id?: string | null
    account_name?: string | null
    reference_number?: string | null
    refund_date: string
    reason: string
    created_at?: string
    refunded_by_name?: string | null
}

export type BillingGridCell = {
    obligation_id: string
    status: "open" | "partial" | "paid" | "overdue" | "waived" | string
    amount: number
    paid_amount: number
    balance: number
    due_date?: string | null
}

export type BillingGridRow = {
    student_id: string
    adm_no: string
    name: string
    standard?: string | null
    division?: string | null
    enrollment_status?: string | null
    cells: Record<string, BillingGridCell | undefined>
    ineligible_months?: Record<string, string>
}

export type BillingGridResponse = {
    success: boolean
    months: string[]
    rows: BillingGridRow[]
    error?: string
}

export type FinanceReportResponse = {
    success: boolean
    report: {
        period: {
            from_date: string
            to_date: string
            standard?: string | null
            student_group?: string
        }
        totals: {
            collected_amount: number
            billed_amount: number
            refunded_amount: number
            net_collected: number
            payment_count: number
        }
        by_method: Array<{
            method: string
            payment_count: number
            total_amount: number | string
            allocated_amount: number | string
            unapplied_amount: number | string
            refunded_amount: number | string
        }>
        by_account: Array<{
            account_id: string
            account_name: string
            account_type: string
            details?: string | null
            payment_count: number
            total_amount: number | string
        }>
        by_category: Array<{
            category_key: string
            label: string
            obligation_type: string
            item_count: number
            billed_amount: number | string
            paid_amount: number | string
            outstanding_amount: number | string
        }>
        transactions: Array<{
            id: string
            entry_type: string
            student_id: string
            student_name: string
            enrollment_status?: string | null
            standard?: string | null
            reference?: string | null
            written_receipt_number?: string | null
            fee_receipt_number?: number | string | null
            fee_receipt_book_number?: number | string | null
            description?: string | null
            method_or_category?: string | null
            amount: number | string
            allocated_amount: number | string
            unapplied_amount: number | string
            entry_date: string
            created_at?: string
            actor_name?: string | null
        }>
    }
    error?: string
}

export type ActiveFeeRule = {
    id?: string
    source?: string
    label?: string
    amount: number
    effective_from?: string
    effective_until?: string | null
}

export type StudentFinanceAccount = {
    student: FinanceStudentBalance
    summary: FinanceSummary & { total_due?: number; credit_balance?: number }
    open_items: FinanceOpenItem[]
    obligation_history?: FinanceOpenItem[]
    payments: FinancePayment[]
    refunds?: FinanceCreditRefund[]
    active_fee_rule?: ActiveFeeRule | null
    campus_periods?: StudentCampusPeriod[]
}

type MutationResponse = {
    success: boolean
    message?: string
    error?: string
    payment?: FinancePayment
    account?: StudentFinanceAccount
    workspace?: Partial<FinanceWorkspaceResponse>
    [key: string]: unknown
}

export type AddChargeInput = {
    student_id: string
    category_id: string
    amount: string
    date: string
    description?: string
    due_date?: string
    idempotency_key?: string
}

export type BatchChargeInput = {
    category_id: string
    amount: string
    date: string
    due_date?: string
    description?: string
    scope_type: "students" | "all" | "standard" | "division"
    standard?: string
    division?: string
    student_ids?: string[]
    idempotency_key?: string
}

export type RecordPaymentSplitInput = {
    method: "cash" | "upi" | "bank"
    payment_account_id?: string
    amount: string
    reference_number?: string
}

export type RecordPaymentInput = {
    student_id: string
    amount: string
    method: string
    payment_account_id?: string
    reference_number?: string
    receipt_number?: string
    written_receipt_number?: string
    fee_receipt_number?: string
    splits?: RecordPaymentSplitInput[]
    date?: string
    notes?: string
    allow_unapplied?: boolean
    allocations?: Array<{ obligation_id: string; amount: string }>
    idempotency_key?: string
}

export type ApplyCreditInput = {
    student_id: string
    allocations?: Array<{ obligation_id: string; amount: string }>
    idempotency_key?: string
}

export type RefundCreditInput = {
    student_id: string
    amount: string
    method: "cash" | "upi" | "bank"
    payment_account_id?: string
    reference_number?: string
    date?: string
    reason: string
    idempotency_key?: string
}

export type OpeningBalanceInput = {
    as_of_date: string
    entries: Array<{
        student_id: string
        amount: string
        month?: string
        category_id?: string
        description?: string
    }>
    idempotency_key?: string
}

export type StudentMonthlyFeeInput = {
    student_id: string
    month: string
    amount?: string
    due_date?: string
    description?: string
    idempotency_key?: string
}

export type StudentMonthlyFeeQuote = {
    student_id: string
    month: string
    service_month: string
    due_date: string
    base_amount: string
    suggested_amount: string
    source_label: string
    fee_schedule_id: string | null
    fee_agreement_id: string | null
    campus_eligible?: boolean
    on_campus?: boolean
    campus_reason?: string | null
    existing_obligation: {
        id: string
        amount: string | number
        paid_amount: string | number
        balance: string | number
        status: string
        description?: string | null
        due_date?: string | null
    } | null
}

export type FeeScheduleInput = {
    name: string
    scope_type: string
    standard?: string
    division?: string
    amount: string
    effective_from: string
    effective_until?: string
    notes?: string
}

export type StudentFeeAgreementInput = {
    student_id: string
    adjustment_type: "fixed" | "discount_amount" | "discount_percent" | "surcharge" | "waiver"
    amount: string
    effective_from: string
    effective_until?: string
    reason: string
}

export type FinancePermissionInput = {
    staff_id: string
    capability: string
    category_id?: string | null
    category_ids?: string[]
    student_scope: string
    amount_limit?: string
    valid_from?: string
    valid_until?: string
}

function responseData<T>(response: { data: T }) {
    return response.data
}

function normalizePayment(payment: FinancePayment): FinancePayment {
    return {
        ...payment,
        amount: Number(payment.amount || 0),
        allocated_amount: payment.allocated_amount != null ? Number(payment.allocated_amount) : undefined,
        unapplied_amount: payment.unapplied_amount != null ? Number(payment.unapplied_amount) : undefined,
        refunded_amount: payment.refunded_amount != null ? Number(payment.refunded_amount) : undefined,
    }
}

function normalizeAccount(account: StudentFinanceAccount): StudentFinanceAccount {
    const normalizeItem = (item: FinanceOpenItem): FinanceOpenItem => ({
        ...item,
        id: item.id || item.obligation_id || "",
        obligation_id: item.obligation_id || item.id,
        type: item.type || item.obligation_type || "charge",
        obligation_type: item.obligation_type || item.type,
        description: item.description || item.category_name || item.obligation_type || "Finance item",
        amount: Number(item.amount ?? item.original_amount ?? 0),
        balance: Number(item.balance || 0),
        month: item.month || item.service_month,
        service_month: item.service_month || item.month,
        priority: item.priority ?? item.allocation_priority,
        allocation_priority: item.allocation_priority ?? item.priority,
    })
    return {
        ...account,
        open_items: (account.open_items || []).map(normalizeItem),
        obligation_history: (account.obligation_history || []).map(normalizeItem),
        payments: account.payments ? account.payments.map(normalizePayment) : account.payments,
    }
}

function normalizeMutation(result: MutationResponse) {
    if (result.payment) result.payment = normalizePayment(result.payment)
    if (result.account) result.account = normalizeAccount(result.account)
    return result
}

export const financeApi = {
    async getWorkspace(params: {
        month: string
        search?: string
        status?: string
        alumni_status?: string
        standard?: string
        limit?: number
    }) {
        return responseData(await api.get<FinanceWorkspaceResponse>("/finance/workspace", { params }))
    },

    async getStudentDirectory(includeInactiveBalances = true, includeAllInactive = true) {
        return responseData(await api.get<{ success: boolean; data: StudentDirectoryEntry[]; error?: string }>(
            "/finance/student-directory",
            { params: { include_inactive_balances: includeInactiveBalances, include_all_inactive: includeAllInactive } },
        ))
    },

    async getMonthlyBillingGrid(params: {
        start_month?: string
        months?: number
        standard?: string
        search?: string
        include_inactive?: boolean
    }) {
        return responseData(await api.get<BillingGridResponse>("/finance/monthly-fees/grid", { params }))
    },

    async getFinanceReport(params: {
        from_date?: string
        to_date?: string
        standard?: string
        student_group?: "all" | "active" | "alumni"
        limit?: number
    }) {
        return responseData(await api.get<FinanceReportResponse>("/finance/reports", { params }))
    },

    async getStudentAccount(studentId: string) {
        const result = responseData(await api.get<{ success: boolean; account: StudentFinanceAccount; error?: string }>(`/finance/students/${encodeURIComponent(studentId)}/account`))
        if (result.account) result.account = normalizeAccount(result.account)
        return result
    },

    async addCharge(input: AddChargeInput) {
        return normalizeMutation(responseData(await api.post<MutationResponse>("/finance/charges", {
            ...input,
            idempotency_key: input.idempotency_key || createIdempotencyKey("charge"),
        })))
    },

    async addBatchCharge(input: BatchChargeInput) {
        return responseData(await api.post<{
            success: boolean
            message?: string
            error?: string
            targeted_count?: number
            created_count?: number
            skipped_count?: number
        }>("/finance/charges/batch", {
            ...input,
            idempotency_key: input.idempotency_key || createIdempotencyKey("batch-charge"),
        }))
    },

    async recordPayment(input: RecordPaymentInput) {
        return normalizeMutation(responseData(await api.post<MutationResponse>("/finance/payments", {
            ...input,
            idempotency_key: input.idempotency_key || createIdempotencyKey("payment"),
        })))
    },

    async applyCredit(input: ApplyCreditInput) {
        return normalizeMutation(responseData(await api.post<MutationResponse & {
            applied_amount?: string
            allocation_count?: number
        }>("/finance/credits/apply", {
            ...input,
            idempotency_key: input.idempotency_key || createIdempotencyKey("apply-credit"),
        })))
    },

    async refundCredit(input: RefundCreditInput) {
        return normalizeMutation(responseData(await api.post<MutationResponse & {
            refunded_amount?: string
            refund_count?: number
            duplicate?: boolean
        }>("/finance/credits/refund", {
            ...input,
            idempotency_key: input.idempotency_key || createIdempotencyKey("refund-credit"),
        })))
    },

    async reversePayment(paymentId: string, reason: string) {
        return responseData(await api.post<MutationResponse>(`/finance/payments/${encodeURIComponent(paymentId)}/reverse`, { reason }))
    },

    async voidObligation(obligationId: string, reason: string) {
        return responseData(await api.post<MutationResponse>(`/finance/obligations/${encodeURIComponent(obligationId)}/void`, { reason }))
    },

    async replaceCharge(obligationId: string, input: Omit<AddChargeInput, 'student_id'> & { reason: string }) {
        return normalizeMutation(responseData(await api.post<MutationResponse>(`/finance/obligations/${encodeURIComponent(obligationId)}/replace`, input)))
    },

    async correctPublishedMonthlyFee(obligationId: string, input: { amount: string; reason: string; idempotency_key?: string }) {
        return normalizeMutation(responseData(await api.post<MutationResponse>(`/finance/obligations/${encodeURIComponent(obligationId)}/correct-monthly-fee`, input)))
    },

    async replacePayment(paymentId: string, input: Omit<RecordPaymentInput, 'student_id'> & { reason: string }) {
        return normalizeMutation(responseData(await api.post<MutationResponse>(`/finance/payments/${encodeURIComponent(paymentId)}/replace`, input)))
    },

    async previewMonthlyFees(month: string) {
        return responseData(await api.post<MutationResponse>("/finance/monthly-fees/preview", { month }))
    },

    async publishMonthlyFees(month: string, dueDate: string, idempotencyKey?: string) {
        return responseData(await api.post<MutationResponse>("/finance/monthly-fees/publish", {
            month,
            due_date: dueDate,
            idempotency_key: idempotencyKey || createIdempotencyKey("monthly-fees"),
        }))
    },

    async addOpeningBalances(input: OpeningBalanceInput) {
        return normalizeMutation(responseData(await api.post<MutationResponse>("/finance/opening-balances", {
            ...input,
            idempotency_key: input.idempotency_key || createIdempotencyKey("opening-balance"),
        })))
    },

    async getStudentMonthlyFeeQuote(studentId: string, month: string) {
        return responseData(await api.get<{ success: boolean; quote: StudentMonthlyFeeQuote; error?: string }>(
            "/finance/monthly-fees/student-quote",
            { params: { student_id: studentId, month } },
        ))
    },

    async addStudentMonthlyFee(input: StudentMonthlyFeeInput) {
        return normalizeMutation(responseData(await api.post<MutationResponse>("/finance/monthly-fees/student", {
            ...input,
            idempotency_key: input.idempotency_key || createIdempotencyKey("student-monthly-fee"),
        })))
    },

    async addCategory(input: ChargeCategoryInput) {
        return responseData(await api.post<MutationResponse>("/finance/categories", input))
    },

    async toggleCategory(categoryId: string, isActive: boolean) {
        return responseData(await api.put<MutationResponse>("/finance/categories/" + encodeURIComponent(categoryId) + "/toggle", { is_active: isActive }))
    },

    async addPaymentAccount(input: PaymentAccountInput) {
        return responseData(await api.post<MutationResponse>("/finance/accounts", input))
    },

    async togglePaymentAccount(accountId: string, isActive: boolean) {
        return responseData(await api.put<MutationResponse>("/finance/accounts/" + encodeURIComponent(accountId) + "/toggle", { is_active: isActive }))
    },

    async addFeeSchedule(input: FeeScheduleInput) {
        return responseData(await api.post<MutationResponse>("/finance/fee-schedules", input))
    },

    async updateFeeScheduleEndDate(scheduleId: string, effectiveUntil: string | null) {
        return responseData(await api.patch<MutationResponse>(`/finance/fee-schedules/${encodeURIComponent(scheduleId)}`, { effective_until: effectiveUntil }))
    },

    async archiveFeeSchedule(scheduleId: string) {
        return responseData(await api.post<MutationResponse>(`/finance/fee-schedules/${encodeURIComponent(scheduleId)}/archive`))
    },

    async addStudentFeeAgreement(input: StudentFeeAgreementInput) {
        return responseData(await api.post<MutationResponse>("/finance/student-fee-agreements", input))
    },

    async updateStudentFeeAgreementEndDate(agreementId: string, effectiveUntil: string | null) {
        return responseData(await api.patch<MutationResponse>(`/finance/student-fee-agreements/${encodeURIComponent(agreementId)}`, { effective_until: effectiveUntil }))
    },

    async archiveStudentFeeAgreement(agreementId: string) {
        return responseData(await api.post<MutationResponse>(`/finance/student-fee-agreements/${encodeURIComponent(agreementId)}/archive`))
    },

    async grantPermission(input: FinancePermissionInput) {
        return responseData(await api.post<MutationResponse>("/finance/permissions", input))
    },

    async revokePermission(permissionId: string) {
        return responseData(await api.put<MutationResponse>(`/finance/permissions/${encodeURIComponent(permissionId)}/revoke`))
    },
}

export function studentFinanceId(student?: FinanceStudentBalance | null) {
    return student?.student_id || student?.adm_no || student?.id || ""
}

export function hasFinanceCapability(
    capabilities: FinanceCapabilities | string[] | FinanceCapabilityRow[] | undefined,
    capability: string,
    fallback = false,
) {
    if (!capabilities) return fallback
    if (Array.isArray(capabilities)) {
        return capabilities.some(item => typeof item === "string"
            ? item === capability
            : item.capability === capability)
    }
    const value = capabilities[capability]
    return typeof value === "boolean" ? value : fallback
}

export function allowedFinanceCategoryIds(capabilities: FinanceCapabilities | string[] | FinanceCapabilityRow[] | undefined) {
    if (!capabilities) return []
    if (Array.isArray(capabilities)) {
        return capabilities.flatMap(item => typeof item === "string" || !item.category_id ? [] : [item.category_id])
    }
    return Array.isArray(capabilities.allowed_category_ids) ? capabilities.allowed_category_ids : []
}
export function createIdempotencyKey(prefix: string) {
    const random = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    return `${prefix}:${random}`
}

export function decimalMoney(value: string | number) {
    const amount = Number(value)
    if (!Number.isFinite(amount)) return "0.00"
    return amount.toFixed(2)
}

export function financeErrorMessage(error: unknown, fallback: string) {
    if (typeof error === "object" && error !== null && "response" in error) {
        const response = (error as { response?: { data?: { error?: unknown } } }).response
        const message = response?.data?.error
        if (typeof message === "string" && message.trim()) return message
    }
    return error instanceof Error && error.message ? error.message : fallback
}
