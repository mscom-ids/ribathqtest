import assert from 'node:assert/strict';
import { db } from '../config/db';
import { addReadmittedStudentToCurrentBilling, previewMonthlyFees } from '../modules/finance/finance.billing';
import {
    createCharge,
    createStudentMonthlyFee,
    evaluateMonthCampusEligibility,
    getMonthlyBillingGrid,
    getStudentDirectory,
    getStudentMonthlyFeeQuote,
    workspace,
} from '../modules/finance/finance.service';
import type { FinanceActor } from '../modules/finance/finance.types';
import {
    recordStudentAlumniExitPeriod,
    recordStudentReadmissionPeriod,
    type StudentCampusPeriod,
} from '../services/student-campus-periods.service';

const adminActor: FinanceActor = {
    userId: '11111111-1111-4111-8111-111111111111',
    staffId: '11111111-1111-4111-8111-111111111111',
    role: 'admin',
    name: 'Admin Tester',
    email: 'admin@test.local',
    ipAddress: '127.0.0.1',
};

function testCampusEligibilityHelper() {
    const periods: StudentCampusPeriod[] = [
        {
            id: 'p1',
            student_id: 'R189',
            started_on: '2021-06-30',
            ended_on: '2026-07-23',
            entry_type: 'backfill',
            exit_status: 'dropout',
            exit_reason: 'Family break',
            skip_start_month_billing: false,
        },
        {
            id: 'p2',
            student_id: 'R189',
            started_on: '2026-11-25',
            ended_on: null,
            entry_type: 'readmission',
            exit_status: null,
            exit_reason: null,
            skip_start_month_billing: false,
        },
    ];

    assert.deepEqual(evaluateMonthCampusEligibility(periods, 'active', '2026-07-01'), {
        onCampus: true,
        eligible: true,
        reason: null,
    });
    assert.deepEqual(evaluateMonthCampusEligibility(periods, 'active', '2026-08-01'), {
        onCampus: false,
        eligible: false,
        reason: 'Off campus (Alumni period)',
    });
    assert.deepEqual(evaluateMonthCampusEligibility(periods, 'active', '2026-10-01'), {
        onCampus: false,
        eligible: false,
        reason: 'Off campus (Alumni period)',
    });
    assert.deepEqual(evaluateMonthCampusEligibility(periods, 'active', '2026-11-01'), {
        onCampus: true,
        eligible: true,
        reason: null,
    });

    const skippedReturnPeriods: StudentCampusPeriod[] = [
        periods[0],
        { ...periods[1], skip_start_month_billing: true },
    ];
    assert.deepEqual(evaluateMonthCampusEligibility(skippedReturnPeriods, 'active', '2026-11-01'), {
        onCampus: false,
        eligible: false,
        reason: 'Return month skipped',
    });
    assert.deepEqual(evaluateMonthCampusEligibility(skippedReturnPeriods, 'active', '2026-12-01'), {
        onCampus: true,
        eligible: true,
        reason: null,
    });

    // Prior to initial admission
    assert.deepEqual(evaluateMonthCampusEligibility(periods, 'active', '2021-05-01'), {
        onCampus: false,
        eligible: false,
        reason: 'Prior to admission',
    });

    // Currently Alumni (never eligible for current/auto monthly billing)
    const alumniOnly: StudentCampusPeriod[] = [periods[0]];
    assert.deepEqual(evaluateMonthCampusEligibility(alumniOnly, 'dropout', '2026-07-01'), {
        onCampus: true,
        eligible: false,
        reason: 'Student is currently Alumni',
    });
    assert.deepEqual(evaluateMonthCampusEligibility(alumniOnly, 'dropout', '2026-08-01'), {
        onCampus: false,
        eligible: false,
        reason: 'Off campus (Alumni period)',
    });
}

async function testAlumniChargeAndMonthlyBlocking() {
    const originalQuery = db.query;
    const originalGetClient = db.getClient;

    const alumniStudent = {
        adm_no: 'R099',
        name: 'ALUMNUS TEST',
        status: 'completed',
        standard: '10th',
        division: 'A',
        photo_url: null,
        exit_date: '2026-03-31',
        leaving_date: '2026-03-31',
        admission_date: '2022-06-01',
    };
    const activeGapStudent = {
        adm_no: 'R189',
        name: 'MOHAMMED ANAS A',
        status: 'active',
        standard: '9th',
        division: 'A',
        photo_url: null,
        admission_date: '2021-06-30',
        exit_date: null,
    };

    const r189Periods: StudentCampusPeriod[] = [
        {
            id: 'cp-1',
            student_id: 'R189',
            started_on: '2021-06-30',
            ended_on: '2026-07-23',
            entry_type: 'backfill',
            exit_status: 'alumni',
            exit_reason: null,
            skip_start_month_billing: false,
        },
        {
            id: 'cp-2',
            student_id: 'R189',
            started_on: '2026-11-25',
            ended_on: null,
            entry_type: 'readmission',
            exit_status: null,
            exit_reason: null,
            skip_start_month_billing: true,
        },
    ];

    let createdObligation: any = null;
    let workspaceSqls: string[] = [];

    const mockRouter = async (sql: string, params: any[] = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 } as any;
        if (sql.includes("to_regclass('public.student_campus_periods')")) return { rows: [{ table_name: 'student_campus_periods' }], rowCount: 1 } as any;
        if (sql.includes('WITH student_access AS')) {
            workspaceSqls.push(sql);
            if (sql.includes('AS outstanding')) {
                return { rows: [{ ...alumniStudent, id: 'R099', student_id: 'R099', enrollment_status: 'completed', total_due: '1500.00' }], rowCount: 1 } as any;
            }
            return { rows: [{ active_outstanding: '5000.00', alumni_outstanding: '1500.00', alumni_total_count: 1 }], rowCount: 1 } as any;
        }
        if (sql.includes('WITH candidates AS')) {
            workspaceSqls.push(sql);
            return { rows: [{ student_count: 10, total_amount: '80000.00', eligible_count: 10, monthly_fee_total: '80000.00', existing_count: 0, exception_count: 0, unconfigured_count: 0 }], rowCount: 1 } as any;
        }
        if (
            sql.includes('FROM student_campus_periods')
            && Array.isArray(params)
            && (params[0] === 'R189' || (Array.isArray(params[0]) && params[0].includes('R189')))
        ) {
            return { rows: r189Periods, rowCount: r189Periods.length } as any;
        }
        if (sql.includes('FROM student_campus_periods')) {
            return { rows: [], rowCount: 0 } as any;
        }
        if (sql.includes('WITH ob_summary AS')) {
            return { rows: [{ ...alumniStudent, id: 'R099', student_id: 'R099', enrollment_status: 'completed', outstanding: 0 }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM students s') && sql.includes('WHERE s.adm_no = $1')) {
            const target = params[0] === 'R099' ? alumniStudent : activeGapStudent;
            return { rows: [target], rowCount: 1 } as any;
        }
        if (sql.includes('WHERE idempotency_key = $1')) return { rows: [], rowCount: 0 } as any;
        if (sql.includes('FROM charge_categories WHERE id = $1')) {
            return { rows: [{ id: params[0], name: 'Books', allocation_priority: 100, requires_approval: false, allow_staff_entry: true }], rowCount: 1 } as any;
        }
        if (sql.includes('INSERT INTO finance_obligations')) {
            createdObligation = {
                id: 'obl-alumni-1',
                student_id: params[0],
                obligation_type: 'charge',
                category_id: params[1],
                description: params[2],
                amount: params[3],
                paid_amount: '0.00',
                balance: params[3],
                service_month: params[4],
                due_date: params[5],
                status: 'open',
            };
            return { rows: [createdObligation], rowCount: 1 } as any;
        }
        if (sql.includes('FROM finance_obligations o')) {
            return { rows: createdObligation ? [createdObligation] : [], rowCount: createdObligation ? 1 : 0 } as any;
        }
        if (sql.includes('FROM finance_fee_schedules fs')) {
            return { rows: [{ id: 'sched-1', name: 'Base 9th', amount: '8000.00', effective_from: '2026-06-01' }], rowCount: 1 } as any;
        }
        if (sql.includes('FROM students s') && sql.includes('ORDER BY COALESCE')) {
            return { rows: [{ student_id: 'R189', adm_no: 'R189', name: 'MOHAMMED ANAS A', enrollment_status: 'active', standard: '9th', division: 'A' }], rowCount: 1 } as any;
        }
        return { rows: [], rowCount: 0 } as any;
    };

    try {
        db.query = mockRouter as any;
        db.getClient = (async () => ({ query: mockRouter, release() {} })) as any;

        // 1. Adding an extra charge to an Alumnus must succeed cleanly (no STUDENT_INACTIVE block)
        const chargeRes = await createCharge(adminActor, {
            student_id: 'R099',
            category_id: '00000000-0000-4000-8000-000000000001',
            amount: '1500',
            description: 'Pending hostel & books balance',
            idempotency_key: 'alumni-charge-r099',
        });
        assert.equal(chargeRes.duplicate, false);
        assert.equal(chargeRes.obligation.student_id, 'R099');
        assert.equal(chargeRes.obligation.amount, '1500.00');

        // 2. Alumni cannot receive individual monthly fee dues
        const alumniQuote = await getStudentMonthlyFeeQuote(adminActor, 'R099', '2026-12');
        assert.equal(alumniQuote.campus_eligible, false);
        assert.equal(alumniQuote.campus_reason, 'Student is currently Alumni');
        await assert.rejects(
            () => createStudentMonthlyFee(adminActor, {
                student_id: 'R099',
                month: '2026-12',
                idempotency_key: 'alumni-monthly-r099',
            }),
            /Alumni are not billed monthly fees/i,
        );

        // 3. Readmitted active student cannot be billed for off-campus gap month or skipped return month
        const sepQuote = await getStudentMonthlyFeeQuote(adminActor, 'R189', '2026-09');
        assert.equal(sepQuote.on_campus, false);
        assert.equal(sepQuote.campus_eligible, false);
        assert.equal(sepQuote.campus_reason, 'Off campus (Alumni period)');
        await assert.rejects(
            () => createStudentMonthlyFee(adminActor, {
                student_id: 'R189',
                month: '2026-09',
                idempotency_key: 'gap-monthly-r189',
            }),
            /Off campus \(Alumni period\)/i,
        );

        const novQuote = await getStudentMonthlyFeeQuote(adminActor, 'R189', '2026-11');
        assert.equal(novQuote.campus_eligible, false);
        assert.equal(novQuote.campus_reason, 'Return month skipped');

        const decQuote = await getStudentMonthlyFeeQuote(adminActor, 'R189', '2026-12');
        assert.equal(decQuote.campus_eligible, true);
        assert.equal(decQuote.campus_reason, null);

        // 4. Billing grid surfaces off-campus & skipped return months explicitly
        const grid = await getMonthlyBillingGrid(adminActor, { start_month: '2026-07', months: 6 });
        assert.equal(grid.rows[0].ineligible_months?.['2026-08'], 'Off campus (Alumni period)');
        assert.equal(grid.rows[0].ineligible_months?.['2026-09'], 'Off campus (Alumni period)');
        assert.equal(grid.rows[0].ineligible_months?.['2026-11'], 'Return month skipped');
        assert.equal(grid.rows[0].ineligible_months?.['2026-12'], undefined);

        // 5. Workspace separates active and alumni queries & summary SQL
        await workspace(adminActor, { month: '2026-12', status: 'alumni' });
        assert.ok(workspaceSqls.some(sql => sql.includes("sa.status <> 'active'")));
        assert.ok(workspaceSqls.some(sql => sql.includes('active_outstanding') && sql.includes('alumni_outstanding')));

        // 6. Preview monthly fees embeds campus period eligibility predicate
        await previewMonthlyFees(adminActor, '2026-12');
        assert.ok(workspaceSqls.some(sql => sql.includes('student_campus_periods')));

        // 7. Student directory supports returning all inactive alumni even with ₹0 balance
        const dir = await getStudentDirectory(adminActor, { include_all_inactive: 'true' });
        assert.equal(dir.length, 1);
        assert.equal(dir[0].adm_no, 'R099');
    } finally {
        db.query = originalQuery;
        db.getClient = originalGetClient;
    }
}

async function testReadmissionBillingSkipAndCampusPeriodValidation() {
    const calledMonths: string[] = [];
    const mockClient = {
        query: async (sql: string, params: any[] = []) => {
            if (sql.includes("to_regclass('public.student_campus_periods')")) {
                return { rows: [{ table_name: 'student_campus_periods' }], rowCount: 1 };
            }
            if (sql.includes('FROM finance_billing_runs') && sql.includes("status = 'published'")) {
                return {
                    rows: [{ service_month: '2026-11-01' }, { service_month: '2026-12-01' }],
                    rowCount: 2,
                };
            }
            if (sql.includes('pg_advisory_xact_lock')) {
                calledMonths.push(String(params[0]));
                return { rows: [], rowCount: 0 };
            }
            if (sql.includes('WITH candidates AS')) {
                return { rows: [], rowCount: 0 };
            }
            if (sql.includes('FROM student_campus_periods') && sql.includes('FOR UPDATE')) {
                return { rows: [{ id: 'cp-closed', started_on: '2026-06-01', ended_on: '2026-09-15' }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        },
    };

    await addReadmittedStudentToCurrentBilling(mockClient, 'R189', adminActor.staffId, '2026-11-25', {
        skipReadmissionMonth: true,
    });
    assert.deepEqual(calledMonths, ['2026-12-01']);

    await assert.rejects(
        () => recordStudentReadmissionPeriod(mockClient, {
            studentId: 'R189',
            readmissionDate: '2026-09-01',
        }),
        /cannot be earlier than the student's leaving date/i,
    );

    const exitUpdates: any[] = [];
    const exitClient = {
        query: async (sql: string, params: any[] = []) => {
            if (sql.includes("to_regclass('public.student_campus_periods')")) {
                return { rows: [{ table_name: 'student_campus_periods' }], rowCount: 1 };
            }
            if (sql.includes('ENDED_ON IS NULL') || sql.includes('ended_on IS NULL')) {
                return { rows: [{ id: 'cp-open', started_on: '2026-10-01', metadata: {} }], rowCount: 1 };
            }
            if (sql.includes('UPDATE student_campus_periods')) {
                exitUpdates.push(params);
                return { rows: [], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        },
    };
    await recordStudentAlumniExitPeriod(exitClient, {
        studentId: 'R999',
        exitDate: '2026-09-15',
        exitStatus: 'dropout',
        exitReason: 'Left early',
    });
    assert.equal(exitUpdates.length, 1);
    assert.equal(exitUpdates[0][1], '2026-09-15');
    assert.equal(exitUpdates[0][2], '2026-09-15');
}

async function runAll() {
    testCampusEligibilityHelper();
    await testAlumniChargeAndMonthlyBlocking();
    await testReadmissionBillingSkipAndCampusPeriodValidation();
    console.log('Finance alumni & campus period tests passed.');
}

runAll().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
