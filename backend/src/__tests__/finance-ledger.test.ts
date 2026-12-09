import assert from 'node:assert/strict';
import { db } from '../config/db';
import { allocateOldestFirst, moneyToPaise, paiseToMoney } from '../utils/finance-money';
import { buildFinanceAccessProfile, buildLedgerViewAccessProfile } from '../modules/finance/finance.scope';
import { findPermission } from '../modules/finance/finance.auth';
import {
    addOpeningBalances,
    applyStudentCredit,
    createBatchCharge,
    createStudentMonthlyFee,
    currentMonthlyFees,
    getStudentMonthlyFeeQuote,
    grantPermissions,
    recordPayment,
    refundStudentCredit,
    replacePayment,
    workspace,
} from '../modules/finance/finance.service';
import { resolvePaymentTenders, resolveWrittenFeeReceipt } from '../modules/finance/finance.validation';
import { publishMonthlyFees } from '../modules/finance/finance.billing';
import type { FinanceActor, FinancePermission } from '../modules/finance/finance.types';

function permission(
    capability: FinancePermission['capability'],
    studentScope: FinancePermission['student_scope'],
    categoryId: string | null = null,
): FinancePermission {
    return {
        id: `${capability}:${studentScope}:${categoryId || 'none'}`,
        staff_id: 'staff-1',
        capability,
        category_id: categoryId,
        student_scope: studentScope,
        amount_limit: null,
        valid_from: null,
        valid_until: null,
        granted_by: null,
        revoked_at: null,
    };
}

assert.equal(moneyToPaise('7450'), 745_000);
assert.equal(moneyToPaise('0.05'), 5);
assert.equal(paiseToMoney(745_005), '7450.05');
assert.throws(() => moneyToPaise('1.001'), /no more than 2 decimal places/);
assert.throws(() => moneyToPaise('-1'), /valid amount/);

const allocation = allocateOldestFirst([
    { id: 'newer-high-priority', balance: '10.00', due_date: '2026-08-10', allocation_priority: 1 },
    { id: 'older-low-priority', balance: '5.00', due_date: '2026-08-01', allocation_priority: 100 },
    { id: 'newer-low-priority', balance: '20.00', due_date: '2026-08-10', allocation_priority: 50 },
], moneyToPaise('17.35'));
assert.deepEqual(allocation.allocations.map(item => [item.obligation_id, item.amount]), [
    ['older-low-priority', '5.00'],
    ['newer-high-priority', '10.00'],
    ['newer-low-priority', '2.35'],
]);
assert.equal(allocation.allocated, '17.35');
assert.equal(allocation.unapplied, '0.00');

const medical = '00000000-0000-4000-8000-000000000001';
const store = '00000000-0000-4000-8000-000000000002';
const mixed = buildFinanceAccessProfile([
    permission('ledger:view', 'assigned'),
    permission('charge:create', 'all', medical),
    permission('charge:create', 'assigned', store),
], false);
assert.equal(mixed.fullLedger, true);
assert.equal(mixed.fullLedgerAllStudents, false);
assert.equal(mixed.allStudentChargeAccess, true);
assert.equal(mixed.assignedStudentChargeAccess, true);

const ledgerOnly = buildLedgerViewAccessProfile([
    permission('ledger:view', 'assigned'),
    permission('payment:collect', 'all'),
], false);
assert.equal(ledgerOnly.fullLedger, true);
assert.equal(ledgerOnly.fullLedgerAllStudents, false);
assert.equal(buildLedgerViewAccessProfile([permission('ledger:view', 'all')], false).fullLedgerAllStudents, true);
assert.equal(buildLedgerViewAccessProfile([], true).fullLedgerAllStudents, true);

const actor: FinanceActor = {
    userId: '00000000-0000-4000-8000-000000000010',
    staffId: '00000000-0000-4000-8000-000000000011',
    role: 'mentor',
    name: 'Mentor',
    email: 'mentor@example.com',
    ipAddress: null,
};

async function runQueryRegressions() {
    const originalQuery = db.query;
    try {
        let permissionLookupSql = '';
        let permissionLookupParams: any[] = [];
        db.query = async (sql: string, params?: any[]) => {
            permissionLookupSql = sql;
            permissionLookupParams = params || [];
            return { rows: [], rowCount: 0 } as any;
        };
        await findPermission(actor, 'charge:create', medical);
        assert.match(permissionLookupSql, /category_id IS NULL OR category_id = \$3::uuid/);
        assert.equal(permissionLookupParams[0], actor.staffId);
        assert.equal(permissionLookupParams[1], 'charge:create');
        assert.equal(permissionLookupParams[2], medical);
        assert.match(String(permissionLookupParams[3]), /^\d{4}-\d{2}-\d{2}$/);

        const assignedLedgerPermission = permission('ledger:view', 'assigned');
        let currentFeesSql = '';
        let currentFeesParams: any[] = [];
        let permissionQueryCount = 0;
        db.query = async (sql: string, params?: any[]) => {
            if (sql.includes('FROM finance_staff_permissions')) {
                permissionQueryCount += 1;
                return { rows: [assignedLedgerPermission], rowCount: 1 } as any;
            }
            currentFeesSql = sql;
            currentFeesParams = params || [];
            return { rows: [], rowCount: 0 } as any;
        };

        await currentMonthlyFees(actor);
        assert.match(currentFeesSql, /student_year_snapshots snapshot/);
        assert.match(currentFeesSql, /\$3::boolean OR CASE/);
        assert.equal(currentFeesParams[1], actor.staffId);
        assert.equal(currentFeesParams[2], false);
        assert.equal(permissionQueryCount, 1);

        let summarySql = '';
        let recentSql = '';
        db.query = async (sql: string) => {
            if (sql.includes('FROM finance_staff_permissions')) return { rows: [], rowCount: 0 } as any;
            if (sql.includes('AS expected')) {
                summarySql = sql;
                return { rows: [{ expected: '100.00', collected: '50.00', outstanding: '50.00', pending: '50.00', overdue: '0', students_due: '1', credits: '0' }], rowCount: 1 } as any;
            }
            if (sql.includes('WITH recent AS')) recentSql = sql;
            return { rows: [], rowCount: 0 } as any;
        };

        await workspace({ ...actor, role: 'admin' }, { month: '2026-08', limit: 1 });
        assert.match(summarySql, /FROM finance_payments p/);
        assert.match(summarySql, /p\.status = 'posted'/);
        assert.match(summarySql, /p\.date >= \$2::date/);
        assert.match(summarySql, /p\.date < \(\$2::date \+ INTERVAL '1 month'\)/);
        assert.doesNotMatch(summarySql, /SUM\(paid_amount\).*AS collected/s);
        assert.match(recentSql, /WHERE p\.status = 'posted'/);
    } finally {
        db.query = originalQuery;
    }
}

async function runMonthlyFeeAndOpeningBalanceTests() {
    const originalQuery = db.query;
    const originalGetClient = db.getClient;
    const managerActor = {
        userId: '11111111-1111-4111-8111-111111111111',
        staffId: '11111111-1111-4111-8111-111111111111',
        role: 'admin',
        name: 'Admin Test',
        email: 'admin@test.local',
        ipAddress: '127.0.0.1',
    };
    const staffActor = {
        userId: '22222222-2222-4222-8222-222222222222',
        staffId: '22222222-2222-4222-8222-222222222222',
        role: 'staff',
        name: 'Staff Test',
        email: 'staff@test.local',
        ipAddress: '127.0.0.1',
    };

    const insertedObligations: Array<{ sql: string; params: any[] }> = [];
    let mockExistingMonthlyFee: Record<string, any> | null = null;
    let mockOpenItemsForAccount: Array<Record<string, any>> = [];

    const mockSqlRouter = async (sql: string, params: any[] = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM students')) {
            return { rows: [{ adm_no: 'R292', name: 'IBRAHIM BADUSHA', status: 'active', standard: '8th', division: 'A', photo_url: null }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_staff_permissions')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM finance_fee_schedules fs')) {
            return { rows: [{ id: 'sched-1', name: 'Base 8th Fee', amount: '8000.00', effective_from: '2026-08-01' }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_student_fee_agreements a')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('WHERE idempotency_key = $1')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes("obligation_type = 'monthly_fee'") && sql.includes('FROM finance_obligations')) {
            return { rows: mockExistingMonthlyFee ? [mockExistingMonthlyFee] : [], rowCount: mockExistingMonthlyFee ? 1 : 0 } as any;
        }
        if (sql.includes('INSERT INTO finance_obligations')) {
            insertedObligations.push({ sql, params });
            const isOpening = sql.includes("'opening_balance'");
            const row = isOpening
                ? { id: 'obl-ob-1', student_id: params[0], obligation_type: 'opening_balance', type: 'opening_balance', description: params[2], amount: params[3], paid_amount: '0.00', balance: params[3], due_date: params[4], service_month: params[5], status: 'open' }
                : { id: 'obl-mf-1', student_id: params[0], obligation_type: 'monthly_fee', type: 'monthly_fee', description: params[1], amount: params[2], paid_amount: '0.00', balance: params[2], service_month: params[3], due_date: params[4], status: 'open' };
            mockOpenItemsForAccount = [row];
            return { rows: [row], rowCount: 1 } as any;
        }
        if (sql.includes('INSERT INTO finance_audit_events') || sql.includes('INSERT INTO parent_notifications') || sql.includes('FROM student_parent_devices')) {
            return { rows: [], rowCount: 0 } as any;
        }
        if (sql.includes('FROM finance_obligations o')) {
            return { rows: mockOpenItemsForAccount, rowCount: mockOpenItemsForAccount.length } as any;
        }
        return { rows: [], rowCount: 0 } as any;
    };

    try {
        db.query = mockSqlRouter as any;
        db.getClient = (async () => ({ query: mockSqlRouter, release() {} })) as any;

        // 1. Non-manager staff cannot quote/create per-student monthly fees
        await assert.rejects(
            () => getStudentMonthlyFeeQuote(staffActor, 'R292', '2026-07'),
            /Only finance administrators/i,
        );
        await assert.rejects(
            () => createStudentMonthlyFee(staffActor, { student_id: 'R292', month: '2026-07' }),
            /Only finance administrators/i,
        );

        // 2. Earlier month quote falls back cleanly to latest active schedule
        const quote = await getStudentMonthlyFeeQuote(managerActor, 'R292', '2026-07');
        assert.equal(quote.month, '2026-07');
        assert.equal(quote.due_date, '2026-07-10');
        assert.equal(quote.suggested_amount, '8000.00');
        assert.equal(quote.existing_obligation, null);

        // 3. Create single-student monthly fee for earlier month (2026-07)
        const created = await createStudentMonthlyFee(managerActor, {
            student_id: 'R292',
            month: '2026-07',
            amount: '7500',
            due_date: '2026-07-15',
            idempotency_key: 'smf-test-2026-07',
        });
        assert.equal(created.duplicate, false);
        assert.equal(insertedObligations.length, 1);
        assert.equal(insertedObligations[0].params[2], '7500.00');
        assert.equal(insertedObligations[0].params[3], '2026-07-01');
        assert.equal(insertedObligations[0].params[4], '2026-07-15');
        assert.ok(created.account);

        // 4. Reject duplicate monthly fee for the same student and month
        mockExistingMonthlyFee = { id: 'obl-mf-1', amount: '7500.00', paid_amount: '0.00', balance: '7500.00', status: 'open' };
        await assert.rejects(
            () => createStudentMonthlyFee(managerActor, {
                student_id: 'R292',
                month: '2026-07',
                amount: '7500',
                idempotency_key: 'smf-test-2026-07-dup',
            }),
            /already has a monthly fee/i,
        );

        // 5. Posting a single-student opening balance returns refreshed account with open_items
        const obResult = await addOpeningBalances(managerActor, {
            as_of_date: '2026-12-08',
            entries: [{ student_id: 'R292', amount: '25000', description: 'Opening due' }],
            idempotency_key: 'ob-test-r292',
        });
        assert.equal(obResult.created_count, 1);
        assert.ok(obResult.account);
        assert.equal(obResult.account?.open_items?.[0]?.obligation_type, 'opening_balance');
        assert.equal(obResult.account?.open_items?.[0]?.balance, '25000.00');
    } finally {
        db.query = originalQuery;
        db.getClient = originalGetClient;
    }
}

async function runFinance20Tests() {
    const originalQuery = db.query;
    const originalGetClient = db.getClient;
    const managerActor = {
        userId: '11111111-1111-4111-8111-111111111111',
        staffId: '11111111-1111-4111-8111-111111111111',
        role: 'admin',
        name: 'Admin Test',
        email: 'admin@test.local',
        ipAddress: '127.0.0.1',
    };

    const queries: Array<{ sql: string; params: any[] }> = [];
    const mockRouter = async (sql: string, params: any[] = []) => {
        queries.push({ sql, params });
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 } as any;
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM finance_audit_events')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM staff WHERE id = $1')) return { rows: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Mentor', role: 'staff' }], rowCount: 1 } as any;
        if (sql.includes('FROM finance_staff_permissions')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('INSERT INTO finance_staff_permissions')) {
            return { rows: [{ id: 'perm-1', staff_id: params[0], capability: params[1], category_id: params[2], student_scope: params[3] }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_payments') && sql.includes('unapplied_amount > 0')) {
            return { rows: [{ id: 'pay-adv-1', unapplied_amount: '5000.00' }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_obligations') && sql.includes("status IN ('open', 'partial')")) {
            return { rows: [{ id: 'obl-1', balance: '3000.00', due_date: '2026-12-10', allocation_priority: 10 }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_credit_refunds')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('INSERT INTO finance_credit_refunds')) return { rows: [{ id: 'ref-1' }], rowCount: 1 } as any;
        if (sql.includes('FROM charge_categories WHERE id = $1')) {
            return { rows: [{ id: params[0], name: 'Exam Fees', allocation_priority: 100, requires_approval: false }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM students') && sql.includes('academic_student_placements')) {
            return { rows: [{ adm_no: 'R292', name: 'Test', status: 'active' }, { adm_no: 'R399', name: 'Test 2', status: 'active' }], rowCount: 2 } as any;
        }
        if (sql.includes('INSERT INTO finance_obligations') && sql.includes('unnest')) {
            return { rows: [{ id: 'batch-1', student_id: 'R292' }, { id: 'batch-2', student_id: 'R399' }], rowCount: 2 } as any;
        }
        if (sql.includes('FROM students')) {
            return { rows: [{ adm_no: 'R292', name: 'IBRAHIM BADUSHA', status: 'active', standard: '8th', division: 'A', photo_url: null }], rowCount: 1 } as any;
        }
        return { rows: [], rowCount: 0 } as any;
    };

    try {
        db.query = mockRouter as any;
        db.getClient = (async () => ({ query: mockRouter, release() {} })) as any;

        // 1. Granting charge:create with category_id = null (All categories) succeeds cleanly
        const permRes = await grantPermissions(managerActor, {
            staff_id: '33333333-3333-4333-8333-333333333333',
            capability: 'charge:create',
            student_scope: 'assigned',
        });
        assert.equal(permRes.permissions[0].category_id, null);

        // 2. Apply existing advance credit to open obligation
        const creditRes = await applyStudentCredit(managerActor, {
            student_id: 'R292',
            idempotency_key: 'apply-cred-test-1',
        });
        assert.equal(creditRes.applied_amount, '3000.00');
        assert.equal(creditRes.allocation_count, 1);

        // 3. Refund advance credit fails cleanly if exceeding available credit, succeeds within balance
        await assert.rejects(
            () => refundStudentCredit(managerActor, {
                student_id: 'R292',
                amount: '6000',
                method: 'cash',
                reason: 'Graduation refund',
                idempotency_key: 'ref-over-test',
            }),
            /exceeds student advance credit balance/i,
        );
        const refundRes = await refundStudentCredit(managerActor, {
            student_id: 'R292',
            amount: '2000',
            method: 'cash',
            reason: 'Graduation refund',
            idempotency_key: 'ref-ok-test',
        });
        assert.equal(refundRes.refunded_amount, '2000.00');
        assert.equal(refundRes.refund_count, 1);

        // 4. Batch charge for standard inserts for all matching active students
        const batchRes = await createBatchCharge(managerActor, {
            scope_type: 'standard',
            standard: '8th',
            category_id: '00000000-0000-4000-8000-000000000001',
            amount: '500',
            description: 'Term Exam Fee',
            idempotency_key: 'batch-exam-8th',
        });
        assert.equal(batchRes.targeted_count, 2);
        assert.equal(batchRes.created_count, 2);
    } finally {
        db.query = originalQuery;
        db.getClient = originalGetClient;
    }
}

async function runSplitTendersAndBookReceiptTests() {
    const accA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const accB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
    const oblMonthly = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

    // 1. resolvePaymentTenders validates split arithmetic & rejects mismatches
    assert.throws(
        () => resolvePaymentTenders({
            amount: '80400',
            splits: [
                { method: 'bank', payment_account_id: accA, amount: '50000' },
                { method: 'bank', payment_account_id: accB, amount: '30000' },
            ],
        }, 8_040_000),
        /must equal the total amount received/i,
    );
    assert.throws(
        () => resolvePaymentTenders({
            amount: '500',
            splits: [
                { method: 'cash', payment_account_id: accA, amount: '250' },
                { method: 'cash', amount: '250' },
            ],
        }, 50_000),
        /cannot select a bank or UPI account/i,
    );

    const parsedSplit = resolvePaymentTenders({
        amount: '80400',
        splits: [
            { method: 'bank', payment_account_id: accA, amount: '50000', reference_number: 'UTR-1' },
            { method: 'cash', amount: '30400' },
        ],
    }, 8_040_000);
    assert.equal(parsedSplit.method, 'split');
    assert.equal(parsedSplit.paymentAccountId, null);
    assert.equal(parsedSplit.isSplit, true);
    assert.equal(parsedSplit.splits.length, 2);

    const singleSplit = resolvePaymentTenders({
        amount: '5000',
        splits: [{ method: 'upi', payment_account_id: accA, amount: '5000' }],
    }, 500_000);
    assert.equal(singleSplit.method, 'upi');
    assert.equal(singleSplit.paymentAccountId, accA);
    assert.equal(singleSplit.isSplit, false);

    // 2. recordPayment & replacePayment persist written_receipt_number & finance_payment_splits
    const originalQuery = db.query;
    const originalGetClient = db.getClient;
    const managerActor: FinanceActor = {
        userId: '11111111-1111-4111-8111-111111111111',
        staffId: '11111111-1111-4111-8111-111111111111',
        role: 'admin',
        name: 'Admin Test',
        email: 'admin@test.local',
        ipAddress: '127.0.0.1',
    };

    const insertedPayments: any[] = [];
    const insertedSplits: any[] = [];
    const mockRouter = async (sql: string, params: any[] = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM finance_staff_permissions')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('WHERE idempotency_key = $1')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM students')) {
            return { rows: [{ adm_no: 'R292', name: 'IBRAHIM BADUSHA', status: 'active', standard: '8th', division: 'A', photo_url: null }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM payment_accounts WHERE id = ANY')) {
            return {
                rows: [
                    { id: accA, account_type: 'bank', account_holder: 'Trust Main' },
                    { id: accB, account_type: 'upi', account_holder: 'Hostel UPI' },
                ],
                rowCount: 2,
            } as any;
        }
        if (sql.includes('FROM finance_obligations') && sql.includes('FOR UPDATE')) {
            return { rows: [{ id: oblMonthly, balance: '80400.00', due_date: '2026-09-10', allocation_priority: 10 }], rowCount: 1 } as any;
        }
        if (sql.includes('INSERT INTO finance_payments')) {
            insertedPayments.push({ sql, params });
            const row = {
                id: `99999999-9999-4999-8999-99999999999${insertedPayments.length}`,
                student_id: params[0],
                amount: params[1],
                allocated_amount: params[2],
                unapplied_amount: params[3],
                method: params[4],
                payment_account_id: params[5],
                receipt_number: params[6] || `RQ-2612-000${insertedPayments.length}`,
                written_receipt_number: params[7],
                fee_receipt_number: params[8],
                fee_receipt_book_number: params[9],
                date: params[10],
                status: 'posted',
            };
            return { rows: [row], rowCount: 1 } as any;
        }
        if (sql.includes('INSERT INTO finance_payment_splits')) {
            insertedSplits.push(params);
            return { rows: [], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_payment_splits sp')) {
            return {
                rows: insertedSplits.map((s, idx) => ({
                    id: `sp-${idx + 1}`,
                    method: s[1],
                    payment_account_id: s[2],
                    account_name: s[2] === accA ? 'Trust Main' : s[2] === accB ? 'Hostel UPI' : null,
                    amount: s[3],
                    reference_number: s[4],
                })),
                rowCount: insertedSplits.length,
            } as any;
        }
        if (sql.includes('SELECT * FROM finance_payments WHERE id = $1 FOR UPDATE')) {
            return {
                rows: [{
                    id: params[0],
                    student_id: 'R292',
                    amount: '80400.00',
                    status: 'posted',
                    allocation_status: 'strict',
                    refunded_amount: '0.00',
                    receipt_number: 'RQ-2612-0001',
                    written_receipt_number: '6801/137',
                    fee_receipt_number: 6801,
                    fee_receipt_book_number: 137,
                }],
                rowCount: 1,
            } as any;
        }
        if (sql.includes('FROM finance_payment_allocations a') && sql.includes('FOR UPDATE OF o')) {
            return { rows: [{ obligation_id: oblMonthly, amount: '80400.00' }], rowCount: 1 } as any;
        }
        if (sql.includes('UPDATE finance_obligations')) {
            return { rows: [{ id: oblMonthly }], rowCount: 1 } as any;
        }
        return { rows: [], rowCount: 0 } as any;
    };

    try {
        db.query = mockRouter as any;
        db.getClient = (async () => ({ query: mockRouter, release() {} })) as any;

        // 1b. resolveWrittenFeeReceipt enforces numbers-only receipt & computes book ceil(n/50)
        assert.deepEqual(resolveWrittenFeeReceipt({ fee_receipt_number: '6801' }), {
            feeReceiptNumber: 6801,
            feeReceiptBookNumber: 137,
            writtenReceiptNumber: '6801/137',
            provided: true,
        });
        assert.deepEqual(resolveWrittenFeeReceipt({ fee_receipt_number: '6851' }), {
            feeReceiptNumber: 6851,
            feeReceiptBookNumber: 138,
            writtenReceiptNumber: '6851/138',
            provided: true,
        });
        assert.deepEqual(resolveWrittenFeeReceipt({ written_receipt_number: '7532/151' }), {
            feeReceiptNumber: 7532,
            feeReceiptBookNumber: 151,
            writtenReceiptNumber: '7532/151',
            provided: true,
        });
        assert.throws(
            () => resolveWrittenFeeReceipt({ fee_receipt_number: 'Sep-6801' }),
            /must contain numbers only/i,
        );

        const rec = await recordPayment(managerActor, {
            student_id: 'R292',
            amount: '80400',
            method: 'split',
            fee_receipt_number: '6801',
            splits: [
                { method: 'bank', payment_account_id: accA, amount: '50000', reference_number: 'UTR-A' },
                { method: 'upi', payment_account_id: accB, amount: '30400', reference_number: 'UTR-B' },
            ],
            allocations: [{ obligation_id: oblMonthly, amount: '80400' }],
            idempotency_key: 'split-test-1',
        });
        assert.equal(rec.payment.method, 'split');
        assert.equal(rec.payment.written_receipt_number, '6801/137');
        assert.equal(rec.payment.fee_receipt_number, 6801);
        assert.equal(rec.payment.fee_receipt_book_number, 137);
        assert.equal(insertedSplits.length, 2);
        assert.equal(rec.payment.splits.length, 2);

        insertedSplits.length = 0;
        const rep = await replacePayment(managerActor, rec.payment.id, {
            amount: '80400',
            date: '2026-12-08',
            method: 'split',
            reason: 'Adjusted book number & cash split',
            splits: [
                { method: 'bank', payment_account_id: accA, amount: '50000' },
                { method: 'cash', amount: '30400' },
            ],
            allocations: [{ obligation_id: oblMonthly, amount: '80400' }],
            idempotency_key: 'split-edit-1',
        });
        assert.equal(rep.payment.method, 'split');
        assert.equal(rep.payment.written_receipt_number, '6801/137');
        assert.equal(rep.payment.fee_receipt_number, 6801);
        assert.equal(rep.payment.fee_receipt_book_number, 137);
        assert.equal(insertedSplits.length, 2);
    } finally {
        db.query = originalQuery;
        db.getClient = originalGetClient;
    }
}

async function runMonthlyPublishSqlTest() {
    const originalQuery = db.query;
    const originalGetClient = db.getClient;
    const managerActor: FinanceActor = {
        userId: '11111111-1111-4111-8111-111111111111',
        staffId: '11111111-1111-4111-8111-111111111111',
        role: 'admin',
        name: 'Admin Test',
        email: 'admin@test.local',
        ipAddress: '127.0.0.1',
    };

    let insertObligationsSql = '';
    const mockRouter = async (sql: string) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 } as any;
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM finance_billing_runs WHERE idempotency_key')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('WHERE fee_schedule_id IS NULL')) return { rows: [{ count: 0, student_ids: [] }], rowCount: 1 } as any;
        if (sql.includes('WHERE fee_schedule_id IS NOT NULL') && sql.includes('SELECT COUNT')) return { rows: [{ count: 132 }], rowCount: 1 } as any;
        if (sql.includes('INSERT INTO finance_billing_runs')) {
            return { rows: [{ id: '99999999-9999-4999-8999-999999999991', service_month: '2026-06-01', status: 'publishing' }], rowCount: 1 } as any;
        }
        if (sql.includes('INSERT INTO finance_obligations')) {
            insertObligationsSql = sql;
            return { rows: [{ id: 'obl-1', student_id: 'R101', amount: '8000.00' }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_obligations') && sql.includes('billing_run_id')) {
            return { rows: [{ student_count: 132, total_amount: '1037000.00' }], rowCount: 1 } as any;
        }
        if (sql.includes('UPDATE finance_billing_runs')) {
            return { rows: [{ id: '99999999-9999-4999-8999-999999999991', status: 'published', student_count: 132, total_amount: '1037000.00' }], rowCount: 1 } as any;
        }
        return { rows: [], rowCount: 0 } as any;
    };

    try {
        db.query = mockRouter as any;
        db.getClient = (async () => ({ query: mockRouter, release() {} })) as any;

        const out = await publishMonthlyFees(managerActor, {
            month: '2026-06',
            due_date: '2026-06-10',
            idempotency_key: 'publish-jun-2026-test',
        });
        assert.equal(out.run.status, 'published');
        assert.match(insertObligationsSql, /\$3::uuid/);
        assert.match(insertObligationsSql, /\(\$3::uuid\)::text/);
        assert.doesNotMatch(insertObligationsSql, /\|\|\s*\$3::text/);
    } finally {
        db.query = originalQuery;
        db.getClient = originalGetClient;
    }
}

async function runBackdatedConfirmationSelectionTest() {
    const originalQuery = db.query;
    const originalGetClient = db.getClient;
    const managerActor: FinanceActor = {
        userId: '11111111-1111-4111-8111-111111111111',
        staffId: '11111111-1111-4111-8111-111111111111',
        role: 'admin',
        name: 'Admin Test',
        email: 'admin@test.local',
        ipAddress: '127.0.0.1',
    };
    const existingDecId = 'c5e90d90-90b5-4818-a605-88f127de2745';
    const createdJulyId = '8b097366-2e7b-4c43-8693-1d273938bb75';
    const accUpi = '33333333-3333-4333-8333-333333333333';
    const oblAdmission = '44444444-4444-4444-8444-444444444444';
    let duplicateCheckSql = '';
    let duplicateHit = false;

    const existingDecPayment = {
        id: existingDecId,
        student_id: 'R438',
        amount: '8000.00',
        allocated_amount: '8000.00',
        unapplied_amount: '0.00',
        method: 'upi',
        payment_account_id: accUpi,
        account_name: 'Hafiz Siraj Adany',
        account_type: 'upi',
        receipt_number: 'RQ-2612-0023',
        written_receipt_number: '7524/151',
        fee_receipt_number: 7524,
        fee_receipt_book_number: 151,
        date: '2026-12-02',
        status: 'posted',
        allocations: [],
        splits: [],
    };
    let createdJulyPayment: any = null;

    const mockRouter = async (sql: string, params: any[] = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM finance_staff_permissions')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('WHERE idempotency_key = $1')) {
            duplicateCheckSql = sql;
            if (duplicateHit && createdJulyPayment) {
                return { rows: [{ ...createdJulyPayment, same_request: true }], rowCount: 1 } as any;
            }
            return { rows: [], rowCount: 0 } as any;
        }
        if (sql.includes('FROM students')) {
            return { rows: [{ adm_no: 'R438', name: 'RAAHIL SARFARAZ KHAN', status: 'active', standard: '6th', division: 'A', photo_url: null, phone: '+918828321285' }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM payment_accounts WHERE id = ANY')) {
            return { rows: [{ id: accUpi, account_type: 'upi', account_holder: 'Hafiz Siraj Adany' }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_obligations') && sql.includes('FOR UPDATE')) {
            return { rows: [{ id: oblAdmission, balance: '20000.00', due_date: '2026-05-18', allocation_priority: 5 }], rowCount: 1 } as any;
        }
        if (sql.includes('INSERT INTO finance_payments')) {
            createdJulyPayment = {
                id: createdJulyId,
                student_id: params[0],
                amount: params[1],
                allocated_amount: params[2],
                unapplied_amount: params[3],
                method: params[4],
                payment_account_id: params[5],
                account_name: 'Hafiz Siraj Adany',
                account_type: 'upi',
                receipt_number: params[6] || 'RQ-2607-0261',
                written_receipt_number: params[7],
                fee_receipt_number: params[8],
                fee_receipt_book_number: params[9],
                date: params[10],
                status: 'posted',
                allocations: [{ obligation_id: oblAdmission, amount: '20000.00', description: 'Admission Fee' }],
                splits: [],
            };
            duplicateHit = true;
            return { rows: [createdJulyPayment], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_payments p')) {
            return { rows: [existingDecPayment, ...(createdJulyPayment ? [createdJulyPayment] : [])], rowCount: createdJulyPayment ? 2 : 1 } as any;
        }
        return { rows: [], rowCount: 0 } as any;
    };

    try {
        db.query = mockRouter as any;
        db.getClient = (async () => ({ query: mockRouter, release() {} })) as any;

        const out = await recordPayment(managerActor, {
            student_id: 'R438',
            amount: '20000',
            method: 'upi',
            payment_account_id: accUpi,
            date: '2026-07-12',
            fee_receipt_number: '7018',
            allocations: [{ obligation_id: oblAdmission, amount: '20000' }],
            idempotency_key: 'backdated-r438-test',
        });
        assert.equal(out.duplicate, false);
        assert.equal(out.payment.id, createdJulyId);
        assert.equal(out.payment.date, '2026-07-12');
        assert.equal(out.account.student.phone, '+918828321285');
        assert.equal(out.account.payments[0].id, existingDecId);
        assert.equal(out.account.payments.find((p: any) => p.id === out.payment.id)?.receipt_number, 'RQ-2607-0261');

        const retry = await recordPayment(managerActor, {
            student_id: 'R438',
            amount: '20000',
            method: 'upi',
            payment_account_id: accUpi,
            date: '2026-07-12',
            fee_receipt_number: '7018',
            allocations: [{ obligation_id: oblAdmission, amount: '20000' }],
            idempotency_key: 'backdated-r438-test',
        });
        assert.equal(retry.duplicate, true);
        assert.equal(retry.payment.id, createdJulyId);
        assert.match(duplicateCheckSql, /date::text AS date/);
    } finally {
        db.query = originalQuery;
        db.getClient = originalGetClient;
    }
}

async function runAll() {
    await runQueryRegressions();
    await runMonthlyFeeAndOpeningBalanceTests();
    await runFinance20Tests();
    await runSplitTendersAndBookReceiptTests();
    await runMonthlyPublishSqlTest();
    await runBackdatedConfirmationSelectionTest();
}

runAll()
    .then(() => console.log('Finance ledger unit tests passed.'))
    .catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
