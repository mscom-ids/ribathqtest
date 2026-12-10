import { Request } from 'express';
import { db } from '../../config/db';
import { allocateOldestFirst, moneyToPaise, paiseToMoney } from '../../utils/finance-money';
import { findPermission, listCurrentPermissions, requireFinanceCapability, requireFinanceManager } from './finance.auth';
import { buildFinanceAccessProfile, buildLedgerViewAccessProfile } from './finance.scope';
import { FinanceActor, FinanceError, FinancePermission, isFinanceManager, isFinanceReadRole } from './finance.types';
import { notifyParentsFinanceBatch, notifyParentsFinanceUpdate } from '../../services/parent-push.service';
import {
    hasCampusPeriodsTable,
    listStudentCampusPeriods,
    type StudentCampusPeriod,
} from '../../services/student-campus-periods.service';

function isTruthyFlag(value: unknown) {
    return value === true || String(value || '').trim().toLowerCase() === 'true';
}

function isFalseFlag(value: unknown) {
    return value === false || String(value || '').trim().toLowerCase() === 'false';
}
import {
    boundedLimit,
    capability,
    date,
    idempotencyKey,
    money,
    month,
    optionalDate,
    optionalText,
    optionalUuid,
    paymentMethod,
    requiredText,
    requiredUuid,
    resolvePaymentTenders,
    resolveWrittenFeeReceipt,
    ResolvedPaymentSplit,
    ResolvedPaymentTenders,
    studentScope,
} from './finance.validation';

type Queryable = {
    query: (text: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
};

function currentDate() {
    const timeZone = process.env.INSTITUTION_TIMEZONE || 'Asia/Kolkata';
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date());
    const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day}`;
}

function currentMonth() {
    return `${currentDate().slice(0, 7)}-01`;
}

function monthEndDate(serviceMonth: string) {
    const [y, m] = serviceMonth.slice(0, 7).split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${serviceMonth.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
}

export function evaluateMonthCampusEligibility(
    periods: StudentCampusPeriod[],
    studentStatus: string,
    serviceMonth: string,
): { onCampus: boolean; eligible: boolean; reason: string | null } {
    const normalizedMonth = `${serviceMonth.slice(0, 7)}-01`;
    if (!periods.length) {
        const active = !studentStatus || studentStatus === 'active';
        return {
            onCampus: active,
            eligible: active,
            reason: active ? null : 'Student is currently Alumni',
        };
    }
    const monthEnd = monthEndDate(normalizedMonth);
    const match = periods.find(
        p => p.started_on <= monthEnd && (!p.ended_on || p.ended_on >= normalizedMonth),
    );
    if (!match) {
        const leftBefore = periods.some(p => p.ended_on && p.ended_on < normalizedMonth);
        return {
            onCampus: false,
            eligible: false,
            reason: leftBefore ? 'Off campus (Alumni period)' : 'Prior to admission',
        };
    }
    if (match.skip_start_month_billing && match.started_on.slice(0, 7) === normalizedMonth.slice(0, 7)) {
        return {
            onCampus: false,
            eligible: false,
            reason: 'Return month skipped',
        };
    }
    if (studentStatus && studentStatus !== 'active') {
        return {
            onCampus: true,
            eligible: false,
            reason: 'Student is currently Alumni',
        };
    }
    return { onCampus: true, eligible: true, reason: null };
}

function pgErrorCode(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
}

async function audit(
    client: Queryable,
    actor: FinanceActor,
    input: {
        action: string;
        entityType: string;
        entityId?: string | null;
        studentId?: string | null;
        metadata?: unknown;
    },
) {
    await client.query(
        `INSERT INTO finance_audit_events
            (actor_id, action, entity_type, entity_id, student_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
            actor.staffId,
            input.action,
            input.entityType,
            input.entityId || null,
            input.studentId || null,
            JSON.stringify({ ...(input.metadata as object || {}), ip_address: actor.ipAddress }),
        ],
    );
}

async function activeChargeCategoryIds(permissions?: FinancePermission[]) {
    if (permissions !== undefined) {
        const hasAllCategories = permissions.some(
            permission => permission.capability === 'charge:create' && !permission.category_id,
        );
        if (hasAllCategories) {
            return activeChargeCategoryIds(undefined);
        }
    }
    const grantedIds = permissions === undefined
        ? null
        : [...new Set(
            permissions
                .filter(permission => permission.capability === 'charge:create' && permission.category_id)
                .map(permission => String(permission.category_id)),
        )];
    if (grantedIds?.length === 0) return [];

    const result = await db.query(
        `SELECT id
         FROM charge_categories
         WHERE is_active = true
           ${grantedIds ? 'AND id = ANY($1::uuid[])' : ''}
         ORDER BY name`,
        grantedIds ? [grantedIds] : [],
    );
    return result.rows.map(category => String(category.id));
}

function assignedExpression(actorParameter: string, snapshotAlias = 'snapshot', studentAlias = 's') {
    return `CASE
        WHEN ${snapshotAlias}.id IS NOT NULL THEN
          ${actorParameter}::uuid IN (${snapshotAlias}.hifz_mentor_id, ${snapshotAlias}.school_mentor_id, ${snapshotAlias}.madrasa_mentor_id)
        ELSE
          ${actorParameter}::uuid IN (${studentAlias}.hifz_mentor_id, ${studentAlias}.school_mentor_id, ${studentAlias}.madrasa_mentor_id)
      END`;
}

async function isStudentAssigned(actor: FinanceActor, studentId: string) {
    const assigned = await db.query(
        `SELECT ${assignedExpression('$2')} AS is_assigned
         FROM students s
         LEFT JOIN academic_years ay ON ay.is_current = true
         LEFT JOIN student_year_snapshots snapshot
           ON snapshot.student_id = s.adm_no
          AND snapshot.academic_year_id = ay.id
          AND lower(COALESCE(snapshot.status, 'active')) = 'active'
         WHERE s.adm_no = $1
         LIMIT 1`,
        [studentId, actor.staffId],
    );
    return Boolean(assigned.rows[0]?.is_assigned);
}
export async function financeCapabilities(actor: FinanceActor, providedPermissions?: FinancePermission[]) {
    const permissions = providedPermissions || await listCurrentPermissions(actor);
    const manager = isFinanceManager(actor.role);
    const reader = isFinanceReadRole(actor.role);
    const has = (value: string) => manager || permissions.some(permission => permission.capability === value);
    const canAddCharge = has('charge:create');
    return {
        can_view_overview: reader || permissions.length > 0,
        can_view_dues: reader || permissions.length > 0,
        can_view_transactions: reader || has('payment:collect'),
        can_add_charge: canAddCharge,
        can_collect_payment: has('payment:collect'),
        can_manage_setup: manager,
        allowed_category_ids: manager
            ? await activeChargeCategoryIds()
            : canAddCharge
                ? await activeChargeCategoryIds(permissions)
                : [],
        amount_limit: manager
            ? null
            : permissions
                .filter(permission => permission.capability === 'charge:create' && permission.amount_limit !== null)
                .map(permission => Number(permission.amount_limit)),
    };
}

async function assertStudentExists(client: Queryable, studentId: string) {
    const result = await client.query(
        `SELECT s.adm_no, s.name, COALESCE(p.standard, s.standard) AS standard,
                p.division, s.photo_url, s.status,
                s.admission_date::text AS admission_date,
                s.exit_date::text AS exit_date,
                CASE
                  WHEN COALESCE(s.comprehensive_details->>'leaving_date', '') ~ '^\\d{4}-\\d{2}-\\d{2}$'
                  THEN s.comprehensive_details->>'leaving_date'
                  ELSE NULL
                END AS leaving_date,
                NULLIF(TRIM(COALESCE(s.comprehensive_details->>'reason_for_leaving', '')), '') AS exit_reason,
                COALESCE(NULLIF(TRIM(s.phone_number), ''), NULLIF(TRIM(s.phone), '')) AS phone
         FROM students s
         LEFT JOIN academic_years ay ON ay.is_current = true
         LEFT JOIN academic_student_placements p
           ON p.student_id = s.adm_no
          AND p.academic_year_id = ay.id
          AND p.status = 'active'
         WHERE s.adm_no = $1 LIMIT 1`,
        [studentId],
    );
    if (!result.rows[0]) throw new FinanceError(404, 'Student not found.', 'STUDENT_NOT_FOUND');
    return result.rows[0];
}

async function accountVisibility(actor: FinanceActor, studentId: string) {
    const permissions = await listCurrentPermissions(actor);
    if (!isFinanceReadRole(actor.role) && permissions.length === 0) {
        throw new FinanceError(403, 'You are not authorized to view student finance.', 'FINANCE_FORBIDDEN');
    }

    const profile = buildFinanceAccessProfile(permissions, isFinanceReadRole(actor.role));
    const assigned = profile.fullLedgerAllStudents ? false : await isStudentAssigned(actor, studentId);
    const fullLedgerForStudent = profile.fullLedger && (profile.fullLedgerAllStudents || assigned);
    const chargePermissionsForStudent = permissions.filter(permission =>
        permission.capability === 'charge:create'
        && (permission.student_scope === 'all' || assigned));
    const categoryIds = fullLedgerForStudent
        ? []
        : await activeChargeCategoryIds(chargePermissionsForStudent);
    if (!fullLedgerForStudent && !categoryIds.length) {
        throw new FinanceError(403, 'You are not authorized for this student.', 'STUDENT_SCOPE_FORBIDDEN');
    }

    return {
        permissions,
        fullLedger: fullLedgerForStudent,
        fullLedgerAllStudents: profile.fullLedgerAllStudents,
        isAssigned: assigned,
        categoryIds,
    };
}
export async function getStudentAccount(actor: FinanceActor, studentIdInput: unknown) {
    const studentId = requiredText(studentIdInput, 'Student', 50);
    const [visibility, student] = await Promise.all([
        accountVisibility(actor, studentId),
        assertStudentExists(db, studentId),
    ]);

    const params: any[] = [studentId];
    let categorySql = '';
    if (!visibility.fullLedger) {
        if (!visibility.categoryIds.length) throw new FinanceError(403, 'You are not authorized to view this account.', 'FINANCE_FORBIDDEN');
        params.push(visibility.categoryIds);
        categorySql = `AND o.category_id = ANY($${params.length}::uuid[])`;
    }

    const openItemsPromise = db.query(
        `SELECT o.id,
                o.obligation_type AS type,
                o.category_id,
                c.name AS category_name,
                o.description,
                o.amount,
                o.paid_amount,
                o.balance,
                o.due_date::text AS due_date,
                o.service_month::text AS month,
                o.status,
                o.allocation_priority AS priority
         FROM finance_obligations o
         LEFT JOIN charge_categories c ON c.id = o.category_id
         WHERE o.student_id = $1
           AND o.voided_at IS NULL
           AND o.status IN ('open', 'partial')
           AND o.approval_status = 'approved'
           AND o.balance > 0
           ${categorySql}
         ORDER BY o.due_date NULLS LAST, o.allocation_priority, o.created_at, o.id`,
        params,
    );

    const chargeHistoryPromise = visibility.fullLedger
        ? db.query(
            `SELECT o.id, o.obligation_type AS type, o.category_id, c.name AS category_name,
                    o.description, o.amount, o.paid_amount, o.balance, o.due_date::text AS due_date,
                    o.service_month::text AS month, o.status, o.void_reason, o.created_at
             FROM finance_obligations o
             LEFT JOIN charge_categories c ON c.id = o.category_id
             WHERE o.student_id = $1
             ORDER BY o.created_at DESC, o.id DESC
             LIMIT 500`,
            [studentId],
        )
        : Promise.resolve({ rows: [] });

    const paymentsPromise = visibility.fullLedger
        ? db.query(
            `SELECT p.id, p.amount, p.allocated_amount, p.unapplied_amount, p.refunded_amount,
                    p.method, p.method AS payment_method,
                    p.payment_account_id, pa.account_holder AS account_name,
                    p.receipt_number, p.written_receipt_number, p.fee_receipt_number, p.fee_receipt_book_number,
                    p.notes, p.date::text AS date, p.status, p.allocation_status, p.created_at,
                    COALESCE(
                        (
                            SELECT json_agg(
                                json_build_object(
                                    'id', a.id,
                                    'item_id', a.obligation_id,
                                    'open_item_id', a.obligation_id,
                                    'description', o.description,
                                    'amount', a.amount
                                ) ORDER BY a.created_at, a.id
                            )
                            FROM finance_payment_allocations a
                            JOIN finance_obligations o ON o.id = a.obligation_id
                            WHERE a.payment_id = p.id
                        ),
                        '[]'::json
                    ) AS allocations,
                    COALESCE(
                        (
                            SELECT json_agg(
                                json_build_object(
                                    'id', sp.id,
                                    'method', sp.method,
                                    'payment_account_id', sp.payment_account_id,
                                    'account_name', spa.account_holder,
                                    'amount', sp.amount,
                                    'reference_number', sp.reference_number
                                ) ORDER BY sp.created_at, sp.id
                            )
                            FROM finance_payment_splits sp
                            LEFT JOIN payment_accounts spa ON spa.id = sp.payment_account_id
                            WHERE sp.payment_id = p.id
                        ),
                        '[]'::json
                    ) AS splits
             FROM finance_payments p
             LEFT JOIN payment_accounts pa ON pa.id = p.payment_account_id
             WHERE p.student_id = $1
             ORDER BY p.date DESC, p.created_at DESC
             LIMIT 100`,
            [studentId],
        )
        : Promise.resolve({ rows: [] });

    const refundsPromise = visibility.fullLedger
        ? db.query(
            `SELECT r.id, r.payment_id, r.amount, r.method, r.payment_account_id,
                    pa.account_holder AS account_name, r.reference_number, r.refund_date::text AS refund_date,
                    r.reason, r.created_at, st.name AS refunded_by_name
             FROM finance_credit_refunds r
             LEFT JOIN payment_accounts pa ON pa.id = r.payment_account_id
             LEFT JOIN staff st ON st.id = r.refunded_by
             WHERE r.student_id = $1
             ORDER BY r.refund_date DESC, r.created_at DESC
             LIMIT 100`,
            [studentId],
        ).catch((err: any) => (err?.code === '42P01' ? { rows: [] } : Promise.reject(err)))
        : Promise.resolve({ rows: [] });

    const activeRulePromise = visibility.fullLedger
        ? db.query(
            `WITH schedule AS (
                SELECT fs.*
                FROM finance_fee_schedules fs
                WHERE fs.status = 'active'
                  AND fs.effective_from <= $4::date
                  AND (fs.effective_until IS NULL OR fs.effective_until >= $4::date)
                  AND (
                    fs.scope_type = 'institution'
                    OR (fs.scope_type = 'standard' AND fs.standard = $2)
                    OR (fs.scope_type = 'division' AND fs.standard = $2 AND fs.division = $3)
                  )
                ORDER BY CASE fs.scope_type WHEN 'division' THEN 1 WHEN 'standard' THEN 2 ELSE 3 END,
                         fs.effective_from DESC, fs.created_at DESC
                LIMIT 1
             ), agreement AS (
                SELECT a.*
                FROM finance_student_fee_agreements a
                WHERE a.student_id = $1
                  AND a.status = 'active'
                  AND a.effective_from <= $4::date
                  AND (a.effective_until IS NULL OR a.effective_until >= $4::date)
                ORDER BY a.effective_from DESC, a.created_at DESC
                LIMIT 1
             )
             SELECT COALESCE(a.id::text, s.id::text) AS id,
                    CASE
                      WHEN a.adjustment_type = 'fixed' THEN a.amount
                      WHEN a.adjustment_type = 'discount_amount' THEN GREATEST(COALESCE(s.amount, 0) - a.amount, 0)
                      WHEN a.adjustment_type = 'discount_percent' THEN
                           GREATEST(ROUND(COALESCE(s.amount, 0) * (1 - a.amount / 100), 2), 0)
                      WHEN a.adjustment_type = 'surcharge' THEN COALESCE(s.amount, 0) + a.amount
                      WHEN a.adjustment_type = 'waiver' THEN 0
                      ELSE s.amount
                    END AS amount,
                    CASE WHEN a.id IS NOT NULL THEN 'student agreement' ELSE 'fee schedule' END AS source,
                    COALESCE(a.reason, s.name) AS label,
                    COALESCE(a.effective_from, s.effective_from) AS effective_from,
                    COALESCE(a.effective_until, s.effective_until) AS effective_until
             FROM schedule s
             FULL JOIN agreement a ON true
             LIMIT 1`,
            [studentId, student.standard || null, student.division || null, currentDate()],
        )
        : Promise.resolve({ rows: [] });

    const creditPromise = visibility.fullLedger
        ? db.query(
            `SELECT COALESCE(SUM(unapplied_amount), 0) AS credit
             FROM finance_payments
             WHERE student_id = $1 AND status = 'posted' AND allocation_status = 'strict'`,
            [studentId],
        )
        : Promise.resolve({ rows: [{ credit: '0.00' }] });
    const campusPeriodsPromise = listStudentCampusPeriods(db, studentId).catch(() => []);
    const [openItemsResult, paymentsResult, refundsResult, activeRuleResult, creditResult, chargeHistoryResult, campusPeriods] = await Promise.all([
        openItemsPromise,
        paymentsPromise,
        refundsPromise,
        activeRulePromise,
        creditPromise,
        chargeHistoryPromise,
        campusPeriodsPromise,
    ]);
    const openItems = openItemsResult.rows;
    const outstandingPaise = openItems.reduce(
        (sum, item) => sum + moneyToPaise(item.balance, { allowZero: true, field: 'Balance' }),
        0,
    );
    const today = currentDate();
    const overduePaise = openItems
        .filter(item => item.status === 'overdue' || (item.due_date && String(item.due_date).slice(0, 10) < today))
        .reduce((sum, item) => sum + moneyToPaise(item.balance, { allowZero: true, field: 'Balance' }), 0);
    return {
        student: {
            id: student.adm_no,
            student_id: student.adm_no,
            adm_no: student.adm_no,
            name: student.name,
            standard: student.standard,
            division: student.division,
            photo_url: student.photo_url,
            status: student.status,
            phone: student.phone || null,
            admission_date: student.admission_date || null,
            exit_date: student.exit_date || student.leaving_date || null,
            leaving_date: student.leaving_date || student.exit_date || null,
            exit_reason: student.exit_reason || null,
        },
        summary: {
            total_due: Number(paiseToMoney(outstandingPaise)),
            outstanding: Number(paiseToMoney(outstandingPaise)),
            overdue: Number(paiseToMoney(overduePaise)),
            credit_balance: Number(creditResult.rows[0]?.credit || 0),
            credits: Number(creditResult.rows[0]?.credit || 0),
        },
        open_items: openItems,
        obligation_history: chargeHistoryResult.rows,
        payments: paymentsResult.rows,
        refunds: refundsResult.rows,
        active_fee_rule: activeRuleResult.rows[0] || null,
        campus_periods: campusPeriods,
    };
}

export async function createCharge(actor: FinanceActor, body: any) {
    const studentId = requiredText(body?.student_id, 'Student', 50);
    const categoryId = requiredUuid(body?.category_id, 'Charge category');
    const parsedAmount = money(body?.amount, 'Charge amount');
    const chargeDate = date(body?.date || currentDate(), 'Charge date');
    const dueDate = optionalDate(body?.due_date, 'Due date') || chargeDate;
    const description = optionalText(body?.description, 'Description', 500) || 'Additional charge';
    const key = idempotencyKey(body?.idempotency_key);
    const permission = await requireFinanceCapability(actor, 'charge:create', {
        categoryId,
        studentId,
        amountPaise: parsedAmount.paise,
    });

    const client = await db.getClient();
    let chargeOutcome: { obligation: any; duplicate: boolean } | null = null;
    try {
        await client.query('BEGIN');
        const duplicate = await client.query(
            `SELECT *,
                    obligation_type = 'charge'
                    AND student_id = $2
                    AND category_id = $3::uuid
                    AND description = $4
                    AND amount = $5::numeric
                    AND service_month = date_trunc('month', $6::date)::date
                    AND due_date = $7::date AS same_request
             FROM finance_obligations
             WHERE idempotency_key = $1
             LIMIT 1`,
            [key, studentId, categoryId, description, parsedAmount.value, chargeDate, dueDate],
        );
        if (duplicate.rows[0]) {
            const row = duplicate.rows[0];
            if (!row.same_request) {
                throw new FinanceError(409, 'This idempotency key was already used for different charge details.', 'IDEMPOTENCY_CONFLICT');
            }
            await client.query('COMMIT');
            chargeOutcome = { obligation: row, duplicate: true };
        } else {
            const category = await client.query(
                `SELECT id, name, allocation_priority, requires_approval, allow_staff_entry
                 FROM charge_categories WHERE id = $1 AND is_active = true LIMIT 1`,
                [categoryId],
            );
            if (!category.rows[0]) throw new FinanceError(409, 'Charge category is inactive or unavailable.', 'CATEGORY_INACTIVE');
            if (category.rows[0].requires_approval === true) {
                throw new FinanceError(409, 'This category requires an approval workflow that is not enabled.', 'CATEGORY_APPROVAL_UNAVAILABLE');
            }
            const requiresApproval = false;
            const approvalStatus = 'approved';

            const result = await client.query(
                `INSERT INTO finance_obligations
                    (student_id, obligation_type, category_id, description, amount, paid_amount, balance,
                     service_month, due_date, status, allocation_priority, idempotency_key, created_by,
                     requires_approval, approval_status, approved_at, approved_by)
                 VALUES ($1, 'charge', $2, $3, $4, 0, $4, date_trunc('month', $5::date)::date,
                         $6, 'open', $7, $8, $9::uuid, $10, $11,
                         CASE WHEN $11 = 'pending' THEN NULL ELSE NOW() END,
                         CASE WHEN $11 = 'pending' THEN NULL ELSE $9::uuid END)
                 RETURNING *`,
                [
                    studentId,
                    categoryId,
                    description,
                    parsedAmount.value,
                    chargeDate,
                    dueDate,
                    Number(category.rows[0].allocation_priority ?? 100),
                    key,
                    actor.staffId,
                    requiresApproval,
                    approvalStatus,
                ],
            );
            const obligation = result.rows[0];
            await audit(client, actor, {
                action: 'charge_created',
                entityType: 'obligation',
                entityId: obligation.id,
                studentId,
                metadata: {
                    category_id: categoryId,
                    category_name: category.rows[0].name,
                    amount: parsedAmount.value,
                    permission_id: permission.id,
                },
            });
            await client.query('COMMIT');
            void notifyParentsFinanceUpdate({
                studentId,
                title: 'New Fee Charge Added',
                body: `${description} (₹${parsedAmount.value}).`,
            }).catch(() => {});
            chargeOutcome = { obligation, duplicate: false };
        }
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            throw new FinanceError(409, 'This charge request has already been recorded.', 'IDEMPOTENCY_CONFLICT');
        }
        throw error;
    } finally {
        client.release();
    }

    return { ...chargeOutcome, account: await getStudentAccount(actor, studentId) };
}

function manualAllocation(
    submitted: unknown,
    obligations: Array<{ id: string; balance: string | number }>,
    paymentPaise: number,
    allowUnapplied = false,
) {
    if (!Array.isArray(submitted)) throw new FinanceError(400, 'Choose the due items to allocate this payment.', 'ALLOCATION_REQUIRED');

    const openBalances = new Map(obligations.map(item => [item.id, moneyToPaise(item.balance, { allowZero: true, field: 'Outstanding balance' })]));
    const seen = new Set<string>();
    let allocatedPaise = 0;
    const allocations = submitted.map((item: any) => {
        const obligationId = requiredUuid(item?.item_id || item?.obligation_id, 'Allocation item');
        if (seen.has(obligationId)) throw new FinanceError(400, 'A due item can only be selected once.', 'DUPLICATE_ALLOCATION');
        seen.add(obligationId);
        const balance = openBalances.get(obligationId);
        if (balance === undefined) throw new FinanceError(409, 'One of the selected due items is no longer outstanding. Please review the allocation.', 'ALLOCATION_STALE');
        const amount = money(item?.amount, 'Allocation amount');
        if (amount.paise > balance) throw new FinanceError(400, 'An allocation cannot exceed the outstanding balance of that item.', 'ALLOCATION_EXCEEDS_BALANCE');
        allocatedPaise += amount.paise;
        return { obligation_id: obligationId, amount: amount.value, amountPaise: amount.paise };
    });
    if (allocatedPaise > paymentPaise) {
        throw new FinanceError(400, 'Allocated amount cannot exceed payment received.', 'ALLOCATION_TOTAL_MISMATCH');
    }
    if (!allowUnapplied && allocatedPaise !== paymentPaise) {
        throw new FinanceError(400, 'Allocate the full payment amount before recording it.', 'ALLOCATION_TOTAL_MISMATCH');
    }
    const unappliedPaise = paymentPaise - allocatedPaise;
    return {
        allocations,
        allocated: paiseToMoney(allocatedPaise),
        unapplied: paiseToMoney(unappliedPaise),
        allocatedPaise,
        unappliedPaise,
    };
}

async function validatePaymentTenders(client: Queryable, tenders: ResolvedPaymentTenders) {
    const pairs = tenders.isSplit
        ? tenders.splits.filter(s => Boolean(s.payment_account_id)).map(s => ({ method: s.method, accountId: s.payment_account_id! }))
        : tenders.paymentAccountId
            ? [{ method: tenders.method, accountId: tenders.paymentAccountId }]
            : [];
    if (!pairs.length) return;

    const accountIds = Array.from(new Set(pairs.map(p => p.accountId)));
    const accountsRes = await client.query(
        `SELECT id, account_type, account_holder FROM payment_accounts WHERE id = ANY($1::uuid[]) AND is_active = true`,
        [accountIds],
    );
    const byId = new Map(accountsRes.rows.map(row => [String(row.id), row]));
    for (const pair of pairs) {
        const account = byId.get(pair.accountId);
        if (!account) {
            throw new FinanceError(409, 'Selected receiving account is inactive or unavailable.', 'PAYMENT_ACCOUNT_INACTIVE');
        }
        if (String(account.account_type).toLowerCase() !== pair.method) {
            throw new FinanceError(400, `Receiving account "${account.account_holder}" does not match method "${pair.method}".`, 'PAYMENT_ACCOUNT_METHOD_MISMATCH');
        }
    }
}

async function fetchPaymentSplits(client: Queryable, paymentId: string) {
    const res = await client.query(
        `SELECT sp.id, sp.method, sp.payment_account_id, pa.account_holder AS account_name,
                sp.amount, sp.reference_number
         FROM finance_payment_splits sp
         LEFT JOIN payment_accounts pa ON pa.id = sp.payment_account_id
         WHERE sp.payment_id = $1
         ORDER BY sp.created_at, sp.id`,
        [paymentId],
    );
    return res.rows;
}

async function insertPaymentSplits(client: Queryable, paymentId: string, splits: ResolvedPaymentSplit[]) {
    if (!splits.length) return [];
    for (const split of splits) {
        await client.query(
            `INSERT INTO finance_payment_splits (payment_id, method, payment_account_id, amount, reference_number)
             VALUES ($1, $2, $3, $4, $5)`,
            [paymentId, split.method, split.payment_account_id, split.amount, split.reference_number],
        );
    }
    return fetchPaymentSplits(client, paymentId);
}

async function splitsMatchPayment(client: Queryable, paymentId: string, expected: ResolvedPaymentSplit[]) {
    const existing = await fetchPaymentSplits(client, paymentId);
    if (existing.length !== expected.length) return { matched: false, rows: existing };
    const matched = expected.every((split, index) => {
        const row = existing[index];
        return (
            String(row.method) === split.method &&
            (row.payment_account_id ? String(row.payment_account_id) : null) === split.payment_account_id &&
            paiseToMoney(moneyToPaise(row.amount, { field: 'Split amount' })) === split.amount &&
            (row.reference_number ? String(row.reference_number) : null) === split.reference_number
        );
    });
    return { matched, rows: existing };
}

export async function recordPayment(actor: FinanceActor, body: any) {
    const studentId = requiredText(body?.student_id, 'Student', 50);
    const parsedAmount = money(body?.amount, 'Payment amount');
    const tenders = resolvePaymentTenders(body, parsedAmount.paise);
    const receiptNumber = optionalText(
        body?.receipt_number ||
            body?.reference_number ||
            (Array.isArray(body?.splits) && body.splits.length === 1 ? body.splits[0]?.reference_number : undefined),
        'Receipt number',
        120,
    );
    const feeReceipt = resolveWrittenFeeReceipt(body);
    const paymentDate = body?.date ? date(body.date, 'Payment date') : currentDate();
    const notes = optionalText(body?.notes, 'Notes', 1000);
    const key = idempotencyKey(body?.idempotency_key);
    const allowUnapplied = isTruthyFlag(body?.allow_unapplied) || isTruthyFlag(body?.allow_advance);
    await requireFinanceCapability(actor, 'payment:collect', { studentId, amountPaise: parsedAmount.paise });

    const client = await db.getClient();
    let paymentOutcome: { payment: any; duplicate: boolean } | null = null;
    try {
        await client.query('BEGIN');
        const duplicate = await client.query(
            `SELECT *,
                    date::text AS date,
                    student_id = $2
                    AND amount = $3::numeric
                    AND method = $4
                    AND payment_account_id IS NOT DISTINCT FROM $5::uuid
                    AND ($6::text IS NULL OR receipt_number IS NOT DISTINCT FROM $6::text)
                    AND date = $7::date
                    AND notes IS NOT DISTINCT FROM $8::text
                    AND written_receipt_number IS NOT DISTINCT FROM $9::text
                    AND fee_receipt_number IS NOT DISTINCT FROM $10::bigint AS same_request
             FROM finance_payments
             WHERE idempotency_key = $1
             LIMIT 1`,
            [
                key,
                studentId,
                parsedAmount.value,
                tenders.method,
                tenders.paymentAccountId,
                receiptNumber,
                paymentDate,
                notes,
                feeReceipt.writtenReceiptNumber,
                feeReceipt.feeReceiptNumber,
            ],
        );
        if (duplicate.rows[0]) {
            const row = duplicate.rows[0];
            let sameRequest = Boolean(row.same_request);
            let existingSplits: any[] = [];
            if (sameRequest && tenders.isSplit) {
                const cmp = await splitsMatchPayment(client, row.id, tenders.splits);
                sameRequest = cmp.matched;
                existingSplits = cmp.rows;
            }
            if (!sameRequest) {
                throw new FinanceError(409, 'This idempotency key was already used for different payment details.', 'IDEMPOTENCY_CONFLICT');
            }
            await client.query('COMMIT');
            paymentOutcome = { payment: { ...row, splits: existingSplits }, duplicate: true };
        } else {
            await assertStudentExists(client, studentId);
            await validatePaymentTenders(client, tenders);

            const obligations = await client.query(
                `SELECT id, balance, due_date, allocation_priority
                 FROM finance_obligations
                 WHERE student_id = $1
                   AND voided_at IS NULL
                   AND status IN ('open', 'partial')
                   AND approval_status = 'approved'
                   AND balance > 0
                 ORDER BY due_date NULLS LAST, allocation_priority, created_at, id
                 FOR UPDATE`,
                [studentId],
            );
            const allocation = body?.allocations === undefined || body?.allocations === null
                ? allocateOldestFirst(obligations.rows, parsedAmount.paise)
                : manualAllocation(body.allocations, obligations.rows, parsedAmount.paise, allowUnapplied);

            const paymentResult = await client.query(
                `INSERT INTO finance_payments
                    (student_id, amount, allocated_amount, unapplied_amount, allocation_status,
                     method, payment_account_id, receipt_number, written_receipt_number,
                     fee_receipt_number, fee_receipt_book_number,
                     date, notes, status, idempotency_key, recorded_by)
                 VALUES ($1, $2, $3, $4,
                         'strict',
                         $5, $6, $7, $8, $9, $10, $11, $12, 'posted', $13, $14)
                 RETURNING *, date::text AS date`,
                [
                    studentId,
                    parsedAmount.value,
                    allocation.allocated,
                    allocation.unapplied,
                    tenders.method,
                    tenders.paymentAccountId,
                    receiptNumber,
                    feeReceipt.writtenReceiptNumber,
                    feeReceipt.feeReceiptNumber,
                    feeReceipt.feeReceiptBookNumber,
                    paymentDate,
                    notes,
                    key,
                    actor.staffId,
                ],
            );
            const payment = paymentResult.rows[0];
            const splitRows = await insertPaymentSplits(client, payment.id, tenders.splits);

            for (const item of allocation.allocations) {
                await client.query(
                    `INSERT INTO finance_payment_allocations (payment_id, obligation_id, amount)
                     VALUES ($1, $2, $3)`,
                    [payment.id, item.obligation_id, item.amount],
                );
                await client.query(
                    `UPDATE finance_obligations
                     SET paid_amount = paid_amount + $2::numeric,
                         balance = balance - $2::numeric,
                         status = CASE
                             WHEN balance - $2::numeric = 0 THEN 'paid'
                             ELSE 'partial'
                         END
                     WHERE id = $1`,
                    [item.obligation_id, item.amount],
                );
            }

            const finalReceipt = payment.receipt_number || receiptNumber;
            await audit(client, actor, {
                action: 'payment_recorded',
                entityType: 'payment',
                entityId: payment.id,
                studentId,
                metadata: {
                    amount: parsedAmount.value,
                    method: tenders.method,
                    payment_account_id: tenders.paymentAccountId,
                    receipt_number: finalReceipt,
                    written_receipt_number: feeReceipt.writtenReceiptNumber,
                    fee_receipt_number: feeReceipt.feeReceiptNumber,
                    fee_receipt_book_number: feeReceipt.feeReceiptBookNumber,
                    splits: tenders.splits.map(s => ({
                        method: s.method,
                        payment_account_id: s.payment_account_id,
                        amount: s.amount,
                        reference_number: s.reference_number,
                    })),
                    allocated_amount: allocation.allocated,
                    unapplied_amount: allocation.unapplied,
                    allocations: allocation.allocations.map(item => ({ obligation_id: item.obligation_id, amount: item.amount })),
                },
            });
            await client.query('COMMIT');
            void notifyParentsFinanceUpdate({
                studentId,
                title: 'Payment Received',
                body: `₹${parsedAmount.value} recorded via ${tenders.method.toUpperCase()}${finalReceipt ? ` (Receipt ${finalReceipt})` : ''}${feeReceipt.feeReceiptNumber ? ` · Fee Receipt #${feeReceipt.feeReceiptNumber} · Book #${feeReceipt.feeReceiptBookNumber}` : ''}.`,
            }).catch(() => {});
            paymentOutcome = { payment: { ...payment, splits: splitRows }, duplicate: false };
        }
    } catch (error: any) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            if (String(error?.constraint || '').includes('receipt')) {
                throw new FinanceError(409, 'This receipt number is already used by another active payment.', 'RECEIPT_NUMBER_EXISTS');
            }
            throw new FinanceError(409, 'This payment request has already been recorded.', 'IDEMPOTENCY_CONFLICT');
        }
        throw error;
    } finally {
        client.release();
    }

    return { ...paymentOutcome, account: await getStudentAccount(actor, studentId) };
}

export async function voidObligation(actor: FinanceActor, obligationIdInput: unknown, body: any) {
    requireFinanceManager(actor);
    const obligationId = requiredUuid(obligationIdInput, 'Obligation');
    const reason = requiredText(body?.reason, 'Void reason', 500);
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const current = await client.query(
            `SELECT * FROM finance_obligations WHERE id = $1 FOR UPDATE`,
            [obligationId],
        );
        const obligation = current.rows[0];
        if (!obligation) throw new FinanceError(404, 'Finance obligation not found.', 'OBLIGATION_NOT_FOUND');
        if (obligation.status === 'void') {
            await client.query('COMMIT');
            return { obligation, duplicate: true };
        }
        if (obligation.obligation_type === 'monthly_fee') {
            throw new FinanceError(409, 'Published monthly fees cannot be voided individually.', 'MONTHLY_FEE_VOID_FORBIDDEN');
        }
        if (moneyToPaise(obligation.paid_amount, { allowZero: true, field: 'Paid amount' }) !== 0) {
            throw new FinanceError(409, 'A paid or partially paid item cannot be voided. Reverse its payments first.', 'OBLIGATION_HAS_PAYMENTS');
        }
        const allocations = await client.query(
            `SELECT 1
             FROM finance_payment_allocations a
             JOIN finance_payments p ON p.id = a.payment_id
             WHERE a.obligation_id = $1
               AND p.status = 'posted'
               AND p.allocation_status = 'strict'
             LIMIT 1`,
            [obligationId],
        );
        if (allocations.rows[0]) {
            throw new FinanceError(409, 'An allocated item cannot be voided. Reverse its payments first.', 'OBLIGATION_HAS_ALLOCATIONS');
        }
        const updated = await client.query(
            `UPDATE finance_obligations
             SET status = 'void', voided_at = NOW(), voided_by = $2, void_reason = $3
             WHERE id = $1
             RETURNING *`,
            [obligationId, actor.staffId, reason],
        );
        await audit(client, actor, {
            action: 'obligation_voided',
            entityType: 'obligation',
            entityId: obligationId,
            studentId: obligation.student_id,
            metadata: { reason, previous_status: obligation.status, amount: obligation.amount },
        });
        await client.query('COMMIT');
        void notifyParentsFinanceUpdate({
            studentId: obligation.student_id,
            title: 'Fee Item Removed',
            body: `${obligation.description} (₹${obligation.amount}) was removed from pending dues.`,
        }).catch(() => {});
        return { obligation: updated.rows[0], duplicate: false };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

export async function reversePayment(actor: FinanceActor, paymentIdInput: unknown, body: any) {
    requireFinanceManager(actor);
    const paymentId = requiredUuid(paymentIdInput, 'Payment');
    const reason = requiredText(body?.reason, 'Reversal reason', 500);
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const current = await client.query(
            `SELECT * FROM finance_payments WHERE id = $1 FOR UPDATE`,
            [paymentId],
        );
        const payment = current.rows[0];
        if (!payment) throw new FinanceError(404, 'Payment not found.', 'PAYMENT_NOT_FOUND');
        if (payment.allocation_status === 'legacy_snapshot') {
            throw new FinanceError(409, 'This imported payment has no allocation history and cannot be reversed here.', 'LEGACY_PAYMENT_REVERSAL_FORBIDDEN');
        }
        if (moneyToPaise(payment.refunded_amount || 0, { allowZero: true, field: 'Refunded amount' }) > 0) {
            throw new FinanceError(409, 'A payment with recorded credit refunds cannot be reversed.', 'PAYMENT_HAS_REFUNDS');
        }
        if (payment.status === 'reversed') {
            await client.query('COMMIT');
            return { payment, duplicate: true };
        }

        const allocations = await client.query(
            `SELECT a.id, a.obligation_id, a.amount, o.student_id, o.paid_amount, o.balance, o.status
             FROM finance_payment_allocations a
             JOIN finance_obligations o ON o.id = a.obligation_id
             WHERE a.payment_id = $1
             ORDER BY a.created_at, a.id
             FOR UPDATE OF o`,
            [paymentId],
        );
        for (const allocation of allocations.rows) {
            const result = await client.query(
                `UPDATE finance_obligations
                 SET paid_amount = paid_amount - $2::numeric,
                     balance = balance + $2::numeric,
                     status = CASE
                         WHEN paid_amount - $2::numeric = 0 THEN 'open'
                         ELSE 'partial'
                     END
                 WHERE id = $1
                   AND status IN ('paid', 'partial')
                   AND paid_amount >= $2::numeric
                 RETURNING id`,
                [allocation.obligation_id, allocation.amount],
            );
            if (!result.rows[0]) {
                throw new FinanceError(409, 'Payment allocations no longer match the obligation balances.', 'PAYMENT_REVERSAL_CONFLICT');
            }
        }

        const reversed = await client.query(
            `UPDATE finance_payments
             SET status = 'reversed', reversed_at = NOW(), reversed_by = $2, reversal_reason = $3
             WHERE id = $1 AND status = 'posted'
             RETURNING *`,
            [paymentId, actor.staffId, reason],
        );
        if (!reversed.rows[0]) throw new FinanceError(409, 'Payment could not be reversed.', 'PAYMENT_REVERSAL_CONFLICT');
        await audit(client, actor, {
            action: 'payment_reversed',
            entityType: 'payment',
            entityId: paymentId,
            studentId: payment.student_id,
            metadata: {
                reason,
                amount: payment.amount,
                allocated_amount: payment.allocated_amount,
                unapplied_amount: payment.unapplied_amount,
                restored_obligation_ids: allocations.rows.map(row => row.obligation_id),
            },
        });
        await client.query('COMMIT');
        void notifyParentsFinanceUpdate({
            studentId: payment.student_id,
            title: 'Payment Reversed',
            body: `Payment of ₹${payment.amount} was reversed (${reason}).`,
        }).catch(() => {});
        return { payment: reversed.rows[0], duplicate: false };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

// Ledger rows are immutable. An edit is an atomic, audited replacement rather
// than an UPDATE that would erase the original financial evidence.
export async function replaceCharge(actor: FinanceActor, obligationIdInput: unknown, body: any) {
    requireFinanceManager(actor);
    const obligationId = requiredUuid(obligationIdInput, 'Charge');
    const reason = requiredText(body?.reason, 'Edit reason', 500);
    const amount = money(body?.amount, 'Charge amount');
    const description = requiredText(body?.description, 'Description', 500);
    const chargeDate = date(body?.date, 'Charge date');
    const dueDate = optionalDate(body?.due_date, 'Due date') || chargeDate;
    const categoryId = requiredUuid(body?.category_id, 'Charge category');
    const key = idempotencyKey(body?.idempotency_key);
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const duplicate = await client.query(
            `SELECT *,
                    student_id IS NOT NULL
                    AND category_id = $2::uuid
                    AND description = $3
                    AND amount = $4::numeric
                    AND service_month = date_trunc('month', $5::date)::date
                    AND due_date = $6::date AS same_request
             FROM finance_obligations
             WHERE idempotency_key = $1
             LIMIT 1`,
            [key, categoryId, description, amount.value, chargeDate, dueDate],
        );
        if (duplicate.rows[0]) {
            if (!duplicate.rows[0].same_request) {
                throw new FinanceError(409, 'This edit idempotency key was already used for different details.', 'IDEMPOTENCY_CONFLICT');
            }
            await client.query('COMMIT');
            return { obligation: duplicate.rows[0], original_id: obligationId, duplicate: true };
        }

        const original = (await client.query('SELECT * FROM finance_obligations WHERE id = $1 FOR UPDATE', [obligationId])).rows[0];
        if (!original || original.obligation_type !== 'charge') throw new FinanceError(404, 'Editable charge not found.', 'CHARGE_NOT_FOUND');
        if (original.status === 'void') throw new FinanceError(409, 'This charge was already removed.', 'CHARGE_VOID');
        if (moneyToPaise(original.paid_amount, { allowZero: true, field: 'Paid amount' }) !== 0) {
            throw new FinanceError(409, 'Reverse payments allocated to this charge before editing it.', 'CHARGE_HAS_PAYMENTS');
        }
        const category = (await client.query(
            'SELECT id, allocation_priority, requires_approval FROM charge_categories WHERE id = $1 AND is_active = true',
            [categoryId],
        )).rows[0];
        if (!category || category.requires_approval) throw new FinanceError(409, 'Choose an active charge category that does not require approval.', 'CATEGORY_UNAVAILABLE');
        await client.query(
            `UPDATE finance_obligations SET status = 'void', voided_at = NOW(), voided_by = $2, void_reason = $3 WHERE id = $1`,
            [obligationId, actor.staffId, `Replaced: ${reason}`],
        );
        const replacement = (await client.query(
            `INSERT INTO finance_obligations
                (student_id, obligation_type, category_id, description, amount, paid_amount, balance,
                 service_month, due_date, status, allocation_priority, idempotency_key, created_by,
                 requires_approval, approval_status, approved_at, approved_by)
             VALUES ($1, 'charge', $2, $3, $4, 0, $4, date_trunc('month', $5::date)::date,
                     $6, 'open', $7, $8, $9, false, 'approved', NOW(), $9::uuid)
             RETURNING *`,
            [original.student_id, categoryId, description, amount.value, chargeDate, dueDate,
                Number(category.allocation_priority ?? 100), key, actor.staffId],
        )).rows[0];
        await audit(client, actor, {
            action: 'charge_replaced', entityType: 'obligation', entityId: replacement.id, studentId: original.student_id,
            metadata: { original_id: obligationId, reason, old_amount: original.amount, new_amount: amount.value },
        });
        await client.query('COMMIT');
        void notifyParentsFinanceUpdate({
            studentId: original.student_id,
            title: 'Fee Charge Updated',
            body: `${description} updated to ₹${amount.value}.`,
        }).catch(() => {});
        return { obligation: replacement, original_id: obligationId, duplicate: false };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            throw new FinanceError(409, 'This charge edit request was already applied.', 'IDEMPOTENCY_CONFLICT');
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function correctPublishedMonthlyFee(actor: FinanceActor, obligationIdInput: unknown, body: any) {
    requireFinanceManager(actor);
    const obligationId = requiredUuid(obligationIdInput, 'Monthly due');
    const reason = requiredText(body?.reason, 'Correction reason', 500);
    const amount = money(body?.amount, 'Corrected monthly fee', true);
    const key = idempotencyKey(body?.idempotency_key);
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const duplicate = await client.query(
            `SELECT *,
                    obligation_type = 'monthly_fee'
                    AND amount = $2::numeric AS same_request
             FROM finance_obligations
             WHERE idempotency_key = $1
             LIMIT 1`,
            [key, amount.value],
        );
        if (duplicate.rows[0]) {
            if (!duplicate.rows[0].same_request) {
                throw new FinanceError(409, 'This correction idempotency key was already used for a different amount.', 'IDEMPOTENCY_CONFLICT');
            }
            await client.query('COMMIT');
            return { obligation: duplicate.rows[0], original_id: obligationId, duplicate: true };
        }

        const original = (await client.query('SELECT * FROM finance_obligations WHERE id = $1 FOR UPDATE', [obligationId])).rows[0];
        if (!original || original.obligation_type !== 'monthly_fee') {
            throw new FinanceError(404, 'Published monthly due not found.', 'MONTHLY_DUE_NOT_FOUND');
        }
        if (original.status === 'void') throw new FinanceError(409, 'This monthly due was already corrected.', 'MONTHLY_DUE_VOID');
        if (moneyToPaise(original.paid_amount, { allowZero: true, field: 'Paid amount' }) !== 0) {
            throw new FinanceError(409, 'Reverse payments allocated to this due before correcting it.', 'MONTHLY_DUE_HAS_PAYMENTS');
        }
        await client.query(
            `UPDATE finance_obligations SET status = 'void', voided_at = NOW(), voided_by = $2,
                void_reason = $3 WHERE id = $1`,
            [obligationId, actor.staffId, `Published fee corrected: ${reason}`],
        );
        const replacement = (await client.query(
            `INSERT INTO finance_obligations
                (student_id, obligation_type, category_id, description, amount, paid_amount, balance,
                 service_month, due_date, status, allocation_priority, fee_schedule_id, fee_agreement_id,
                 billing_run_id, idempotency_key, created_by, requires_approval, approval_status,
                 approved_at, approved_by)
             VALUES ($1, 'monthly_fee', $2, $3, $4, 0, $4, $5, $6,
                     CASE WHEN $4::numeric = 0 THEN 'paid' ELSE 'open' END, $7, $8, $9,
                     $10, $11, $12, false, 'approved', NOW(), $12::uuid)
             RETURNING *`,
            [original.student_id, original.category_id, original.description, amount.value,
                original.service_month, original.due_date, original.allocation_priority,
                original.fee_schedule_id, original.fee_agreement_id, original.billing_run_id,
                key, actor.staffId],
        )).rows[0];
        await audit(client, actor, {
            action: 'published_monthly_fee_corrected', entityType: 'obligation', entityId: replacement.id,
            studentId: original.student_id,
            metadata: { original_id: obligationId, reason, original_amount: original.amount,
                corrected_amount: amount.value, service_month: original.service_month },
        });
        await client.query('COMMIT');
        void notifyParentsFinanceUpdate({
            studentId: original.student_id,
            title: 'Monthly Fee Updated',
            body: `${original.description} adjusted to ₹${amount.value}.`,
        }).catch(() => {});
        return { obligation: replacement, original_id: obligationId, duplicate: false };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            throw new FinanceError(409, 'This monthly fee correction was already applied.', 'IDEMPOTENCY_CONFLICT');
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function replacePayment(actor: FinanceActor, paymentIdInput: unknown, body: any) {
    requireFinanceManager(actor);
    const paymentId = requiredUuid(paymentIdInput, 'Payment');
    const reason = requiredText(body?.reason, 'Edit reason', 500);
    const amount = money(body?.amount, 'Payment amount');
    const tenders = resolvePaymentTenders(body, amount.paise);
    const receipt = optionalText(body?.receipt_number, 'Receipt number', 120);
    const feeReceipt = resolveWrittenFeeReceipt(body);
    const paymentDate = date(body?.date, 'Payment date');
    const notes = optionalText(body?.notes, 'Notes', 1000);
    const key = idempotencyKey(body?.idempotency_key);
    const allowUnapplied = isTruthyFlag(body?.allow_unapplied) || isTruthyFlag(body?.allow_advance);
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const duplicate = await client.query(
            `SELECT *,
                    amount = $2::numeric
                    AND method = $3
                    AND payment_account_id IS NOT DISTINCT FROM $4::uuid
                    AND date = $5::date
                    AND ($6::boolean = false OR written_receipt_number IS NOT DISTINCT FROM $7::text)
                    AND ($6::boolean = false OR fee_receipt_number IS NOT DISTINCT FROM $8::bigint) AS same_request
             FROM finance_payments
             WHERE idempotency_key = $1
             LIMIT 1`,
            [
                key,
                amount.value,
                tenders.method,
                tenders.paymentAccountId,
                paymentDate,
                feeReceipt.provided,
                feeReceipt.writtenReceiptNumber,
                feeReceipt.feeReceiptNumber,
            ],
        );
        if (duplicate.rows[0]) {
            const dupRow = duplicate.rows[0];
            let sameRequest = Boolean(dupRow.same_request);
            let existingSplits: any[] = [];
            if (sameRequest && tenders.isSplit) {
                const cmp = await splitsMatchPayment(client, dupRow.id, tenders.splits);
                sameRequest = cmp.matched;
                existingSplits = cmp.rows;
            }
            if (!sameRequest) {
                throw new FinanceError(409, 'This edit idempotency key was already used for different payment details.', 'IDEMPOTENCY_CONFLICT');
            }
            await client.query('COMMIT');
            return { payment: { ...dupRow, splits: existingSplits }, original_id: paymentId, duplicate: true };
        }

        const original = (await client.query('SELECT * FROM finance_payments WHERE id = $1 FOR UPDATE', [paymentId])).rows[0];
        if (!original) throw new FinanceError(404, 'Payment not found.', 'PAYMENT_NOT_FOUND');
        if (original.status !== 'posted' || original.allocation_status !== 'strict') {
            throw new FinanceError(409, 'Only posted payments with allocation history can be edited.', 'PAYMENT_NOT_EDITABLE');
        }
        if (moneyToPaise(original.refunded_amount || 0, { allowZero: true, field: 'Refunded amount' }) > 0) {
            throw new FinanceError(409, 'Payments with recorded credit refunds cannot be replaced.', 'PAYMENT_HAS_REFUNDS');
        }
        await validatePaymentTenders(client, tenders);
        const oldAllocations = (await client.query(
            `SELECT a.obligation_id, a.amount FROM finance_payment_allocations a
             JOIN finance_obligations o ON o.id = a.obligation_id
             WHERE a.payment_id = $1 ORDER BY a.created_at, a.id FOR UPDATE OF o`, [paymentId],
        )).rows;
        for (const allocation of oldAllocations) {
            const result = await client.query(
                `UPDATE finance_obligations SET paid_amount = paid_amount - $2::numeric,
                    balance = balance + $2::numeric,
                    status = CASE WHEN paid_amount - $2::numeric = 0 THEN 'open' ELSE 'partial' END
                 WHERE id = $1 AND status IN ('paid', 'partial') AND paid_amount >= $2::numeric RETURNING id`,
                [allocation.obligation_id, allocation.amount],
            );
            if (!result.rows[0]) throw new FinanceError(409, 'Payment allocations changed. Refresh and retry.', 'PAYMENT_REVERSAL_CONFLICT');
        }
        await client.query(
            `UPDATE finance_payments SET status = 'reversed', reversed_at = NOW(), reversed_by = $2,
                reversal_reason = $3 WHERE id = $1`, [paymentId, actor.staffId, `Replaced: ${reason}`],
        );
        const obligations = (await client.query(
            `SELECT id, balance FROM finance_obligations WHERE student_id = $1 AND voided_at IS NULL
               AND status IN ('open', 'partial') AND approval_status = 'approved' AND balance > 0
             ORDER BY due_date NULLS LAST, allocation_priority, created_at, id FOR UPDATE`,
            [original.student_id],
        )).rows;
        const allocation = manualAllocation(body?.allocations, obligations, amount.paise, allowUnapplied);
        const effectiveReceipt = receipt ?? original.receipt_number ?? null;
        const effectiveWrittenReceipt = feeReceipt.provided
            ? feeReceipt.writtenReceiptNumber
            : (original.written_receipt_number ?? null);
        const effectiveFeeReceiptNo = feeReceipt.provided
            ? feeReceipt.feeReceiptNumber
            : (original.fee_receipt_number ?? null);
        const effectiveFeeReceiptBookNo = feeReceipt.provided
            ? feeReceipt.feeReceiptBookNumber
            : (original.fee_receipt_book_number ?? null);
        const replacement = (await client.query(
            `INSERT INTO finance_payments
                (student_id, amount, allocated_amount, unapplied_amount, allocation_status,
                 method, payment_account_id, receipt_number, written_receipt_number,
                 fee_receipt_number, fee_receipt_book_number,
                 date, notes, status, idempotency_key, recorded_by)
             VALUES ($1, $2, $3, $4, 'strict', $5, $6, $7, $8, $9, $10, $11, $12, 'posted', $13, $14) RETURNING *, date::text AS date`,
            [
                original.student_id,
                amount.value,
                allocation.allocated,
                allocation.unapplied,
                tenders.method,
                tenders.paymentAccountId,
                effectiveReceipt,
                effectiveWrittenReceipt,
                effectiveFeeReceiptNo,
                effectiveFeeReceiptBookNo,
                paymentDate,
                notes,
                key,
                actor.staffId,
            ],
        )).rows[0];
        const splitRows = await insertPaymentSplits(client, replacement.id, tenders.splits);
        for (const item of allocation.allocations) {
            await client.query('INSERT INTO finance_payment_allocations (payment_id, obligation_id, amount) VALUES ($1, $2, $3)',
                [replacement.id, item.obligation_id, item.amount]);
            await client.query(
                `UPDATE finance_obligations SET paid_amount = paid_amount + $2::numeric,
                    balance = balance - $2::numeric,
                    status = CASE WHEN balance - $2::numeric = 0 THEN 'paid' ELSE 'partial' END WHERE id = $1`,
                [item.obligation_id, item.amount],
            );
        }
        await audit(client, actor, {
            action: 'payment_replaced', entityType: 'payment', entityId: replacement.id, studentId: original.student_id,
            metadata: { original_id: paymentId, reason, old_amount: original.amount, new_amount: amount.value,
                allocated_amount: allocation.allocated, unapplied_amount: allocation.unapplied,
                method: tenders.method, payment_account_id: tenders.paymentAccountId,
                written_receipt_number: effectiveWrittenReceipt,
                fee_receipt_number: effectiveFeeReceiptNo,
                fee_receipt_book_number: effectiveFeeReceiptBookNo,
                splits: tenders.splits.map(s => ({
                    method: s.method,
                    payment_account_id: s.payment_account_id,
                    amount: s.amount,
                    reference_number: s.reference_number,
                })),
                allocations: allocation.allocations.map(item => ({ obligation_id: item.obligation_id, amount: item.amount })) },
        });
        await client.query('COMMIT');
        void notifyParentsFinanceUpdate({
            studentId: original.student_id,
            title: 'Payment Receipt Updated',
            body: `Payment adjusted to ₹${amount.value}.`,
        }).catch(() => {});
        return { payment: { ...replacement, splits: splitRows }, original_id: paymentId, duplicate: false };
    } catch (error: any) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            if (String(error?.constraint || '').includes('receipt')) {
                throw new FinanceError(409, 'This receipt number is already used by another active payment.', 'RECEIPT_NUMBER_EXISTS');
            }
            throw new FinanceError(409, 'This payment edit request was already applied.', 'IDEMPOTENCY_CONFLICT');
        }
        throw error;
    } finally {
        client.release();
    }
}
export async function addOpeningBalances(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const asOfDate = date(body?.as_of_date, 'Opening balance date');
    const key = idempotencyKey(body?.idempotency_key);
    if (!Array.isArray(body?.entries) || body.entries.length < 1 || body.entries.length > 500) {
        throw new FinanceError(400, 'Opening balances require between 1 and 500 entries.', 'VALIDATION_ERROR');
    }

    const parsedEntries = body.entries.map((entry: any, index: number) => ({
        studentId: requiredText(entry?.student_id, `Student ${index + 1}`, 50),
        amount: money(entry?.amount, `Amount ${index + 1}`).value,
        serviceMonth: entry?.month ? month(entry.month) : `${asOfDate.slice(0, 7)}-01`,
        categoryId: optionalUuid(entry?.category_id, `Category ${index + 1}`),
        description: optionalText(entry?.description, `Description ${index + 1}`, 500) || 'Opening balance',
        entryKey: `${key}:${String(index + 1).padStart(3, '0')}`,
    }));

    const client = await db.getClient();
    const created: any[] = [];
    try {
        await client.query('BEGIN');
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('finance-opening:' || $1::text))`, [key]);

        const uniqueStudentIds = Array.from(new Set(parsedEntries.map((e: any) => e.studentId)));
        const validStudents = await client.query(
            `SELECT adm_no FROM students WHERE adm_no = ANY($1::text[])`,
            [uniqueStudentIds],
        );
        const validStudentSet = new Set(validStudents.rows.map((r: any) => String(r.adm_no)));
        for (const sid of uniqueStudentIds) {
            if (!validStudentSet.has(String(sid))) {
                throw new FinanceError(404, `Student ${sid} not found.`, 'STUDENT_NOT_FOUND');
            }
        }

        const uniqueCategoryIds = Array.from(new Set(parsedEntries.map((e: any) => e.categoryId).filter(Boolean)));
        if (uniqueCategoryIds.length) {
            const validCategories = await client.query(
                `SELECT id FROM charge_categories WHERE id = ANY($1::uuid[]) AND is_active = true`,
                [uniqueCategoryIds],
            );
            if (validCategories.rows.length !== uniqueCategoryIds.length) {
                throw new FinanceError(409, 'One or more opening-balance categories are inactive or unavailable.', 'CATEGORY_INACTIVE');
            }
        }

        for (const entry of parsedEntries) {
            const duplicate = await client.query(
                `SELECT *,
                        student_id = $2
                        AND amount = $3::numeric
                        AND service_month = $4::date
                        AND due_date = $5::date
                        AND category_id IS NOT DISTINCT FROM $6::uuid
                        AND description = $7 AS same_request
                 FROM finance_obligations
                 WHERE idempotency_key = $1
                 FOR UPDATE`,
                [entry.entryKey, entry.studentId, entry.amount, entry.serviceMonth, asOfDate, entry.categoryId, entry.description],
            );
            if (duplicate.rows[0]) {
                if (!duplicate.rows[0].same_request) {
                    throw new FinanceError(409, 'This opening-balance key was already used for different details.', 'IDEMPOTENCY_CONFLICT');
                }
                continue;
            }
            const result = await client.query(
                `INSERT INTO finance_obligations
                    (student_id, obligation_type, category_id, description, amount, paid_amount, balance,
                     service_month, due_date, status, allocation_priority, legacy_source, idempotency_key, created_by,
                     requires_approval, approval_status, approved_at, approved_by)
                 VALUES ($1, 'opening_balance', $2, $3, $4, 0, $4, $5, $6, 'open', 10,
                         'opening_balance_import', $7, $8, false, 'approved', NOW(), $8)
                 ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
                 RETURNING *`,
                [
                    entry.studentId,
                    entry.categoryId,
                    entry.description,
                    entry.amount,
                    entry.serviceMonth,
                    asOfDate,
                    entry.entryKey,
                    actor.staffId,
                ],
            );
            if (result.rows[0]) {
                created.push(result.rows[0]);
                await audit(client, actor, {
                    action: 'opening_balance_created',
                    entityType: 'obligation',
                    entityId: result.rows[0].id,
                    studentId: entry.studentId,
                    metadata: { amount: entry.amount, as_of_date: asOfDate, batch_key: key },
                });
            }
        }
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }

    if (created.length) {
        void notifyParentsFinanceBatch(
            created.map(row => ({
                studentId: String(row.student_id),
                title: 'Opening Balance Added',
                body: `${row.description || 'Opening balance'} (₹${row.amount}).`,
            })),
        ).catch(() => {});
    }
    return {
        created_count: created.length,
        skipped_count: parsedEntries.length - created.length,
        ...(parsedEntries.length === 1
            ? { account: await getStudentAccount(actor, parsedEntries[0].studentId) }
            : {}),
    };
}

async function resolveStudentMonthlyFeeRule(
    client: Queryable,
    studentId: string,
    serviceMonth: string,
) {
    const student = await assertStudentExists(client, studentId);
    const scheduleRes = await client.query(
        `SELECT fs.id, fs.name, fs.amount, fs.effective_from
         FROM finance_fee_schedules fs
         WHERE fs.status = 'active'
           AND (
             fs.scope_type = 'institution'
             OR (fs.scope_type = 'standard' AND fs.standard = $2)
             OR (fs.scope_type = 'division' AND fs.standard = $2 AND fs.division = $3)
           )
         ORDER BY CASE WHEN fs.effective_from <= $1::date AND (fs.effective_until IS NULL OR fs.effective_until >= $1::date) THEN 0 ELSE 1 END,
                  CASE fs.scope_type WHEN 'division' THEN 1 WHEN 'standard' THEN 2 ELSE 3 END,
                  ABS(fs.effective_from - $1::date) ASC,
                  fs.effective_from ASC,
                  fs.created_at DESC,
                  fs.id
         LIMIT 1`,
        [serviceMonth, student.standard || null, student.division || null],
    );
    const schedule = scheduleRes.rows[0] || null;
    const agreementRes = await client.query(
        `SELECT a.id, a.adjustment_type, a.amount, a.reason
         FROM finance_student_fee_agreements a
         WHERE a.student_id = $1
           AND a.status = 'active'
           AND a.effective_from <= $2::date
           AND (a.effective_until IS NULL OR a.effective_until >= $2::date)
         ORDER BY a.effective_from DESC, a.created_at DESC, a.id
         LIMIT 1`,
        [studentId, serviceMonth],
    );
    const agreement = agreementRes.rows[0] || null;

    const basePaise = schedule ? moneyToPaise(schedule.amount || 0, { allowZero: true, field: 'Base monthly fee' }) : 0;
    let suggestedPaise = basePaise;
    let sourceLabel = schedule?.name || 'Base monthly fee';

    if (agreement) {
        const adjPaise = moneyToPaise(agreement.amount || 0, { allowZero: true, field: 'Agreement amount' });
        switch (agreement.adjustment_type) {
            case 'fixed':
                suggestedPaise = adjPaise;
                break;
            case 'discount_amount':
                suggestedPaise = Math.max(basePaise - adjPaise, 0);
                break;
            case 'discount_percent': {
                const discountPaise = Math.round((basePaise * adjPaise) / 10_000);
                suggestedPaise = Math.max(basePaise - discountPaise, 0);
                break;
            }
            case 'surcharge':
                suggestedPaise = basePaise + adjPaise;
                break;
            case 'waiver':
                suggestedPaise = 0;
                break;
        }
        sourceLabel = `${sourceLabel} (${agreement.adjustment_type.replaceAll('_', ' ')})`;
    }

    const existingRes = await client.query(
        `SELECT id, amount, paid_amount, balance, status, description, due_date, void_reason
         FROM finance_obligations
         WHERE student_id = $1
           AND service_month = $2::date
           AND obligation_type = 'monthly_fee'
           AND status <> 'void'
         ORDER BY created_at DESC
         LIMIT 1`,
        [studentId, serviceMonth],
    );
    const campusPeriods = await listStudentCampusPeriods(client, studentId).catch(() => []);
    const campusEligibility = evaluateMonthCampusEligibility(campusPeriods, String(student.status || 'active'), serviceMonth);

    return {
        student,
        schedule,
        agreement,
        baseAmount: paiseToMoney(basePaise),
        suggestedAmount: paiseToMoney(suggestedPaise),
        sourceLabel,
        existingObligation: existingRes.rows[0] || null,
        campusEligible: campusEligibility.eligible,
        onCampus: campusEligibility.onCampus,
        campusReason: campusEligibility.reason,
    };
}

export async function getStudentMonthlyFeeQuote(
    actor: FinanceActor,
    studentIdInput: unknown,
    monthInput: unknown,
) {
    requireFinanceManager(actor);
    const studentId = requiredText(studentIdInput, 'Student', 50);
    const serviceMonth = month(monthInput);
    const rule = await resolveStudentMonthlyFeeRule(db, studentId, serviceMonth);
    return {
        student_id: studentId,
        month: serviceMonth.slice(0, 7),
        service_month: serviceMonth,
        due_date: `${serviceMonth.slice(0, 7)}-10`,
        base_amount: rule.baseAmount,
        suggested_amount: rule.suggestedAmount,
        source_label: rule.sourceLabel,
        fee_schedule_id: rule.schedule?.id || null,
        fee_agreement_id: rule.agreement?.id || null,
        existing_obligation: rule.existingObligation,
        campus_eligible: rule.campusEligible,
        on_campus: rule.onCampus,
        campus_reason: rule.campusReason,
    };
}

export async function createStudentMonthlyFee(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const studentId = requiredText(body?.student_id, 'Student', 50);
    const serviceMonth = month(body?.month);
    const dueDate = optionalDate(body?.due_date, 'Due date') || `${serviceMonth.slice(0, 7)}-10`;
    const key = idempotencyKey(body?.idempotency_key);

    const monthLabel = new Intl.DateTimeFormat('en-US', {
        timeZone: 'UTC',
        month: 'long',
        year: 'numeric',
    }).format(new Date(`${serviceMonth}T00:00:00Z`));
    const defaultDescription = `Monthly fee - ${monthLabel}`;
    const customDescription = optionalText(body?.description, 'Description', 500);
    const description = customDescription || defaultDescription;

    const hasExplicitAmount = body?.amount !== undefined && body?.amount !== null && String(body.amount).trim() !== '';
    const client = await db.getClient();
    let monthlyOutcome: { obligation: any; duplicate: boolean } | null = null;
    try {
        await client.query('BEGIN');
        const duplicate = await client.query(
            `SELECT *,
                    obligation_type = 'monthly_fee'
                    AND student_id = $2
                    AND service_month = $3::date
                    AND description = $4
                    AND due_date = $5::date
                    AND ($6::numeric IS NULL OR amount = $6::numeric) AS same_request
             FROM finance_obligations
             WHERE idempotency_key = $1
             LIMIT 1`,
            [key, studentId, serviceMonth, description, dueDate, hasExplicitAmount ? money(body.amount, 'Monthly fee amount', true).value : null],
        );
        if (duplicate.rows[0]) {
            const row = duplicate.rows[0];
            if (!row.same_request) {
                throw new FinanceError(409, 'This idempotency key was already used for different monthly fee details.', 'IDEMPOTENCY_CONFLICT');
            }
            await client.query('COMMIT');
            monthlyOutcome = { obligation: row, duplicate: true };
        } else {
            const rule = await resolveStudentMonthlyFeeRule(client, studentId, serviceMonth);
            if (!rule.campusEligible) {
                if (rule.student.status !== 'active') {
                    throw new FinanceError(
                        409,
                        'Alumni are not billed monthly fees. Use Add Charge or Opening Balance for Alumni pending dues.',
                        'STUDENT_INACTIVE',
                    );
                }
                if (!isTruthyFlag(body?.allow_off_campus)) {
                    throw new FinanceError(
                        409,
                        `${rule.student.name} cannot be billed for ${monthLabel}: ${rule.campusReason || 'not on campus this month'}.`,
                        'MONTH_NOT_ELIGIBLE',
                    );
                }
            }
            if (rule.existingObligation) {
                throw new FinanceError(
                    409,
                    `${rule.student.name} already has a monthly fee for ${monthLabel}. Edit or discount it in their student account instead.`,
                    'MONTHLY_FEE_EXISTS',
                );
            }

            const parsedAmount = hasExplicitAmount
                ? money(body.amount, 'Monthly fee amount', true)
                : money(rule.suggestedAmount, 'Monthly fee amount', true);

            const initialStatus = parsedAmount.paise === 0 ? 'paid' : 'open';
            const inserted = await client.query(
                `INSERT INTO finance_obligations
                    (student_id, obligation_type, description, amount, paid_amount, balance,
                     service_month, due_date, status, allocation_priority,
                     fee_schedule_id, fee_agreement_id, idempotency_key,
                     created_by, requires_approval, approval_status, approved_at, approved_by)
                 VALUES ($1, 'monthly_fee', $2, $3, 0, $3, $4::date, $5::date,
                         $6, 10, $7, $8, $9, $10::uuid, false, 'approved', NOW(), $10::uuid)
                 RETURNING *`,
                [
                    studentId,
                    description,
                    parsedAmount.value,
                    serviceMonth,
                    dueDate,
                    initialStatus,
                    rule.schedule?.id || null,
                    rule.agreement?.id || null,
                    key,
                    actor.staffId,
                ],
            );
            const obligation = inserted.rows[0];
            await audit(client, actor, {
                action: 'student_monthly_fee_created',
                entityType: 'obligation',
                entityId: obligation.id,
                studentId,
                metadata: {
                    service_month: serviceMonth,
                    due_date: dueDate,
                    amount: parsedAmount.value,
                },
            });
            await client.query('COMMIT');
            void notifyParentsFinanceUpdate({
                studentId,
                title: 'Monthly Fee Added',
                body: `${description} (₹${parsedAmount.value}).`,
            }).catch(() => {});
            monthlyOutcome = { obligation, duplicate: false };
        }
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            throw new FinanceError(409, `A monthly fee for ${monthLabel} already exists for this student.`, 'MONTHLY_FEE_EXISTS');
        }
        throw error;
    } finally {
        client.release();
    }

    return { ...monthlyOutcome, account: await getStudentAccount(actor, studentId) };
}

export async function grantPermissions(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const staffId = requiredUuid(body?.staff_id, 'Staff');
    const scope = studentScope(body?.student_scope || body?.scope_type);
    const limit = body?.amount_limit ?? body?.max_amount;
    const amountLimit = limit === undefined || limit === null || String(limit).trim() === ''
        ? null
        : money(limit, 'Amount limit').value;
    const validFrom = optionalDate(body?.valid_from, 'Valid from') || currentDate();
    const validUntil = optionalDate(body?.valid_until, 'Valid until');
    if (validFrom && validUntil && validFrom > validUntil) {
        throw new FinanceError(400, 'Valid until cannot be earlier than valid from.', 'VALIDATION_ERROR');
    }

    const requested = new Set<string>();
    if (body?.capability) requested.add(capability(body.capability));
    if (body?.can_add_charge) requested.add('charge:create');
    if (body?.can_collect_payment) requested.add('payment:collect');
    if (!requested.size) throw new FinanceError(400, 'At least one permission capability is required.', 'VALIDATION_ERROR');

    const requestedCategoryIds: Array<string | null> = Array.isArray(body?.category_ids) && body.category_ids.length
        ? Array.from(new Set(body.category_ids.map((id: unknown) => requiredUuid(id, 'Category'))))
        : [optionalUuid(body?.category_id, 'Category')];

    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const staff = await client.query('SELECT id, name, role FROM staff WHERE id = $1 AND is_active = true LIMIT 1', [staffId]);
        if (!staff.rows[0]) throw new FinanceError(404, 'Active staff member not found.', 'STAFF_NOT_FOUND');
        const created: any[] = [];
        for (const item of requested) {
            const categoryList = item === 'charge:create' ? requestedCategoryIds : [null];
            for (const categoryId of categoryList) {
                const existing = await client.query(
                    `SELECT id FROM finance_staff_permissions
                     WHERE staff_id = $1 AND capability = $2
                       AND category_id IS NOT DISTINCT FROM $3::uuid
                       AND revoked_at IS NULL
                     FOR UPDATE`,
                    [staffId, item, categoryId],
                );
                if (existing.rows[0]) {
                    throw new FinanceError(409, 'An active matching permission already exists.', 'PERMISSION_EXISTS');
                }
                const result = await client.query(
                    `INSERT INTO finance_staff_permissions
                        (staff_id, capability, category_id, student_scope, amount_limit,
                         valid_from, valid_until, granted_by)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                     RETURNING *`,
                    [staffId, item, categoryId, scope, amountLimit, validFrom, validUntil, actor.staffId],
                );
                created.push(result.rows[0]);
                await audit(client, actor, {
                    action: 'permission_granted',
                    entityType: 'staff_permission',
                    entityId: result.rows[0].id,
                    metadata: {
                        staff_id: staffId,
                        capability: item,
                        category_id: categoryId,
                        student_scope: scope,
                        amount_limit: amountLimit,
                    },
                });
            }
        }
        await client.query('COMMIT');
        return { permissions: created };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            throw new FinanceError(409, 'An active matching permission already exists.', 'PERMISSION_EXISTS');
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function revokePermission(actor: FinanceActor, permissionIdInput: unknown) {
    requireFinanceManager(actor);
    const permissionId = requiredUuid(permissionIdInput, 'Permission');
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const current = await client.query(
            `SELECT * FROM finance_staff_permissions WHERE id = $1 FOR UPDATE`,
            [permissionId],
        );
        if (!current.rows[0]) throw new FinanceError(404, 'Permission not found.', 'PERMISSION_NOT_FOUND');
        if (current.rows[0].revoked_at) {
            await client.query('COMMIT');
            return { permission: current.rows[0], duplicate: true };
        }
        const updated = await client.query(
            `UPDATE finance_staff_permissions
             SET revoked_at = NOW()
             WHERE id = $1 AND revoked_at IS NULL
             RETURNING *`,
            [permissionId],
        );
        await audit(client, actor, {
            action: 'permission_revoked',
            entityType: 'staff_permission',
            entityId: permissionId,
            metadata: { previous: current.rows[0] },
        });
        await client.query('COMMIT');
        return { permission: updated.rows[0], duplicate: false };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

export async function createFeeSchedule(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const name = requiredText(body?.label || body?.name, 'Schedule name', 160);
    const parsedAmount = money(body?.amount, 'Monthly fee', true);
    const effectiveFrom = date(body?.effective_from, 'Effective from');
    const effectiveUntil = optionalDate(body?.effective_until, 'Effective until');
    if (effectiveUntil && effectiveUntil < effectiveFrom) {
        throw new FinanceError(400, 'Effective until cannot be earlier than effective from.', 'VALIDATION_ERROR');
    }
    if (effectiveFrom.slice(8, 10) !== '01' || (effectiveUntil && effectiveUntil.slice(8, 10) !== '01')) {
        throw new FinanceError(400, 'Fee schedules must start and end on the first day of a month.', 'VALIDATION_ERROR');
    }
    const rawScope = String(body?.scope_type || 'institution').trim().toLowerCase();
    const scopeType = rawScope === 'all' ? 'institution' : rawScope;
    if (!['institution', 'standard', 'division'].includes(scopeType)) {
        throw new FinanceError(400, 'Schedule scope must be institution, standard, or division.', 'VALIDATION_ERROR');
    }
    const scopeValue = optionalText(body?.scope_value, 'Scope value', 100);
    const standard = scopeType === 'institution'
        ? null
        : optionalText(body?.standard || (scopeType === 'standard' ? scopeValue : null), 'Standard', 100);
    const division = scopeType === 'division'
        ? optionalText(body?.division || scopeValue, 'Division', 100)
        : null;
    if (scopeType === 'standard' && !standard) throw new FinanceError(400, 'Standard is required for a standard fee schedule.', 'VALIDATION_ERROR');
    if (scopeType === 'division' && (!standard || !division)) {
        throw new FinanceError(400, 'Standard and division are required for a division fee schedule.', 'VALIDATION_ERROR');
    }
    const notes = optionalText(body?.notes, 'Notes', 1000);

    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const result = await client.query(
            `INSERT INTO finance_fee_schedules
                (name, scope_type, standard, division, amount, effective_from, effective_until,
                 status, notes, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9)
             RETURNING *`,
            [name, scopeType, standard, division, parsedAmount.value, effectiveFrom, effectiveUntil, notes, actor.staffId],
        );
        await audit(client, actor, {
            action: 'fee_schedule_created',
            entityType: 'fee_schedule',
            entityId: result.rows[0].id,
            metadata: result.rows[0],
        });
        await client.query('COMMIT');
        return { schedule: result.rows[0] };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            throw new FinanceError(409, 'A fee schedule already starts on this month for the selected scope.', 'FEE_SCHEDULE_VERSION_EXISTS');
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function updateFeeScheduleEndDate(actor: FinanceActor, idInput: unknown, body: any) {
    requireFinanceManager(actor);
    const scheduleId = requiredUuid(idInput, 'Fee schedule');
    const effectiveUntil = optionalDate(body?.effective_until, 'Effective until');
    if (effectiveUntil && effectiveUntil.slice(8, 10) !== '01') {
        throw new FinanceError(400, 'End month must be the first day of a month.', 'VALIDATION_ERROR');
    }

    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const existing = (await client.query(`SELECT * FROM finance_fee_schedules WHERE id = $1 FOR UPDATE`, [scheduleId])).rows[0];
        if (!existing) throw new FinanceError(404, 'Fee schedule not found.', 'SCHEDULE_NOT_FOUND');
        if (existing.status === 'archived') throw new FinanceError(409, 'Archived fee schedules cannot be edited.', 'SCHEDULE_ARCHIVED');
        const startDate = String(existing.effective_from).slice(0, 10);
        if (effectiveUntil && effectiveUntil < startDate) {
            throw new FinanceError(400, 'End month cannot be earlier than start month.', 'VALIDATION_ERROR');
        }
        const updated = (await client.query(
            `UPDATE finance_fee_schedules SET effective_until = $2 WHERE id = $1 RETURNING *`,
            [scheduleId, effectiveUntil],
        )).rows[0];
        await audit(client, actor, {
            action: 'fee_schedule_end_updated',
            entityType: 'fee_schedule',
            entityId: scheduleId,
            metadata: { previous_until: existing.effective_until, effective_until: effectiveUntil },
        });
        await client.query('COMMIT');
        return { schedule: updated };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

export async function archiveFeeSchedule(actor: FinanceActor, idInput: unknown) {
    requireFinanceManager(actor);
    const scheduleId = requiredUuid(idInput, 'Fee schedule');
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const existing = (await client.query(`SELECT * FROM finance_fee_schedules WHERE id = $1 FOR UPDATE`, [scheduleId])).rows[0];
        if (!existing) throw new FinanceError(404, 'Fee schedule not found.', 'SCHEDULE_NOT_FOUND');
        if (existing.status === 'archived') {
            await client.query('COMMIT');
            return { schedule: existing, duplicate: true };
        }
        const updated = (await client.query(
            `UPDATE finance_fee_schedules
             SET status = 'archived', archived_at = NOW(), archived_by = $2
             WHERE id = $1 AND archived_at IS NULL
             RETURNING *`,
            [scheduleId, actor.staffId],
        )).rows[0];
        await audit(client, actor, {
            action: 'fee_schedule_archived',
            entityType: 'fee_schedule',
            entityId: scheduleId,
            metadata: existing,
        });
        await client.query('COMMIT');
        return { schedule: updated, duplicate: false };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

export async function createStudentFeeAgreement(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const studentId = requiredText(body?.student_id, 'Student', 50);
    const parsedAmount = money(body?.amount, 'Agreement amount', true);
    const effectiveFrom = date(body?.effective_from, 'Effective from');
    const effectiveUntil = optionalDate(body?.effective_until, 'Effective until');
    if (effectiveUntil && effectiveUntil < effectiveFrom) {
        throw new FinanceError(400, 'Effective until cannot be earlier than effective from.', 'VALIDATION_ERROR');
    }
    const adjustmentType = String(body?.adjustment_type || 'fixed').trim().toLowerCase();
    if (!['fixed', 'discount_amount', 'discount_percent', 'surcharge', 'waiver'].includes(adjustmentType)) {
        throw new FinanceError(400, 'Unsupported agreement adjustment type.', 'VALIDATION_ERROR');
    }
    if (adjustmentType === 'discount_percent' && parsedAmount.paise > 10_000) {
        throw new FinanceError(400, 'Discount percent cannot exceed 100.', 'VALIDATION_ERROR');
    }
    if (adjustmentType === 'waiver' && parsedAmount.paise !== 0) {
        throw new FinanceError(400, 'A waiver amount must be zero.', 'VALIDATION_ERROR');
    }
    if (effectiveFrom.slice(8, 10) !== '01' || (effectiveUntil && effectiveUntil.slice(8, 10) !== '01')) {
        throw new FinanceError(400, 'Student fee agreements must start and end on the first day of a month.', 'VALIDATION_ERROR');
    }
    const reason = requiredText(body?.reason, 'Agreement reason', 500);
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        await assertStudentExists(client, studentId);
        const result = await client.query(
            `INSERT INTO finance_student_fee_agreements
                (student_id, adjustment_type, amount, effective_from, effective_until,
                 reason, status, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)
             RETURNING *`,
            [studentId, adjustmentType, parsedAmount.value, effectiveFrom, effectiveUntil, reason, actor.staffId],
        );
        await audit(client, actor, {
            action: 'student_fee_agreement_created',
            entityType: 'student_fee_agreement',
            entityId: result.rows[0].id,
            studentId,
            metadata: result.rows[0],
        });
        await client.query('COMMIT');
        return { agreement: result.rows[0] };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            throw new FinanceError(409, 'A student fee agreement already starts on this month.', 'FEE_AGREEMENT_VERSION_EXISTS');
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function updateStudentFeeAgreementEndDate(actor: FinanceActor, idInput: unknown, body: any) {
    requireFinanceManager(actor);
    const agreementId = requiredUuid(idInput, 'Fee agreement');
    const effectiveUntil = optionalDate(body?.effective_until, 'Effective until');
    if (effectiveUntil && effectiveUntil.slice(8, 10) !== '01') {
        throw new FinanceError(400, 'End month must be the first day of a month.', 'VALIDATION_ERROR');
    }

    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const existing = (await client.query(`SELECT * FROM finance_student_fee_agreements WHERE id = $1 FOR UPDATE`, [agreementId])).rows[0];
        if (!existing) throw new FinanceError(404, 'Fee agreement not found.', 'AGREEMENT_NOT_FOUND');
        if (existing.status === 'archived') throw new FinanceError(409, 'Archived fee agreements cannot be edited.', 'AGREEMENT_ARCHIVED');
        const startDate = String(existing.effective_from).slice(0, 10);
        if (effectiveUntil && effectiveUntil < startDate) {
            throw new FinanceError(400, 'End month cannot be earlier than start month.', 'VALIDATION_ERROR');
        }
        const updated = (await client.query(
            `UPDATE finance_student_fee_agreements SET effective_until = $2 WHERE id = $1 RETURNING *`,
            [agreementId, effectiveUntil],
        )).rows[0];
        await audit(client, actor, {
            action: 'student_fee_agreement_end_updated',
            entityType: 'student_fee_agreement',
            entityId: agreementId,
            studentId: existing.student_id,
            metadata: { previous_until: existing.effective_until, effective_until: effectiveUntil },
        });
        await client.query('COMMIT');
        return { agreement: updated };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

export async function archiveStudentFeeAgreement(actor: FinanceActor, idInput: unknown) {
    requireFinanceManager(actor);
    const agreementId = requiredUuid(idInput, 'Fee agreement');
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const existing = (await client.query(`SELECT * FROM finance_student_fee_agreements WHERE id = $1 FOR UPDATE`, [agreementId])).rows[0];
        if (!existing) throw new FinanceError(404, 'Fee agreement not found.', 'AGREEMENT_NOT_FOUND');
        if (existing.status === 'archived') {
            await client.query('COMMIT');
            return { agreement: existing, duplicate: true };
        }
        const updated = (await client.query(
            `UPDATE finance_student_fee_agreements
             SET status = 'archived', archived_at = NOW(), archived_by = $2
             WHERE id = $1 AND archived_at IS NULL
             RETURNING *`,
            [agreementId, actor.staffId],
        )).rows[0];
        await audit(client, actor, {
            action: 'student_fee_agreement_archived',
            entityType: 'student_fee_agreement',
            entityId: agreementId,
            studentId: existing.student_id,
            metadata: existing,
        });
        await client.query('COMMIT');
        return { agreement: updated, duplicate: false };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

export async function workspace(actor: FinanceActor, query: any) {
    const serviceMonth = query?.month ? month(query.month) : currentMonth();
    const search = String(query?.search || '').trim().slice(0, 100);
    const status = String(query?.status || '').trim().toLowerCase();
    const rawAlumniStatus = String(query?.alumni_status || '').trim().toLowerCase();
    const alumniStatusFilter = ['completed', 'dropout', 'stopped', 'higher_education'].includes(rawAlumniStatus)
        ? rawAlumniStatus
        : null;
    const standardFilter = String(query?.standard || '').trim().slice(0, 100);
    const limit = boundedLimit(query?.limit, 60, 1000);
    const hasCampusPeriods = await hasCampusPeriodsTable(db).catch(() => false);
    const permissions = await listCurrentPermissions(actor);
    if (!isFinanceReadRole(actor.role) && permissions.length === 0) {
        throw new FinanceError(403, 'No finance access has been assigned to you.', 'FINANCE_FORBIDDEN');
    }

    const capabilities = await financeCapabilities(actor, permissions);
    const profile = buildFinanceAccessProfile(permissions, isFinanceReadRole(actor.role));
    const activeCategoryIds = new Set<string>(capabilities.allowed_category_ids);
    const categoryIdsForScope = (studentScopeValue: FinancePermission['student_scope']) => {
        const scoped = permissions.filter(
            permission => permission.capability === 'charge:create' && permission.student_scope === studentScopeValue,
        );
        if (scoped.some(permission => !permission.category_id)) {
            return [...activeCategoryIds];
        }
        return [
            ...new Set(
                scoped
                    .filter(permission => permission.category_id && activeCategoryIds.has(String(permission.category_id)))
                    .map(permission => String(permission.category_id)),
            ),
        ];
    };
    const allCategoryIds = profile.allStudentChargeAccess ? categoryIdsForScope('all') : [];
    const assignedCategoryIds = profile.assignedStudentChargeAccess ? categoryIdsForScope('assigned') : [];
    const isAlumniQuery = status === 'inactive_due'
        || status === 'alumni'
        || status === 'alumni_due'
        || status === 'alumni_clear'
        || status === 'alumni_credit';
    const baseAccessParams = [
        actor.staffId,
        serviceMonth,
        `%${search}%`,
        limit,
        allCategoryIds,
        assignedCategoryIds,
        profile.fullLedger,
        profile.fullLedgerAllStudents,
        currentDate(),
        standardFilter || null,
    ];
    const accessParams = isAlumniQuery ? [...baseAccessParams, alumniStatusFilter] : baseAccessParams;
    const studentStateSql = status === 'inactive_due'
        ? `AND sa.status <> 'active' AND ($11::text IS NULL OR sa.status = $11::text) AND (COALESCE(ob.outstanding, 0) > 0 OR COALESCE(ps.credit_balance, 0) > 0)`
        : status === 'alumni_due'
            ? `AND sa.status <> 'active' AND ($11::text IS NULL OR sa.status = $11::text) AND COALESCE(ob.outstanding, 0) > 0`
            : status === 'alumni_clear'
                ? `AND sa.status <> 'active' AND ($11::text IS NULL OR sa.status = $11::text) AND COALESCE(ob.outstanding, 0) = 0`
                : status === 'alumni_credit'
                    ? `AND sa.status <> 'active' AND ($11::text IS NULL OR sa.status = $11::text) AND COALESCE(ps.credit_balance, 0) > 0`
                    : status === 'alumni'
                        ? `AND sa.status <> 'active' AND ($11::text IS NULL OR sa.status = $11::text)`
                        : status === 'all'
                            ? `AND (sa.status = 'active' OR COALESCE(ob.outstanding, 0) > 0 OR COALESCE(ps.credit_balance, 0) > 0)`
                            : `AND sa.status = 'active'`;

    const statusSql = status === 'overdue'
        ? `AND COALESCE(ob.overdue, 0) > 0`
        : status === 'pending'
            ? `AND COALESCE(ob.outstanding, 0) > 0`
            : status === 'credit'
                ? `AND COALESCE(ps.credit_balance, 0) > 0`
                : status === 'clear'
                    ? `AND COALESCE(ob.outstanding, 0) = 0`
                    : '';

    const standardSql = `AND ($10::text IS NULL OR COALESCE(sa.standard, sa.legacy_standard) = $10::text)`;

    const studentAccessCte = `
        SELECT s.adm_no, s.name, s.standard AS legacy_standard, s.photo_url, s.status,
               s.exit_date::text AS exit_date,
               ${hasCampusPeriods ? 'cp.started_on::text AS latest_campus_start, cp.ended_on::text AS latest_campus_end' : 'NULL::text AS latest_campus_start, NULL::text AS latest_campus_end'},
               COALESCE(NULLIF(TRIM(s.phone_number), ''), NULLIF(TRIM(s.phone), '')) AS phone,
               placement.standard, placement.division,
               ${assignedExpression('$1')} AS is_assigned
        FROM students s
        LEFT JOIN academic_years ay ON ay.is_current = true
        LEFT JOIN academic_student_placements placement
          ON placement.student_id = s.adm_no
         AND placement.academic_year_id = ay.id
         AND placement.status = 'active'
        LEFT JOIN student_year_snapshots snapshot
          ON snapshot.student_id = s.adm_no
         AND snapshot.academic_year_id = ay.id
         AND lower(COALESCE(snapshot.status, 'active')) = 'active'
        ${hasCampusPeriods ? `LEFT JOIN LATERAL (
            SELECT p_cp.started_on, p_cp.ended_on
            FROM student_campus_periods p_cp
            WHERE p_cp.student_id = s.adm_no
            ORDER BY COALESCE(p_cp.ended_on, '9999-12-31'::date) DESC, p_cp.started_on DESC, p_cp.created_at DESC
            LIMIT 1
        ) cp ON true` : ''}`;
    const obligationVisibility = `(
        ($7::boolean AND ($8::boolean OR sa.is_assigned))
        OR o.category_id = ANY($5::uuid[])
        OR (sa.is_assigned AND o.category_id = ANY($6::uuid[]))
    )`;
    const studentVisibility = `(
        ($7::boolean AND ($8::boolean OR sa.is_assigned))
        OR cardinality($5::uuid[]) > 0
        OR (sa.is_assigned AND cardinality($6::uuid[]) > 0)
    )`;
    const summaryAccessParams = [
        actor.staffId,
        serviceMonth,
        allCategoryIds,
        assignedCategoryIds,
        profile.fullLedger,
        profile.fullLedgerAllStudents,
        currentDate(),
    ];
    const summaryObligationVisibility = `(
        ($5::boolean AND ($6::boolean OR sa.is_assigned))
        OR o.category_id = ANY($3::uuid[])
        OR (sa.is_assigned AND o.category_id = ANY($4::uuid[]))
    )`;

    const summaryOnly = isTruthyFlag(query?.summaryOnly);
    const includeSetup = !summaryOnly && !isFalseFlag(query?.includeSetup);

    const studentsPromise = summaryOnly ? Promise.resolve({ rows: [] }) : db.query(
        `WITH student_access AS (${studentAccessCte}),
         visible_obligations AS (
            SELECT o.*, sa.status AS student_status
            FROM finance_obligations o
            JOIN student_access sa ON sa.adm_no = o.student_id
            WHERE o.voided_at IS NULL
              AND o.approval_status = 'approved'
              AND ${obligationVisibility}
         ), balances AS (
            SELECT student_id,
                   SUM(balance) FILTER (WHERE balance > 0) AS outstanding,
                   SUM(balance) FILTER (WHERE balance > 0 AND due_date < $9::date) AS overdue,
                   SUM(balance) FILTER (WHERE balance > 0 AND service_month = $2::date) AS current_month_due
            FROM visible_obligations
            GROUP BY student_id
         ), payment_stats AS (
            SELECT p.student_id,
                   MAX(p.created_at) AS last_payment_at,
                   COALESCE(SUM(p.unapplied_amount) FILTER (
                       WHERE p.status = 'posted' AND p.allocation_status = 'strict'
                   ), 0) AS credit_balance
            FROM finance_payments p
            JOIN student_access sa ON sa.adm_no = p.student_id
            WHERE p.status = 'posted'
              AND $7::boolean AND ($8::boolean OR sa.is_assigned)
            GROUP BY p.student_id
         )
         SELECT sa.adm_no AS id, sa.adm_no AS student_id, sa.adm_no,
                sa.name, COALESCE(sa.standard, sa.legacy_standard) AS standard,
                sa.division, sa.photo_url, sa.phone, sa.status AS enrollment_status,
                COALESCE(sa.exit_date, sa.latest_campus_end) AS exit_date,
                sa.latest_campus_start,
                sa.latest_campus_end,
                COALESCE(ob.outstanding, 0) AS total_due,
                COALESCE(ob.outstanding, 0) AS outstanding,
                COALESCE(ob.overdue, 0) AS overdue,
                COALESCE(ob.current_month_due, 0) AS current_month_due,
                COALESCE(ps.credit_balance, 0) AS credit_balance,
                CASE WHEN COALESCE(ob.overdue, 0) > 0 THEN 'overdue'
                     WHEN COALESCE(ob.outstanding, 0) > 0 THEN 'pending'
                     ELSE 'clear' END AS status,
                ps.last_payment_at
         FROM student_access sa
         LEFT JOIN balances ob ON ob.student_id = sa.adm_no
         LEFT JOIN payment_stats ps ON ps.student_id = sa.adm_no
         WHERE ${studentVisibility}
           ${studentStateSql}
           ${standardSql}
           AND ($3 = '%%' OR sa.name ILIKE $3 OR sa.adm_no ILIKE $3)
           ${statusSql}
         ORDER BY COALESCE(ob.outstanding, 0) DESC, ${isAlumniQuery ? "COALESCE(sa.exit_date, sa.latest_campus_end, '') DESC," : ''} sa.name
         LIMIT $4`,
        accessParams,
    );

    const summaryPromise = db.query(
        `WITH student_access AS (${studentAccessCte}),
         alumni_meta AS (
             SELECT COUNT(*) FILTER (WHERE sa.status <> 'active')::int AS alumni_total_count
             FROM student_access sa
             WHERE ($5::boolean AND ($6::boolean OR sa.is_assigned))
                OR cardinality($3::uuid[]) > 0
                OR (sa.is_assigned AND cardinality($4::uuid[]) > 0)
         ),
         visible_obligations AS (
            SELECT o.*, sa.status AS student_status
            FROM finance_obligations o
            JOIN student_access sa ON sa.adm_no = o.student_id
             WHERE o.voided_at IS NULL
               AND o.approval_status = 'approved'
               AND ${summaryObligationVisibility}
         ), visible_credits AS (
             SELECT p.unapplied_amount, sa.status AS student_status
             FROM finance_payments p
             JOIN student_access sa ON sa.adm_no = p.student_id
             WHERE p.status = 'posted'
               AND p.allocation_status = 'strict'
               AND $5::boolean
               AND ($6::boolean OR sa.is_assigned)
         ), payment_tenders AS (
             SELECT p.id,
                    sa.status AS student_status,
                    COALESCE(sp.method, p.method) AS tender_method,
                    COALESCE(sp.amount, p.amount) AS tender_amount,
                    CASE
                      WHEN $5::boolean AND ($6::boolean OR sa.is_assigned) THEN 1::numeric
                      WHEN p.amount > 0 THEN LEAST(1::numeric, COALESCE(alloc.visible_alloc, 0) / p.amount)
                      ELSE 0::numeric
                    END AS visible_ratio
             FROM finance_payments p
             JOIN student_access sa ON sa.adm_no = p.student_id
             LEFT JOIN LATERAL (
                 SELECT COALESCE(SUM(a.amount) FILTER (
                     WHERE o.category_id = ANY($3::uuid[])
                        OR (sa.is_assigned AND o.category_id = ANY($4::uuid[]))
                 ), 0) AS visible_alloc
                 FROM finance_payment_allocations a
                 JOIN finance_obligations o ON o.id = a.obligation_id
                 WHERE a.payment_id = p.id
             ) alloc ON true
             LEFT JOIN finance_payment_splits sp ON p.method = 'split' AND sp.payment_id = p.id
             WHERE p.status = 'posted'
               AND p.date >= $2::date
               AND p.date < ($2::date + INTERVAL '1 month')
         ), visible_receipts AS (
             SELECT id, student_status, tender_method AS method, (tender_amount * visible_ratio) AS amount
             FROM payment_tenders
         )
         SELECT COALESCE(SUM(amount) FILTER (WHERE service_month = $2::date AND student_status = 'active'), 0) AS expected,
                COALESCE(SUM(amount) FILTER (WHERE service_month = $2::date AND obligation_type = 'monthly_fee' AND student_status = 'active'), 0) AS monthly_fees,
                COALESCE(SUM(amount) FILTER (WHERE service_month = $2::date AND obligation_type <> 'monthly_fee' AND student_status = 'active'), 0) AS other_charges,
                COALESCE(SUM(amount) FILTER (WHERE service_month = $2::date AND student_status <> 'active'), 0) AS alumni_charges_this_month,
                COALESCE((SELECT SUM(amount) FROM visible_receipts WHERE amount > 0), 0) AS collected,
                COALESCE((SELECT SUM(amount) FROM visible_receipts WHERE amount > 0 AND student_status = 'active'), 0) AS active_collected,
                COALESCE((SELECT SUM(amount) FROM visible_receipts WHERE amount > 0 AND student_status <> 'active'), 0) AS alumni_collected,
                COALESCE((SELECT SUM(amount) FROM visible_receipts WHERE amount > 0 AND method = 'cash'), 0) AS cash_collected,
                COALESCE((SELECT SUM(amount) FROM visible_receipts WHERE amount > 0 AND method = 'upi'), 0) AS upi_collected,
                COALESCE((SELECT SUM(amount) FROM visible_receipts WHERE amount > 0 AND method = 'bank'), 0) AS bank_collected,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND student_status = 'active'), 0) AS outstanding,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND student_status = 'active'), 0) AS active_outstanding,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND student_status <> 'active'), 0) AS inactive_outstanding,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND student_status <> 'active'), 0) AS alumni_outstanding,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0), 0) AS combined_outstanding,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND student_status = 'active'), 0) AS pending,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND due_date < $7::date AND student_status = 'active'), 0) AS overdue,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND due_date < $7::date AND student_status = 'active'), 0) AS active_overdue,
                COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND due_date < $7::date AND student_status <> 'active'), 0) AS alumni_overdue,
                COUNT(DISTINCT student_id) FILTER (WHERE balance > 0 AND student_status = 'active') AS students_due,
                COUNT(DISTINCT student_id) FILTER (WHERE balance > 0 AND student_status = 'active') AS active_students_due,
                COUNT(DISTINCT student_id) FILTER (WHERE balance > 0 AND student_status <> 'active') AS inactive_students_due,
                COUNT(DISTINCT student_id) FILTER (WHERE balance > 0 AND student_status <> 'active') AS alumni_students_due,
                COALESCE((SELECT MAX(alumni_total_count) FROM alumni_meta), 0)::int AS alumni_total_count,
                COALESCE((SELECT SUM(unapplied_amount) FROM visible_credits), 0) AS credits
         FROM visible_obligations`,
        summaryAccessParams,
    );

    const skipSeparateCatalogQueries = includeSetup && isFinanceManager(actor.role);
    const allowedCategoryIds = capabilities.allowed_category_ids;
    const categoriesPromise = !summaryOnly && !skipSeparateCatalogQueries && allowedCategoryIds.length
        ? db.query(
            `SELECT * FROM charge_categories
             WHERE is_active = true AND id = ANY($1::uuid[])
             ORDER BY name`,
            [allowedCategoryIds],
        )
        : Promise.resolve({ rows: [] });
    const accountsPromise = !summaryOnly && !skipSeparateCatalogQueries && (capabilities.can_collect_payment || isFinanceReadRole(actor.role))
        ? db.query(`SELECT id, account_holder, account_type, details, is_active,
                                 account_holder || ' (' || upper(account_type) || ')' AS account_name
                          FROM payment_accounts WHERE is_active = true ORDER BY account_holder`)
        : Promise.resolve({ rows: [] });

    const recentPromise = summaryOnly ? Promise.resolve({ rows: [] }) : db.query(
        `WITH recent AS (
            SELECT p.id, 'payment'::text AS type, p.student_id, s.name AS student_name,
                   CASE
                     WHEN p.receipt_number IS NOT NULL THEN
                       'Payment received · ' || p.receipt_number ||
                       CASE WHEN p.fee_receipt_number IS NOT NULL
                            THEN ' · Fee Receipt #' || p.fee_receipt_number || ' · Book #' || p.fee_receipt_book_number
                            ELSE COALESCE(' · Book ' || p.written_receipt_number, '')
                       END
                     WHEN p.fee_receipt_number IS NOT NULL THEN 'Payment received · Fee Receipt #' || p.fee_receipt_number || ' · Book #' || p.fee_receipt_book_number
                     WHEN p.written_receipt_number IS NOT NULL THEN 'Payment received · Book ' || p.written_receipt_number
                     ELSE 'Payment received'
                   END AS description,
                   upper(p.method)::text AS category_name,
                   p.written_receipt_number,
                   p.fee_receipt_number,
                   p.fee_receipt_book_number,
                   p.amount, p.date::text AS date, p.created_at, st.name AS recorded_by_name
            FROM finance_payments p
            JOIN students s ON s.adm_no = p.student_id
            LEFT JOIN academic_years ay ON ay.is_current = true
            LEFT JOIN student_year_snapshots snapshot
              ON snapshot.student_id = s.adm_no
             AND snapshot.academic_year_id = ay.id
             AND lower(COALESCE(snapshot.status, 'active')) = 'active'
            LEFT JOIN staff st ON st.id = p.recorded_by
            WHERE p.status = 'posted'
              AND $2::boolean
              AND ($3::boolean OR ${assignedExpression('$1')})

            UNION ALL

            SELECT o.id, o.obligation_type::text AS type, o.student_id, s.name AS student_name,
                   o.description, c.name AS category_name, NULL::text AS written_receipt_number,
                   NULL::bigint AS fee_receipt_number, NULL::bigint AS fee_receipt_book_number, o.amount, o.due_date::text AS date,
                   o.created_at, st.name AS recorded_by_name
            FROM finance_obligations o
            JOIN students s ON s.adm_no = o.student_id
            LEFT JOIN academic_years ay ON ay.is_current = true
            LEFT JOIN student_year_snapshots snapshot
              ON snapshot.student_id = s.adm_no
             AND snapshot.academic_year_id = ay.id
             AND lower(COALESCE(snapshot.status, 'active')) = 'active'
            LEFT JOIN charge_categories c ON c.id = o.category_id
            LEFT JOIN staff st ON st.id = o.created_by
            WHERE o.voided_at IS NULL
              AND o.approval_status = 'approved'
              AND (
                  ($2::boolean AND ($3::boolean OR ${assignedExpression('$1')}))
                  OR o.category_id = ANY($4::uuid[])
                  OR (${assignedExpression('$1')} AND o.category_id = ANY($5::uuid[]))
              )
        )
        SELECT * FROM recent ORDER BY created_at DESC LIMIT 30`,
        [
            actor.staffId,
            profile.fullLedger,
            profile.fullLedgerAllStudents,
            allCategoryIds,
            assignedCategoryIds,
        ],
    );
    const setupPromise = includeSetup && isFinanceManager(actor.role)
        ? (async () => {
            const today = currentDate();
            const [schedules, agreements, staff, permissionRows, allCategories, allAccounts] = await Promise.all([
                db.query(`SELECT id, name AS label, name, amount, effective_from, effective_until,
                                 scope_type, COALESCE(division, standard) AS scope_value, standard, division,
                                 status, (status = 'active') AS is_active
                          FROM finance_fee_schedules ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, effective_from DESC, created_at DESC`),
                db.query(`SELECT a.id, a.student_id, s.name AS student_name,
                                 COALESCE(placement.standard, s.standard) AS standard,
                                 placement.division,
                                 a.adjustment_type, a.amount, a.effective_from, a.effective_until,
                                 a.reason, a.status, a.created_at, creator.name AS created_by_name
                          FROM finance_student_fee_agreements a
                          JOIN students s ON s.adm_no = a.student_id
                          LEFT JOIN academic_years ay ON ay.is_current = true
                          LEFT JOIN academic_student_placements placement
                            ON placement.student_id = s.adm_no
                           AND placement.academic_year_id = ay.id
                           AND placement.status = 'active'
                          LEFT JOIN staff creator ON creator.id = a.created_by
                          ORDER BY CASE WHEN a.status = 'active' THEN 0 ELSE 1 END,
                                   a.effective_from DESC, s.name, a.created_at DESC`),
                db.query(`SELECT id, name, role, photo_url FROM staff WHERE is_active = true ORDER BY name`),
                db.query(`SELECT p.*, s.name AS staff_name, c.name AS category_name,
                                 (p.capability = 'charge:create') AS can_add_charge,
                                 (p.capability = 'payment:collect') AS can_collect_payment,
                                 p.amount_limit AS max_amount,
                                 (p.revoked_at IS NULL
                                   AND (p.valid_from IS NULL OR p.valid_from <= $1::date)
                                   AND (p.valid_until IS NULL OR p.valid_until >= $1::date)) AS is_active
                          FROM finance_staff_permissions p
                          JOIN staff s ON s.id = p.staff_id
                          LEFT JOIN charge_categories c ON c.id = p.category_id
                          WHERE p.revoked_at IS NULL
                          ORDER BY s.name, p.capability, c.name NULLS FIRST, p.created_at DESC`, [today]),
                db.query(`SELECT * FROM charge_categories ORDER BY name`),
                db.query(`SELECT id, account_holder, account_type, details, is_active,
                                 account_holder || ' (' || upper(account_type) || ')' AS account_name
                          FROM payment_accounts ORDER BY account_holder`),
            ]);
            return {
                schedules: schedules.rows,
                agreements: agreements.rows,
                categories: allCategories.rows,
                accounts: allAccounts.rows,
                staff: staff.rows,
                permissions: permissionRows.rows,
            };
        })()
        : Promise.resolve(undefined);

    if (summaryOnly) {
        const summaryResult = await summaryPromise;
        return {
            success: true,
            mode: isFinanceManager(actor.role) ? 'admin' : isFinanceReadRole(actor.role) ? 'leadership' : 'staff',
            capabilities,
            summary: summaryResult.rows[0] || {},
            students: [],
            recent_activity: [],
            setup: { categories: [], accounts: [] },
        };
    }

    const [studentsResult, summaryResult, categoriesResult, accountsResult, recentResult, setup] = await Promise.all([
        studentsPromise,
        summaryPromise,
        categoriesPromise,
        accountsPromise,
        recentPromise,
        setupPromise,
    ]);
    const summary = summaryResult.rows[0] || {};
    return {
        success: true,
        mode: isFinanceManager(actor.role) ? 'admin' : isFinanceReadRole(actor.role) ? 'leadership' : 'staff',
        capabilities,
        summary,
        students: studentsResult.rows,
        recent_activity: recentResult.rows,
        setup: setup || {
            categories: categoriesResult.rows,
            accounts: accountsResult.rows,
        },
    };
}
export async function listCategories(actor: FinanceActor) {
    const permissions = await listCurrentPermissions(actor);
    if (isFinanceReadRole(actor.role)) return (await db.query('SELECT * FROM charge_categories ORDER BY name')).rows;
    const categoryIds = await activeChargeCategoryIds(permissions);
    if (!categoryIds.length) return [];
    return (await db.query(
        `SELECT * FROM charge_categories
         WHERE is_active = true AND id = ANY($1::uuid[])
         ORDER BY name`,
        [categoryIds],
    )).rows;
}

export async function createCategory(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const name = requiredText(body?.name, 'Category name', 120);
    const description = optionalText(body?.description, 'Description', 500);
    const priority = Number(body?.allocation_priority ?? 100);
    if (!Number.isInteger(priority) || priority < 1 || priority > 10_000) {
        throw new FinanceError(400, 'Allocation priority must be a whole number between 1 and 10000.', 'VALIDATION_ERROR');
    }
    if (body?.requires_approval === true) {
        throw new FinanceError(400, 'Approval-required categories are not available until an approval queue is configured.', 'CATEGORY_APPROVAL_UNAVAILABLE');
    }
    const requiresApproval = false;
    const allowStaffEntry = body?.allow_staff_entry === true;
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const result = await client.query(
            `INSERT INTO charge_categories
                (name, code, description, allocation_priority, requires_approval, allow_staff_entry)
             VALUES (
                $1,
                lower(regexp_replace(trim($1), '[^a-zA-Z0-9]+', '_', 'g'))
                    || '_' || left(gen_random_uuid()::text, 8),
                $2, $3, $4, $5
             )
             RETURNING *`,
            [name, description, priority, requiresApproval, allowStaffEntry],
        );
        await audit(client, actor, {
            action: 'charge_category_created',
            entityType: 'charge_category',
            entityId: result.rows[0].id,
            metadata: result.rows[0],
        });
        await client.query('COMMIT');
        return result.rows[0];
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (pgErrorCode(error) === '23505') {
            throw new FinanceError(409, 'A charge category with this name already exists.', 'CATEGORY_EXISTS');
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function toggleCategory(actor: FinanceActor, idInput: unknown, isActive: unknown) {
    requireFinanceManager(actor);
    const id = requiredUuid(idInput, 'Category');
    if (typeof isActive !== 'boolean') throw new FinanceError(400, 'is_active must be true or false.', 'VALIDATION_ERROR');
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const result = await client.query('UPDATE charge_categories SET is_active = $1 WHERE id = $2 RETURNING *', [isActive, id]);
        if (!result.rows[0]) throw new FinanceError(404, 'Category not found.', 'CATEGORY_NOT_FOUND');
        await audit(client, actor, {
            action: 'charge_category_toggled',
            entityType: 'charge_category',
            entityId: id,
            metadata: { is_active: isActive },
        });
        await client.query('COMMIT');
        return result.rows[0];
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}
export async function listAccounts(actor: FinanceActor) {
    const canCollect = await findPermission(actor, 'payment:collect');
    if (!isFinanceReadRole(actor.role) && !canCollect) throw new FinanceError(403, 'Payment account access is not authorized.', 'FINANCE_FORBIDDEN');
    return (await db.query(`SELECT *, account_holder || ' (' || upper(account_type) || ')' AS account_name FROM payment_accounts ORDER BY account_holder`)).rows;
}

export async function createAccount(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const holder = requiredText(body?.account_holder, 'Account holder', 160);
    const type = requiredText(body?.account_type, 'Account type', 20).toLowerCase();
    if (!['upi', 'bank'].includes(type)) throw new FinanceError(400, 'Account type must be UPI or bank.', 'VALIDATION_ERROR');
    const details = optionalText(body?.details, 'Account details', 500);
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const result = await client.query(
            `INSERT INTO payment_accounts (account_holder, account_type, details) VALUES ($1, $2, $3) RETURNING *`,
            [holder, type, details],
        );
        await audit(client, actor, {
            action: 'payment_account_created',
            entityType: 'payment_account',
            entityId: result.rows[0].id,
            metadata: { account_holder: holder, account_type: type },
        });
        await client.query('COMMIT');
        return result.rows[0];
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

export async function toggleAccount(actor: FinanceActor, idInput: unknown, isActive: unknown) {
    requireFinanceManager(actor);
    const id = requiredUuid(idInput, 'Payment account');
    if (typeof isActive !== 'boolean') throw new FinanceError(400, 'is_active must be true or false.', 'VALIDATION_ERROR');
    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const result = await client.query('UPDATE payment_accounts SET is_active = $1 WHERE id = $2 RETURNING *', [isActive, id]);
        if (!result.rows[0]) throw new FinanceError(404, 'Payment account not found.', 'PAYMENT_ACCOUNT_NOT_FOUND');
        await audit(client, actor, {
            action: 'payment_account_toggled',
            entityType: 'payment_account',
            entityId: id,
            metadata: { is_active: isActive },
        });
        await client.query('COMMIT');
        return result.rows[0];
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}
export async function activeStudents(actor: FinanceActor) {
    const permissions = await listCurrentPermissions(actor);
    if (!isFinanceReadRole(actor.role) && !permissions.length) {
        throw new FinanceError(403, 'No finance access has been assigned to you.', 'FINANCE_FORBIDDEN');
    }
    const profile = buildFinanceAccessProfile(permissions, isFinanceReadRole(actor.role));
    const canAccessAll = profile.fullLedgerAllStudents || profile.allStudentChargeAccess;

    return (await db.query(
        `SELECT s.adm_no, s.adm_no AS id, s.adm_no AS admission_number, s.name,
                COALESCE(p.standard, s.standard) AS standard, p.division, s.photo_url
         FROM students s
         LEFT JOIN academic_years ay ON ay.is_current = true
         LEFT JOIN academic_student_placements p
           ON p.student_id = s.adm_no AND p.academic_year_id = ay.id AND p.status = 'active'
         LEFT JOIN student_year_snapshots snapshot
           ON snapshot.student_id = s.adm_no AND snapshot.academic_year_id = ay.id
          AND lower(COALESCE(snapshot.status, 'active')) = 'active'
         WHERE s.status = 'active'
           AND ($2::boolean OR ${assignedExpression('$1')})
         ORDER BY s.name`,
        [actor.staffId, canAccessAll],
    )).rows;
}
export async function financeDashboard(actor: FinanceActor) {
    const data = await workspace(actor, { month: currentDate().slice(0, 7), limit: 1, includeSetup: false, summaryOnly: true });
    return data.summary;
}

export async function currentMonthlyFees(actor: FinanceActor) {
    const permission = await requireFinanceCapability(actor, 'ledger:view');
    const profile = buildLedgerViewAccessProfile([permission], isFinanceReadRole(actor.role));
    return (await db.query(
        `SELECT o.id, o.student_id, o.service_month AS month, o.amount AS base_fee,
                0::numeric AS discount, o.amount AS final_fee, o.paid_amount, o.balance,
                o.status, s.name AS student_name
         FROM finance_obligations o
         JOIN students s ON s.adm_no = o.student_id
         LEFT JOIN academic_years ay ON ay.is_current = true
         LEFT JOIN student_year_snapshots snapshot
           ON snapshot.student_id = s.adm_no
          AND snapshot.academic_year_id = ay.id
          AND lower(COALESCE(snapshot.status, 'active')) = 'active'
         WHERE o.obligation_type = 'monthly_fee'
           AND o.service_month = $1
           AND o.voided_at IS NULL
           AND ($3::boolean OR ${assignedExpression('$2')})
         ORDER BY s.name`,
        [currentMonth(), actor.staffId, profile.fullLedgerAllStudents],
    )).rows;
}

export async function applyStudentCredit(actor: FinanceActor, body: any) {
    const studentId = requiredText(body?.student_id, 'Student', 50);
    await requireFinanceCapability(actor, 'payment:collect', { studentId });
    const key = idempotencyKey(body?.idempotency_key);
    const requestedAllocations: Array<{ obligation_id: string; amountPaise: number }> | null = Array.isArray(body?.allocations)
        ? body.allocations.map((item: any) => ({
            obligation_id: requiredUuid(item?.obligation_id || item?.item_id, 'Allocation item'),
            amountPaise: money(item?.amount, 'Allocation amount').paise,
        }))
        : null;

    const client = await db.getClient();
    let applyOutcome: { applied_amount: string; allocation_count: number } | null = null;
    try {
        await client.query('BEGIN');
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('finance-apply-credit:' || $1::text))`, [studentId]);

        const priorAudit = await client.query(
            `SELECT id, metadata FROM finance_audit_events WHERE action = 'credit_applied' AND entity_id = $1 LIMIT 1`,
            [key],
        );
        if (priorAudit.rows[0]) {
            await client.query('COMMIT');
            applyOutcome = {
                applied_amount: String(priorAudit.rows[0].metadata?.applied_amount || '0.00'),
                allocation_count: Number(priorAudit.rows[0].metadata?.allocation_count || 0),
            };
        } else {
            const payments = await client.query(
                `SELECT id, unapplied_amount
                 FROM finance_payments
                 WHERE student_id = $1
                   AND status = 'posted'
                   AND allocation_status = 'strict'
                   AND unapplied_amount > 0
                 ORDER BY date, created_at, id
                 FOR UPDATE`,
                [studentId],
            );
            const obligationsRes = await client.query(
                `SELECT id, balance, due_date, allocation_priority
                 FROM finance_obligations
                 WHERE student_id = $1
                   AND voided_at IS NULL
                   AND status IN ('open', 'partial')
                   AND approval_status = 'approved'
                   AND balance > 0
                 ORDER BY due_date NULLS LAST, allocation_priority, created_at, id
                 FOR UPDATE`,
                [studentId],
            );

            const totalCreditPaise = payments.rows.reduce(
                (sum, p) => sum + moneyToPaise(p.unapplied_amount, { allowZero: true, field: 'Credit' }),
                0,
            );
            if (totalCreditPaise <= 0) {
                throw new FinanceError(409, 'This student has no available advance credit to apply.', 'NO_CREDIT_AVAILABLE');
            }
            if (!obligationsRes.rows.length) {
                throw new FinanceError(409, 'This student has no open dues to apply credit toward.', 'NO_OPEN_DUES');
            }

            const targetNeeds = new Map<string, number>();
            if (requestedAllocations && requestedAllocations.length) {
                let requestedTotal = 0;
                const obMap = new Map(obligationsRes.rows.map(o => [String(o.id), moneyToPaise(o.balance, { allowZero: true, field: 'Balance' })]));
                for (const item of requestedAllocations) {
                    const obBal = obMap.get(item.obligation_id);
                    if (obBal === undefined) throw new FinanceError(409, 'Selected due item is no longer open.', 'ALLOCATION_STALE');
                    if (item.amountPaise > obBal) throw new FinanceError(400, 'Allocation exceeds open due balance.', 'ALLOCATION_EXCEEDS_BALANCE');
                    requestedTotal += item.amountPaise;
                    targetNeeds.set(item.obligation_id, (targetNeeds.get(item.obligation_id) || 0) + item.amountPaise);
                }
                if (requestedTotal > totalCreditPaise) {
                    throw new FinanceError(400, 'Selected allocations exceed available credit balance.', 'CREDIT_INSUFFICIENT');
                }
            } else {
                let rem = totalCreditPaise;
                for (const ob of obligationsRes.rows) {
                    if (rem <= 0) break;
                    const bal = moneyToPaise(ob.balance, { allowZero: true, field: 'Balance' });
                    const take = Math.min(rem, bal);
                    if (take > 0) {
                        targetNeeds.set(String(ob.id), take);
                        rem -= take;
                    }
                }
            }

            let totalAppliedPaise = 0;
            let allocationCount = 0;
            const orderedTargets = Array.from(targetNeeds.entries());
            const paymentStates = payments.rows.map(p => ({
                id: String(p.id),
                remainingPaise: moneyToPaise(p.unapplied_amount, { allowZero: true, field: 'Credit' }),
                appliedPaise: 0,
            }));

            for (const [obligationId, neededInitial] of orderedTargets) {
                let needed = neededInitial;
                let appliedToOb = 0;
                for (const ps of paymentStates) {
                    if (needed <= 0) break;
                    if (ps.remainingPaise <= 0) continue;
                    const chunk = Math.min(needed, ps.remainingPaise);
                    const chunkMoney = paiseToMoney(chunk);
                    await client.query(
                        `INSERT INTO finance_payment_allocations (payment_id, obligation_id, amount)
                         VALUES ($1, $2, $3)`,
                        [ps.id, obligationId, chunkMoney],
                    );
                    ps.remainingPaise -= chunk;
                    ps.appliedPaise += chunk;
                    needed -= chunk;
                    appliedToOb += chunk;
                    totalAppliedPaise += chunk;
                    allocationCount += 1;
                }
                if (appliedToOb > 0) {
                    const obMoney = paiseToMoney(appliedToOb);
                    await client.query(
                        `UPDATE finance_obligations
                         SET paid_amount = paid_amount + $2::numeric,
                             balance = balance - $2::numeric,
                             status = CASE WHEN balance - $2::numeric = 0 THEN 'paid' ELSE 'partial' END
                         WHERE id = $1`,
                        [obligationId, obMoney],
                    );
                }
            }

            for (const ps of paymentStates) {
                if (ps.appliedPaise <= 0) continue;
                const appliedMoney = paiseToMoney(ps.appliedPaise);
                await client.query(
                    `UPDATE finance_payments
                     SET allocated_amount = allocated_amount + $2::numeric,
                         unapplied_amount = unapplied_amount - $2::numeric
                     WHERE id = $1`,
                    [ps.id, appliedMoney],
                );
            }

            await audit(client, actor, {
                action: 'credit_applied',
                entityType: 'credit',
                entityId: key,
                studentId,
                metadata: { applied_amount: paiseToMoney(totalAppliedPaise), allocation_count: allocationCount },
            });
            await client.query('COMMIT');
            void notifyParentsFinanceUpdate({
                studentId,
                title: 'Advance Credit Applied',
                body: `₹${paiseToMoney(totalAppliedPaise)} from advance balance applied to pending dues.`,
            }).catch(() => {});
            applyOutcome = { applied_amount: paiseToMoney(totalAppliedPaise), allocation_count: allocationCount };
        }
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }

    return { ...applyOutcome, account: await getStudentAccount(actor, studentId) };
}

export async function refundStudentCredit(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const studentId = requiredText(body?.student_id, 'Student', 50);
    const parsedAmount = money(body?.amount, 'Refund amount');
    const method = paymentMethod(body?.method);
    const paymentAccountId = optionalUuid(body?.payment_account_id, 'Payment account');
    const referenceNumber = optionalText(body?.reference_number, 'Reference number', 120);
    const refundDate = body?.date ? date(body.date, 'Refund date') : currentDate();
    const reason = requiredText(body?.reason, 'Refund reason', 500);
    const key = idempotencyKey(body?.idempotency_key);

    if (method !== 'cash' && !paymentAccountId) {
        throw new FinanceError(400, 'Choose a payout account for UPI or bank refund.', 'PAYMENT_ACCOUNT_REQUIRED');
    }
    if (method === 'cash' && paymentAccountId) {
        throw new FinanceError(400, 'Cash refunds cannot be linked to a bank or UPI account.', 'PAYMENT_ACCOUNT_NOT_ALLOWED');
    }

    const client = await db.getClient();
    let refundCount = 0;
    let duplicate = false;
    try {
        await client.query('BEGIN');
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('finance-refund-credit:' || $1::text))`, [studentId]);
        const existing = await client.query(
            `SELECT id FROM finance_credit_refunds WHERE idempotency_key LIKE $1 || ':%' OR idempotency_key = $1`,
            [key],
        );
        if (existing.rows.length) {
            await client.query('COMMIT');
            refundCount = existing.rows.length;
            duplicate = true;
        } else {
            await assertStudentExists(client, studentId);
            if (paymentAccountId) {
                const account = await client.query(
                    `SELECT id, account_type FROM payment_accounts WHERE id = $1 AND is_active = true LIMIT 1`,
                    [paymentAccountId],
                );
                if (!account.rows[0] || String(account.rows[0].account_type).toLowerCase() !== method) {
                    throw new FinanceError(400, 'Selected payout account does not match refund method.', 'PAYMENT_ACCOUNT_METHOD_MISMATCH');
                }
            }

            const payments = await client.query(
                `SELECT id, unapplied_amount
                 FROM finance_payments
                 WHERE student_id = $1
                   AND status = 'posted'
                   AND allocation_status = 'strict'
                   AND unapplied_amount > 0
                 ORDER BY date, created_at, id
                 FOR UPDATE`,
                [studentId],
            );
            const totalCreditPaise = payments.rows.reduce(
                (sum, p) => sum + moneyToPaise(p.unapplied_amount, { allowZero: true, field: 'Credit' }),
                0,
            );
            if (parsedAmount.paise > totalCreditPaise) {
                throw new FinanceError(400, 'Refund amount exceeds student advance credit balance.', 'CREDIT_INSUFFICIENT');
            }

            let remaining = parsedAmount.paise;
            let idx = 0;
            for (const p of payments.rows) {
                if (remaining <= 0) break;
                const avail = moneyToPaise(p.unapplied_amount, { allowZero: true, field: 'Credit' });
                if (avail <= 0) continue;
                const take = Math.min(remaining, avail);
                const takeMoney = paiseToMoney(take);
                idx += 1;
                await client.query(
                    `INSERT INTO finance_credit_refunds
                        (payment_id, student_id, amount, method, payment_account_id,
                         reference_number, refund_date, reason, idempotency_key, refunded_by)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                    [
                        p.id, studentId, takeMoney, method, paymentAccountId,
                        referenceNumber, refundDate, reason, `${key}:${idx}`, actor.staffId,
                    ],
                );
                await client.query(
                    `UPDATE finance_payments
                     SET unapplied_amount = unapplied_amount - $2::numeric,
                         refunded_amount = refunded_amount + $2::numeric
                     WHERE id = $1`,
                    [p.id, takeMoney],
                );
                remaining -= take;
                refundCount += 1;
            }
            await audit(client, actor, {
                action: 'credit_refunded',
                entityType: 'credit',
                entityId: key,
                studentId,
                metadata: { amount: parsedAmount.value, method, refund_date: refundDate, reason },
            });
            await client.query('COMMIT');
            void notifyParentsFinanceUpdate({
                studentId,
                title: 'Advance Credit Refunded',
                body: `₹${parsedAmount.value} refunded via ${method.toUpperCase()} (${reason}).`,
            }).catch(() => {});
        }
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }

    return {
        duplicate,
        refunded_amount: parsedAmount.value,
        refund_count: refundCount,
        account: await getStudentAccount(actor, studentId),
    };
}

export async function createBatchCharge(actor: FinanceActor, body: any) {
    requireFinanceManager(actor);
    const categoryId = requiredUuid(body?.category_id, 'Charge category');
    const parsedAmount = money(body?.amount, 'Charge amount');
    const chargeDate = date(body?.date || currentDate(), 'Charge date');
    const dueDate = optionalDate(body?.due_date, 'Due date') || chargeDate;
    const description = optionalText(body?.description, 'Description', 500) || 'Batch charge';
    const key = idempotencyKey(body?.idempotency_key);
    const scopeType = String(body?.scope_type || 'students').trim().toLowerCase();
    const standard = optionalText(body?.standard, 'Standard', 100);
    const division = optionalText(body?.division, 'Division', 100);
    const explicitStudentIds = Array.isArray(body?.student_ids)
        ? Array.from(new Set(body.student_ids.map((id: unknown) => requiredText(id, 'Student ID', 50))))
        : [];

    if (!['students', 'all', 'standard', 'division'].includes(scopeType)) {
        throw new FinanceError(400, 'Batch target must be students, all, standard, or division.', 'VALIDATION_ERROR');
    }
    if (scopeType === 'students' && !explicitStudentIds.length) {
        throw new FinanceError(400, 'Select at least one student for the batch charge.', 'VALIDATION_ERROR');
    }
    if (scopeType === 'standard' && !standard) throw new FinanceError(400, 'Choose a standard for the batch charge.', 'VALIDATION_ERROR');
    if (scopeType === 'division' && (!standard || !division)) {
        throw new FinanceError(400, 'Choose both standard and division for the batch charge.', 'VALIDATION_ERROR');
    }

    const client = await db.getClient();
    const createdRows: any[] = [];
    let targetStudentIds: string[] = [];
    try {
        await client.query('BEGIN');
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('finance-batch-charge:' || $1::text))`, [key]);
        const catRes = await client.query(
            `SELECT id, name, allocation_priority, requires_approval FROM charge_categories WHERE id = $1 AND is_active = true LIMIT 1`,
            [categoryId],
        );
        if (!catRes.rows[0]) throw new FinanceError(409, 'Charge category is inactive or unavailable.', 'CATEGORY_INACTIVE');
        if (catRes.rows[0].requires_approval === true) {
            throw new FinanceError(409, 'Approval-required categories cannot be batch charged.', 'CATEGORY_APPROVAL_UNAVAILABLE');
        }

        if (scopeType === 'students') {
            const stRes = await client.query(
                `SELECT adm_no FROM students WHERE status = 'active' AND adm_no = ANY($1::text[]) ORDER BY name, adm_no`,
                [explicitStudentIds],
            );
            targetStudentIds = stRes.rows.map((r: any) => String(r.adm_no));
        } else {
            const stRes = await client.query(
                `SELECT s.adm_no
                 FROM students s
                 LEFT JOIN academic_years ay ON ay.is_current = true
                 LEFT JOIN academic_student_placements p
                   ON p.student_id = s.adm_no AND p.academic_year_id = ay.id AND p.status = 'active'
                 WHERE s.status = 'active'
                   AND ($1 = 'all'
                        OR ($1 = 'standard' AND COALESCE(p.standard, s.standard) = $2::text)
                        OR ($1 = 'division' AND COALESCE(p.standard, s.standard) = $2::text AND p.division = $3::text))
                 ORDER BY s.name, s.adm_no`,
                [scopeType, standard, division],
            );
            targetStudentIds = stRes.rows.map((r: any) => String(r.adm_no));
        }
        if (!targetStudentIds.length) {
            throw new FinanceError(409, 'No active students matched the selected batch target.', 'NO_MATCHING_STUDENTS');
        }

        const keys = targetStudentIds.map(sid => `${key}:${sid}`);
        const inserted = await client.query(
            `INSERT INTO finance_obligations
                (student_id, obligation_type, category_id, description, amount, paid_amount, balance,
                 service_month, due_date, status, allocation_priority, idempotency_key, created_by,
                 requires_approval, approval_status, approved_at, approved_by)
             SELECT u.student_id, 'charge', $3, $4, $5, 0, $5,
                    date_trunc('month', $6::date)::date, $7, 'open', $8, u.idem_key, $9::uuid,
                    false, 'approved', NOW(), $9::uuid
             FROM unnest($1::text[], $2::text[]) AS u(student_id, idem_key)
             ON CONFLICT (idempotency_key) DO NOTHING
             RETURNING *`,
            [
                targetStudentIds, keys, categoryId, description, parsedAmount.value,
                chargeDate, dueDate, Number(catRes.rows[0].allocation_priority ?? 100), actor.staffId,
            ],
        );
        createdRows.push(...inserted.rows);
        await audit(client, actor, {
            action: 'batch_charge_created',
            entityType: 'batch_charge',
            entityId: key,
            metadata: {
                scope_type: scopeType, standard, division, category_id: categoryId,
                category_name: catRes.rows[0].name, amount: parsedAmount.value,
                targeted: targetStudentIds.length, created: createdRows.length,
            },
        });
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }

    if (createdRows.length) {
        void notifyParentsFinanceBatch(
            createdRows.map(row => ({
                studentId: String(row.student_id),
                title: 'New Fee Charge Added',
                body: `${description} (₹${parsedAmount.value}).`,
            })),
        ).catch(() => {});
    }

    return {
        targeted_count: targetStudentIds.length,
        created_count: createdRows.length,
        skipped_count: targetStudentIds.length - createdRows.length,
    };
}

export async function getStudentDirectory(actor: FinanceActor, query: any) {
    const permissions = await listCurrentPermissions(actor);
    if (!isFinanceReadRole(actor.role) && !permissions.length) {
        throw new FinanceError(403, 'No finance access has been assigned to you.', 'FINANCE_FORBIDDEN');
    }
    const profile = buildFinanceAccessProfile(permissions, isFinanceReadRole(actor.role));
    const canAccessAll = profile.fullLedgerAllStudents || profile.allStudentChargeAccess;
    const includeInactiveWithBalance = !isFalseFlag(query?.include_inactive_balances);
    const includeAllInactive = isTruthyFlag(query?.include_all_inactive);

    const rows = (await db.query(
        `WITH ob_summary AS (
            SELECT student_id,
                   COALESCE(SUM(balance) FILTER (WHERE voided_at IS NULL AND approval_status = 'approved' AND balance > 0), 0) AS outstanding
            FROM finance_obligations
            GROUP BY student_id
         ), cr_summary AS (
            SELECT student_id,
                   COALESCE(SUM(unapplied_amount) FILTER (WHERE status = 'posted' AND allocation_status = 'strict'), 0) AS credit_balance
            FROM finance_payments
            GROUP BY student_id
         )
         SELECT s.adm_no, s.adm_no AS id, s.adm_no AS student_id, s.name,
                COALESCE(p.standard, s.standard) AS standard, p.division,
                s.photo_url, s.status AS enrollment_status,
                s.exit_date::text AS exit_date,
                COALESCE(ob.outstanding, 0) AS outstanding,
                COALESCE(cr.credit_balance, 0) AS credit_balance
         FROM students s
         LEFT JOIN academic_years ay ON ay.is_current = true
         LEFT JOIN academic_student_placements p
           ON p.student_id = s.adm_no AND p.academic_year_id = ay.id AND p.status = 'active'
         LEFT JOIN student_year_snapshots snapshot
           ON snapshot.student_id = s.adm_no AND snapshot.academic_year_id = ay.id
          AND lower(COALESCE(snapshot.status, 'active')) = 'active'
         LEFT JOIN ob_summary ob ON ob.student_id = s.adm_no
         LEFT JOIN cr_summary cr ON cr.student_id = s.adm_no
         WHERE ($2::boolean OR ${assignedExpression('$1')})
           AND (s.status = 'active'
                OR $4::boolean
                OR ($3::boolean AND (COALESCE(ob.outstanding, 0) > 0 OR COALESCE(cr.credit_balance, 0) > 0)))
         ORDER BY CASE WHEN s.status = 'active' THEN 0 ELSE 1 END, s.name, s.adm_no`,
        [actor.staffId, canAccessAll, includeInactiveWithBalance, includeAllInactive],
    )).rows;

    return rows;
}

export async function getMonthlyBillingGrid(actor: FinanceActor, query: any) {
    requireFinanceManager(actor);
    const startMonthStr = query?.start_month ? month(query.start_month).slice(0, 7) : `${currentDate().slice(0, 4)}-06`;
    const numMonths = boundedLimit(query?.months, 12, 12);
    const standardFilter = String(query?.standard || '').trim().slice(0, 100);
    const search = String(query?.search || '').trim().slice(0, 100);
    const includeInactive = isTruthyFlag(query?.include_inactive);

    const [startYear, startMo] = startMonthStr.split('-').map(Number);
    const monthKeys: string[] = [];
    for (let i = 0; i < numMonths; i++) {
        const d = new Date(Date.UTC(startYear, startMo - 1 + i, 1));
        monthKeys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    }
    const startServiceMonth = `${monthKeys[0]}-01`;
    const endServiceMonth = `${monthKeys[monthKeys.length - 1]}-01`;

    const hasCampusPeriods = await hasCampusPeriodsTable(db).catch(() => false);
    const [studentsRes, obligationsRes] = await Promise.all([
        db.query(
            `SELECT s.adm_no AS student_id, s.adm_no, s.name,
                    COALESCE(p.standard, s.standard) AS standard, p.division, s.status AS enrollment_status
             FROM students s
             LEFT JOIN academic_years ay ON ay.is_current = true
             LEFT JOIN academic_student_placements p
               ON p.student_id = s.adm_no AND p.academic_year_id = ay.id AND p.status = 'active'
             WHERE ($1::boolean OR s.status = 'active')
               AND ($2::text IS NULL OR COALESCE(p.standard, s.standard) = $2::text)
               AND ($3::text = '%%' OR s.name ILIKE $3 OR s.adm_no ILIKE $3)
             ORDER BY COALESCE(p.standard, s.standard), s.name, s.adm_no`,
            [includeInactive, standardFilter || null, `%${search}%`],
        ),
        db.query(
            `SELECT id, student_id, service_month::text AS service_month,
                    amount, paid_amount, balance, status, due_date
             FROM finance_obligations
             WHERE obligation_type = 'monthly_fee'
               AND voided_at IS NULL
               AND service_month >= $1::date
               AND service_month <= $2::date`,
            [startServiceMonth, endServiceMonth],
        ),
    ]);

    const periodsByStudent = new Map<string, StudentCampusPeriod[]>();
    if (hasCampusPeriods && studentsRes.rows.length) {
        const studentIds = studentsRes.rows.map((s: any) => String(s.student_id));
        const cpRes = await db.query(
            `SELECT id, student_id, started_on::text AS started_on, ended_on::text AS ended_on,
                    entry_type, exit_status, exit_reason, skip_start_month_billing
             FROM student_campus_periods
             WHERE student_id = ANY($1::text[])
             ORDER BY started_on ASC, created_at ASC`,
            [studentIds],
        );
        for (const p of cpRes.rows as StudentCampusPeriod[]) {
            const sid = String(p.student_id);
            if (!periodsByStudent.has(sid)) periodsByStudent.set(sid, []);
            periodsByStudent.get(sid)!.push(p);
        }
    }

    const cellMap = new Map<string, Record<string, any>>();
    for (const row of obligationsRes.rows) {
        const sid = String(row.student_id);
        const mk = String(row.service_month).slice(0, 7);
        if (!cellMap.has(sid)) cellMap.set(sid, {});
        const amt = Number(row.amount || 0);
        const waived = row.status === 'paid' && amt === 0;
        cellMap.get(sid)![mk] = {
            obligation_id: row.id,
            status: waived ? 'waived' : row.status,
            amount: amt,
            paid_amount: Number(row.paid_amount || 0),
            balance: Number(row.balance || 0),
            due_date: row.due_date,
        };
    }

    const rows = studentsRes.rows.map((s: any) => {
        const sid = String(s.student_id);
        const periods = periodsByStudent.get(sid) || [];
        const ineligible_months: Record<string, string> = {};
        if (periods.length) {
            for (const mk of monthKeys) {
                const eligibility = evaluateMonthCampusEligibility(periods, String(s.enrollment_status || 'active'), `${mk}-01`);
                if (!eligibility.eligible && eligibility.reason) {
                    ineligible_months[mk] = eligibility.reason;
                }
            }
        }
        return {
            ...s,
            cells: cellMap.get(sid) || {},
            ineligible_months,
        };
    });

    return { months: monthKeys, rows };
}

export async function getFinanceReport(actor: FinanceActor, query: any) {
    const permissions = await listCurrentPermissions(actor);
    const reader = isFinanceReadRole(actor.role);
    if (!reader && !permissions.some(p => p.capability === 'ledger:view' || p.capability === 'payment:collect')) {
        throw new FinanceError(403, 'You are not authorized to view finance reports.', 'FINANCE_FORBIDDEN');
    }

    const today = currentDate();
    const defaultFrom = `${today.slice(0, 7)}-01`;
    const fromDate = query?.from_date ? date(query.from_date, 'From date') : defaultFrom;
    const toDate = query?.to_date ? date(query.to_date, 'To date') : today;
    if (toDate < fromDate) {
        throw new FinanceError(400, 'End date cannot be earlier than start date.', 'VALIDATION_ERROR');
    }
    const standardFilter = optionalText(query?.standard, 'Standard', 100);
    const limit = boundedLimit(query?.limit, 200, 500);

    const studentGroup = String(query?.student_group || 'all').trim().toLowerCase();
    const groupCond = studentGroup === 'active'
        ? `AND s.status = 'active'`
        : studentGroup === 'alumni'
            ? `AND s.status <> 'active'`
            : '';
    const profile = buildFinanceAccessProfile(permissions, reader);
    const stdCond = `AND ($4::text IS NULL OR COALESCE(p.standard, s.standard) = $4::text) ${groupCond}`;
    const scopeCond = profile.fullLedgerAllStudents
        ? `AND ($1::uuid IS NULL OR true)`
        : `AND ${assignedExpression('$1')}`;

    const baseJoin = `
        JOIN students s ON s.adm_no = target.student_id
        LEFT JOIN academic_years ay ON ay.is_current = true
        LEFT JOIN academic_student_placements p
          ON p.student_id = s.adm_no AND p.academic_year_id = ay.id AND p.status = 'active'
        LEFT JOIN student_year_snapshots snapshot
          ON snapshot.student_id = s.adm_no AND snapshot.academic_year_id = ay.id
         AND lower(COALESCE(snapshot.status, 'active')) = 'active'
    `;

    const params = [actor.staffId, fromDate, toDate, standardFilter];

    const [methodRes, accountRes, categoryRes, refundRes, ledgerRes] = await Promise.all([
        db.query(
            `WITH tender_rows AS (
                SELECT COALESCE(sp.method, target.method) AS method,
                       target.id AS payment_id,
                       COALESCE(sp.amount, target.amount) AS tender_amount,
                       CASE WHEN sp.id IS NOT NULL AND target.amount > 0
                            THEN target.allocated_amount * (sp.amount / target.amount)
                            ELSE target.allocated_amount END AS allocated_amount,
                       CASE WHEN sp.id IS NOT NULL AND target.amount > 0
                            THEN target.unapplied_amount * (sp.amount / target.amount)
                            ELSE target.unapplied_amount END AS unapplied_amount,
                       CASE WHEN sp.id IS NOT NULL AND target.amount > 0
                            THEN target.refunded_amount * (sp.amount / target.amount)
                            ELSE target.refunded_amount END AS refunded_amount
                FROM finance_payments target
                ${baseJoin}
                LEFT JOIN finance_payment_splits sp ON target.method = 'split' AND sp.payment_id = target.id
                WHERE target.status = 'posted'
                  AND target.date >= $2::date AND target.date <= $3::date
                  ${stdCond} ${scopeCond}
             ), total_count AS (
                SELECT COUNT(DISTINCT payment_id)::int AS overall_payment_count FROM tender_rows
             )
             SELECT tender_rows.method,
                    COUNT(DISTINCT tender_rows.payment_id)::int AS payment_count,
                    COALESCE(SUM(tender_rows.tender_amount), 0)::numeric(12,2) AS total_amount,
                    COALESCE(SUM(tender_rows.allocated_amount), 0)::numeric(12,2) AS allocated_amount,
                    COALESCE(SUM(tender_rows.unapplied_amount), 0)::numeric(12,2) AS unapplied_amount,
                    COALESCE(SUM(tender_rows.refunded_amount), 0)::numeric(12,2) AS refunded_amount,
                    MAX(total_count.overall_payment_count)::int AS overall_payment_count
             FROM tender_rows
             CROSS JOIN total_count
             GROUP BY tender_rows.method
             ORDER BY tender_rows.method`,
            params,
        ),
        db.query(
            `SELECT COALESCE(pa.id::text, 'cash') AS account_id,
                    COALESCE(pa.account_holder || ' (' || upper(pa.account_type) || ')', 'Cash (By Hand)') AS account_name,
                    COALESCE(pa.account_type, 'cash') AS account_type,
                    pa.details,
                    COUNT(DISTINCT target.id)::int AS payment_count,
                    COALESCE(SUM(COALESCE(sp.amount, target.amount)), 0)::numeric(12,2) AS total_amount
             FROM finance_payments target
             ${baseJoin}
             LEFT JOIN finance_payment_splits sp ON target.method = 'split' AND sp.payment_id = target.id
             LEFT JOIN payment_accounts pa ON pa.id = COALESCE(sp.payment_account_id, target.payment_account_id)
             WHERE target.status = 'posted'
               AND target.date >= $2::date AND target.date <= $3::date
               ${stdCond} ${scopeCond}
             GROUP BY pa.id, pa.account_holder, pa.account_type, pa.details
             ORDER BY total_amount DESC, account_name`,
            params,
        ),
        db.query(
            `SELECT COALESCE(c.id::text, target.obligation_type) AS category_key,
                    COALESCE(c.name, CASE target.obligation_type WHEN 'monthly_fee' THEN 'Monthly Fees' WHEN 'opening_balance' THEN 'Opening Balances' ELSE initcap(replace(target.obligation_type, '_', ' ')) END) AS label,
                    target.obligation_type,
                    COUNT(*)::int AS item_count,
                    COALESCE(SUM(target.amount), 0) AS billed_amount,
                    COALESCE(SUM(target.paid_amount), 0) AS paid_amount,
                    COALESCE(SUM(target.balance), 0) AS outstanding_amount
             FROM finance_obligations target
             ${baseJoin}
             LEFT JOIN charge_categories c ON c.id = target.category_id
             WHERE target.voided_at IS NULL
               AND target.approval_status = 'approved'
               AND target.due_date >= $2::date AND target.due_date <= $3::date
               ${stdCond} ${scopeCond}
             GROUP BY c.id, c.name, target.obligation_type
             ORDER BY billed_amount DESC, label`,
            params,
        ),
        db.query(
            `SELECT COALESCE(SUM(target.amount), 0) AS refunded_total, COUNT(*)::int AS refund_count
             FROM finance_credit_refunds target
             ${baseJoin}
             WHERE target.refund_date >= $2::date AND target.refund_date <= $3::date
               ${stdCond} ${scopeCond}`,
            params,
        ).catch((err: any) => (err?.code === '42P01' ? { rows: [{ refunded_total: '0', refund_count: 0 }] } : Promise.reject(err))),
        db.query(
            `WITH period_rows AS (
                SELECT target.id, 'payment'::text AS entry_type, target.student_id, s.name AS student_name,
                       s.status AS enrollment_status,
                       COALESCE(p.standard, s.standard) AS standard,
                       COALESCE(target.receipt_number, 'Payment') AS reference,
                       target.written_receipt_number,
                       target.fee_receipt_number,
                       target.fee_receipt_book_number,
                       CASE
                         WHEN target.notes IS NOT NULL AND btrim(target.notes) <> '' THEN target.notes
                         WHEN target.method = 'split' THEN COALESCE((
                             SELECT string_agg(
                                 CASE WHEN sp.method = 'cash' THEN 'BY HAND' ELSE upper(sp.method) END ||
                                 COALESCE(' · ' || spa.account_holder, '') ||
                                 ' ₹' || trim(to_char(sp.amount, 'FM999,999,990.##')),
                                 ' + ' ORDER BY sp.created_at, sp.id
                             )
                             FROM finance_payment_splits sp
                             LEFT JOIN payment_accounts spa ON spa.id = sp.payment_account_id
                             WHERE sp.payment_id = target.id
                         ), 'SPLIT')
                         ELSE upper(target.method) || COALESCE(' · ' || pa.account_holder, '')
                       END AS description,
                       upper(target.method) AS method_or_category,
                       target.amount, target.allocated_amount, target.unapplied_amount,
                       target.date::text AS entry_date, target.created_at, st.name AS actor_name
                FROM finance_payments target
                ${baseJoin}
                LEFT JOIN payment_accounts pa ON pa.id = target.payment_account_id
                LEFT JOIN staff st ON st.id = target.recorded_by
                WHERE target.status = 'posted'
                  AND target.date >= $2::date AND target.date <= $3::date
                  ${stdCond} ${scopeCond}

                UNION ALL

                SELECT target.id, 'refund'::text AS entry_type, target.student_id, s.name AS student_name,
                       s.status AS enrollment_status,
                       COALESCE(p.standard, s.standard) AS standard,
                       COALESCE(target.reference_number, 'Credit Refund') AS reference,
                       NULL::text AS written_receipt_number,
                       NULL::bigint AS fee_receipt_number,
                       NULL::bigint AS fee_receipt_book_number,
                       target.reason AS description,
                       upper(target.method) || ' REFUND' AS method_or_category,
                       target.amount, 0::numeric AS allocated_amount, 0::numeric AS unapplied_amount,
                       target.refund_date::text AS entry_date, target.created_at, st.name AS actor_name
                FROM finance_credit_refunds target
                ${baseJoin}
                LEFT JOIN staff st ON st.id = target.refunded_by
                WHERE target.refund_date >= $2::date AND target.refund_date <= $3::date
                  ${stdCond} ${scopeCond}

                UNION ALL

                SELECT target.id, target.obligation_type::text AS entry_type, target.student_id, s.name AS student_name,
                       s.status AS enrollment_status,
                       COALESCE(p.standard, s.standard) AS standard,
                       target.service_month::text AS reference,
                       NULL::text AS written_receipt_number,
                       NULL::bigint AS fee_receipt_number,
                       NULL::bigint AS fee_receipt_book_number,
                       target.description,
                       COALESCE(c.name, initcap(replace(target.obligation_type, '_', ' '))) AS method_or_category,
                       target.amount, target.paid_amount AS allocated_amount, target.balance AS unapplied_amount,
                       target.due_date::text AS entry_date, target.created_at, st.name AS actor_name
                FROM finance_obligations target
                ${baseJoin}
                LEFT JOIN charge_categories c ON c.id = target.category_id
                LEFT JOIN staff st ON st.id = target.created_by
                WHERE target.voided_at IS NULL
                  AND target.approval_status = 'approved'
                  AND target.due_date >= $2::date AND target.due_date <= $3::date
                  ${stdCond} ${scopeCond}
             )
             SELECT * FROM period_rows ORDER BY entry_date DESC, created_at DESC LIMIT $5`,
            [...params, limit],
        ),
    ]);

    const totalCollected = methodRes.rows.reduce((s, r) => s + Number(r.total_amount || 0), 0);
    const totalBilled = categoryRes.rows.reduce((s, r) => s + Number(r.billed_amount || 0), 0);
    const totalRefunded = Number(refundRes.rows[0]?.refunded_total || 0);

    return {
        period: { from_date: fromDate, to_date: toDate, standard: standardFilter || null, student_group: studentGroup },
        totals: {
            collected_amount: Number(totalCollected.toFixed(2)),
            billed_amount: Number(totalBilled.toFixed(2)),
            refunded_amount: Number(totalRefunded.toFixed(2)),
            net_collected: Number((totalCollected - totalRefunded).toFixed(2)),
            payment_count: Number(methodRes.rows[0]?.overall_payment_count || 0),
        },
        by_method: methodRes.rows,
        by_account: accountRes.rows,
        by_category: categoryRes.rows,
        transactions: ledgerRes.rows,
    };
}

export function requestActor(req: Request) {
    const actor = (req as Request & { financeActor?: FinanceActor }).financeActor;
    if (!actor) throw new FinanceError(500, 'Finance actor context is missing.', 'FINANCE_CONTEXT_MISSING');
    return actor;
}

