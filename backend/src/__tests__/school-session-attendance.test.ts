import assert from 'node:assert/strict';
import { db } from '../config/db';
import * as staffUtils from '../utils/staff.utils';
import * as academicYear from '../utils/academic-year';
import { applyInstitutionalAttendanceCancellations } from '../controllers/leaves.controller';
import { getDashboardData, getStudentsForSchedule, markAttendance, restoreSession } from '../controllers/attendance_dashboard.controller';

const YEAR_ID = '00000000-0000-4000-8000-000000000010';
const SCHED_FN = '00000000-0000-4000-8000-000000000011';
const SCHED_AN = '00000000-0000-4000-8000-000000000012';
const GRP_10 = '00000000-0000-4000-8000-000000000021';
const GRP_8 = '00000000-0000-4000-8000-000000000022';
const GRP_9 = '00000000-0000-4000-8000-000000000023';
const GRP_5 = '00000000-0000-4000-8000-000000000024';
const GRP_6 = '00000000-0000-4000-8000-000000000025';
const UNLINKED_GRP = '00000000-0000-4000-8000-000000000099';

async function testInstitutionalLeaveUsesGroupStandards() {
    let insertedRows: any[] = [];
    const client = {
        async query(sql: string, params?: any[]) {
            if (sql.includes('FROM attendance_schedules')) {
                return {
                    rows: [
                        {
                            id: SCHED_FN,
                            standards: ['10th'], // stale DB column intentionally tested
                            group_standards: ['10th', '8th', '9th'],
                            day_of_week: 1,
                            start_time: '09:30:00',
                            end_time: '12:45:00',
                            effective_from: '2026-12-01',
                            effective_until: null,
                        },
                    ],
                };
            }
            if (sql.includes('INSERT INTO attendance_cancellations')) {
                insertedRows = JSON.parse(String(params?.[0] || '[]'));
                return { rows: [] };
            }
            return { rows: [] };
        },
    };

    const count = await applyInstitutionalAttendanceCancellations(client, {
        id: 'leave-sslc',
        start_datetime: '2026-12-14T00:00:00+05:30',
        end_datetime: '2026-12-14T23:59:00+05:30',
        target_classes: ['10th'],
        target_student_ids: [],
        is_entire_institution: false,
        created_by: 'admin-1',
    });

    assert.equal(count, 1);
    assert.equal(insertedRows.length, 1);
    assert.deepEqual(insertedRows[0].cancelled_standards, ['10th'], 'Multi-roster schedule must record partial cancelled_standards instead of NULL');
}

async function testDashboardPerRosterProgress() {
    let status = 200;
    let body: any;
    const savedQuery = db.query;
    const savedStaff = staffUtils.getStaffId;
    const savedYear = academicYear.getAcademicYearContext;

    try {
        (staffUtils as any).getStaffId = async () => 'controller-staff';
        (academicYear as any).getAcademicYearContext = async () => ({ academicYearId: YEAR_ID });
        (db as any).query = async (sql: string) => {
            if (sql.includes('FROM attendance_cancellations')) {
                return {
                    rows: [{
                        schedule_id: SCHED_FN,
                        date: '2026-12-14',
                        reason: 'Institutional Leave:leave-sslc',
                        resolved_reason: 'SSLC STUDY LEAVE',
                        cancelled_standards: ['10th'],
                        cancelled_students: [],
                    }],
                };
            }
            if (sql.includes('FROM attendance_marks')) {
                return {
                    rows: [
                        { schedule_id: SCHED_FN, date: '2026-12-14', marked_by: 'teacher-1' },
                        { schedule_id: SCHED_AN, date: '2026-12-14', marked_by: 'teacher-1' },
                    ],
                };
            }
            if (sql.includes('FROM student_attendance_marks sam')) {
                return {
                    rows: [
                        { schedule_id: SCHED_FN, date: '2026-12-14', group_id: GRP_8, marked_count: 23 },
                        { schedule_id: SCHED_AN, date: '2026-12-14', group_id: GRP_5, marked_count: 4 },
                    ],
                };
            }
            if (sql.includes('FROM attendance_schedules a')) {
                return {
                    rows: [
                        {
                            id: SCHED_FN,
                            class_type: 'school',
                            standards: ['10th'],
                            day_of_week: 1,
                            start_time: '09:30:00',
                            end_time: '12:45:00',
                            attendance_groups: [
                                { id: GRP_10, standard: '10th' },
                                { id: GRP_8, standard: '8th' },
                                { id: GRP_9, standard: '9th' },
                            ],
                        },
                        {
                            id: SCHED_AN,
                            class_type: 'school',
                            standards: ['5th', '6th'],
                            day_of_week: 1,
                            start_time: '13:30:00',
                            end_time: '16:00:00',
                            attendance_groups: [
                                { id: GRP_5, standard: '5th' },
                                { id: GRP_6, standard: '6th' },
                            ],
                        },
                    ],
                };
            }
            if (sql.includes('FROM institutional_leaves')) return { rows: [] };
            throw new Error(`Unexpected dashboard SQL: ${sql}`);
        };

        await getDashboardData(
            { user: { id: 'ctrl-1', role: 'controller' }, query: { start_date: '2026-12-14', end_date: '2026-12-14', academic_year_id: YEAR_ID } } as any,
            { status(c: number) { status = c; return this; }, json(v: any) { body = v; return this; } } as any,
        );

        assert.equal(status, 200, JSON.stringify(body));
        assert.equal(body.group_marks.length, 2);

        const fnStatus = body.class_statuses.find((c: any) => c.schedule_id === SCHED_FN);
        assert.equal(fnStatus.status, 'partial_cancelled');
        assert.deepEqual(fnStatus.cancelledStandards, ['10th']);
        assert.deepEqual(fnStatus.activeStandards, ['8th', '9th']);
        assert.equal(fnStatus.markedRosterCount, 1);
        assert.equal(fnStatus.activeRosterCount, 2);

        const anStatus = body.class_statuses.find((c: any) => c.schedule_id === SCHED_AN);
        assert.equal(anStatus.status, 'partial', 'Non-cancelled multi-roster schedule with 1/2 rosters marked must be partial, not completed');
        assert.equal(anStatus.markedRosterCount, 1);
        assert.equal(anStatus.activeRosterCount, 2);
    } finally {
        db.query = savedQuery;
        (staffUtils as any).getStaffId = savedStaff;
        (academicYear as any).getAcademicYearContext = savedYear;
    }
}

async function testMarkAttendanceGroupScoping() {
    const savedQuery = db.query;
    const savedClient = db.getClient;
    const savedStaff = staffUtils.getStaffId;
    const savedYear = academicYear.getAcademicYearContext;

    const scheduleRow = {
        id: SCHED_FN,
        academic_year_id: YEAR_ID,
        class_type: 'school',
        standards: ['10th', '8th', '9th'],
        day_of_week: 1,
        start_time: '09:30:00',
        end_time: '12:45:00',
        effective_from: '2026-12-01',
        effective_until: null,
        is_deleted: false,
        attendance_groups: [
            { id: GRP_10, standard: '10th', mentor_id: 'teacher-1' },
            { id: GRP_8, standard: '8th', mentor_id: 'teacher-1' },
            { id: GRP_9, standard: '9th', mentor_id: 'teacher-1' },
        ],
    };
    const partialCancel = {
        schedule_id: SCHED_FN,
        date: '2026-12-14',
        cancelled_standards: ['10th'],
        cancelled_students: [],
        reason: 'Institutional Leave:leave-sslc',
    };

    try {
        (staffUtils as any).getStaffId = async () => 'controller-staff';
        (academicYear as any).getAcademicYearContext = async () => ({ academicYearId: YEAR_ID });

        const client = {
            async query(sql: string, params?: any[]) {
                if (sql.includes('FOR UPDATE OF a')) {
                    return { rows: [{ ...scheduleRow, ...partialCancel, cancellation_schedule_id: SCHED_FN }] };
                }
                if (sql.includes('SELECT adm_no, standard FROM students')) {
                    const ids: string[] = params?.[0] || [];
                    return { rows: ids.map(id => ({ adm_no: id, standard: id.startsWith('10') ? '10th' : '8th' })) };
                }
                if (sql.includes('WITH saved_student_marks')) {
                    return { rows: [{ schedule_id: SCHED_FN, student_mark_count: (params?.[3] || []).length }] };
                }
                if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql) || sql.includes('pg_advisory_xact_lock')) {
                    return { rows: [] };
                }
                throw new Error(`Unexpected TX SQL: ${sql}`);
            },
            release() {},
        };
        (db as any).getClient = async () => client;
        (db as any).query = async (sql: string, params?: any[]) => {
            if (sql.includes('SELECT a.*')) return { rows: [scheduleRow] };
            if (sql.includes('FROM student_attendance_marks')) return { rows: [] };
            if (sql.includes('FROM attendance_cancellations')) return { rows: [partialCancel] };
            if (sql.includes('FROM institutional_leaves')) return { rows: [] };
            if (sql.includes('to_regclass')) return { rows: [{ table_name: null }] };
            if (sql.includes('FROM student_leaves')) return { rows: [] };
            if (sql.includes('FROM attendance_group_students')) {
                const groupIds: string[] = params?.[0] || [];
                assert.deepEqual(groupIds, [GRP_8], 'group_id parameter must scope membership verification to the selected roster');
                return { rows: [{ student_id: '8001' }] };
            }
            if (sql.includes('SELECT adm_no, standard')) {
                const ids: string[] = params?.[0] || [];
                return { rows: ids.map(id => ({ adm_no: id, standard: id.startsWith('10') ? '10th' : '8th' })) };
            }
            throw new Error(`Unexpected SQL: ${sql}`);
        };

        // 1. Reject unlinked group_id
        let status = 200;
        let body: any;
        await markAttendance(
            { user: { id: 'ctrl-1', role: 'controller' }, body: { schedule_id: SCHED_FN, group_id: UNLINKED_GRP, date: '2026-12-14', student_marks: [{ student_id: '8001', status: 'Present' }] } } as any,
            { status(c: number) { status = c; return this; }, json(v: any) { body = v; return this; } } as any,
        );
        assert.equal(status, 403);

        // 2. Allow marking active 8th roster cleanly during 10th study leave
        status = 200;
        body = undefined;
        await markAttendance(
            { user: { id: 'ctrl-1', role: 'controller' }, body: { schedule_id: SCHED_FN, group_id: GRP_8, date: '2026-12-14', student_marks: [{ student_id: '8001', status: 'Present' }] } } as any,
            { status(c: number) { status = c; return this; }, json(v: any) { body = v; return this; } } as any,
        );
        assert.equal(status, 200, JSON.stringify(body));
        assert.equal(body.data.student_mark_count, 1);
    } finally {
        db.query = savedQuery;
        db.getClient = savedClient;
        (staffUtils as any).getStaffId = savedStaff;
        (academicYear as any).getAcademicYearContext = savedYear;
    }
}

async function testDashboardVirtualLeaveDoesNotShiftDate() {
    let status = 200;
    let body: any;
    const savedQuery = db.query;
    const savedStaff = staffUtils.getStaffId;
    const savedYear = academicYear.getAcademicYearContext;

    try {
        (staffUtils as any).getStaffId = async () => 'controller-staff';
        (academicYear as any).getAcademicYearContext = async () => ({ academicYearId: YEAR_ID });
        (db as any).query = async (sql: string) => {
            if (sql.includes('FROM attendance_cancellations')) return { rows: [] };
            if (sql.includes('FROM attendance_marks')) return { rows: [] };
            if (sql.includes('FROM student_attendance_marks sam')) return { rows: [] };
            if (sql.includes('FROM attendance_schedules a')) {
                return {
                    rows: [
                        {
                            id: SCHED_FN,
                            class_type: 'school',
                            standards: ['10th', '8th', '9th'],
                            day_of_week: 1, // Monday 2026-12-14
                            start_time: '09:30:00',
                            end_time: '12:45:00',
                            attendance_groups: [
                                { id: GRP_10, standard: '10th' },
                                { id: GRP_8, standard: '8th' },
                                { id: GRP_9, standard: '9th' },
                            ],
                        },
                    ],
                };
            }
            if (sql.includes('FROM institutional_leaves')) {
                return {
                    rows: [{
                        id: 'leave-sslc',
                        name: 'SSLC STUDY LEAVE',
                        start_datetime: '2026-12-06T23:30:00.000Z',
                        end_datetime: '2026-12-17T12:00:00.000Z',
                        target_classes: ['10th'],
                        target_student_ids: [],
                        is_entire_institution: false,
                    }],
                };
            }
            throw new Error(`Unexpected virtual leave SQL: ${sql}`);
        };

        // Use a fresh date string not previously cached in earlier test assertions
        await getDashboardData(
            { user: { id: 'ctrl-1', role: 'controller' }, query: { start_date: '2026-12-21', end_date: '2026-12-21', academic_year_id: YEAR_ID } } as any,
            { status(c: number) { status = c; return this; }, json(v: any) { body = v; return this; } } as any,
        );
        // On 2026-12-21 leave doesn't apply; check 2026-12-07 (Monday within SSLC leave, uncached date)
        await getDashboardData(
            { user: { id: 'ctrl-1', role: 'controller' }, query: { start_date: '2026-12-07', end_date: '2026-12-07', academic_year_id: YEAR_ID } } as any,
            { status(c: number) { status = c; return this; }, json(v: any) { body = v; return this; } } as any,
        );

        assert.equal(status, 200, JSON.stringify(body));
        assert.equal(body.cancellations.length, 1, 'Virtual cancellation must still emit under UTC or IST server time');
        assert.equal(body.cancellations[0].date, '2026-12-07');
        assert.deepEqual(body.cancellations[0].cancelled_standards, ['10th']);
        assert.equal(body.class_statuses.length, 1);
        assert.equal(body.class_statuses[0].status, 'partial_cancelled');
    } finally {
        db.query = savedQuery;
        (staffUtils as any).getStaffId = savedStaff;
        (academicYear as any).getAcademicYearContext = savedYear;
    }
}

async function testRestoredSessionOverridesInstitutionalLeave() {
    const savedQuery = db.query;
    const savedClient = db.getClient;
    const savedStaff = staffUtils.getStaffId;
    const savedYear = academicYear.getAcademicYearContext;

    const sslcLeave = {
        id: 'leave-sslc',
        name: 'SSLC STUDY LEAVE',
        start_datetime: '2026-12-06T23:30:00.000Z',
        end_datetime: '2026-12-17T12:00:00.000Z',
        target_classes: ['10th'],
        target_student_ids: [],
        is_entire_institution: false,
    };

    let restoredUpsertSql = '';
    try {
        (staffUtils as any).getStaffId = async () => 'controller-staff';
        (academicYear as any).getAcademicYearContext = async () => ({ academicYearId: YEAR_ID });

        const client = {
            async query(sql: string) {
                if (sql.includes('FROM attendance_schedules a')) {
                    return {
                        rows: [{
                            id: SCHED_FN,
                            class_type: 'school',
                            standards: ['10th', '8th', '9th'],
                            start_time: '09:30:00',
                            end_time: '12:45:00',
                            attendance_groups: [{ id: GRP_10, standard: '10th' }, { id: GRP_8, standard: '8th' }, { id: GRP_9, standard: '9th' }],
                        }],
                    };
                }
                if (sql.includes('FROM institutional_leaves')) return { rows: [sslcLeave] };
                if (sql.includes('INSERT INTO attendance_cancellations')) {
                    restoredUpsertSql = sql;
                    return { rows: [] };
                }
                if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql) || sql.includes('pg_advisory_xact_lock')) {
                    return { rows: [] };
                }
                throw new Error(`Unexpected restore TX SQL: ${sql}`);
            },
            release() {},
        };
        (db as any).getClient = async () => client;

        let status = 200;
        let body: any;
        await restoreSession(
            { user: { id: 'ctrl-1', role: 'controller' }, body: { schedule_id: SCHED_FN, date: '2026-12-15' } } as any,
            { status(c: number) { status = c; return this; }, json(v: any) { body = v; return this; } } as any,
        );
        assert.equal(status, 200, JSON.stringify(body));
        assert.ok(restoredUpsertSql.includes('is_restored'), 'Restoring during institutional leave must persist an override row');

        const restoredRow = {
            schedule_id: SCHED_FN,
            date: '2026-12-15',
            reason: 'Restored',
            cancelled_standards: [],
            cancelled_students: [],
            is_restored: true,
        };
        (db as any).query = async (sql: string) => {
            if (sql.includes('FROM attendance_schedules a') && sql.includes('WHERE a.id = $1')) {
                return {
                    rows: [{
                        id: SCHED_FN,
                        academic_year_id: YEAR_ID,
                        class_type: 'school',
                        standards: ['10th', '8th', '9th'],
                        start_time: '09:30:00',
                        end_time: '12:45:00',
                        attendance_groups: [{ id: GRP_10, standard: '10th' }],
                        saved_marks: [],
                        attendance_cancellation: restoredRow,
                    }],
                };
            }
            if (sql.includes('FROM attendance_schedules a')) {
                return {
                    rows: [{
                        id: SCHED_FN,
                        class_type: 'school',
                        standards: ['10th', '8th', '9th'],
                        day_of_week: 2,
                        start_time: '09:30:00',
                        end_time: '12:45:00',
                        attendance_groups: [{ id: GRP_10, standard: '10th' }, { id: GRP_8, standard: '8th' }, { id: GRP_9, standard: '9th' }],
                    }],
                };
            }
            if (sql.includes('FROM attendance_cancellations')) return { rows: [restoredRow] };
            if (sql.includes('FROM attendance_marks')) return { rows: [] };
            if (sql.includes('FROM student_attendance_marks sam')) return { rows: [] };
            if (sql.includes('FROM institutional_leaves')) return { rows: [sslcLeave] };
            if (sql.includes('WITH configured AS')) {
                return { rows: [{ configured: true, students: [{ adm_no: '1001', name: 'Student Ten', standard: '10th', photo_url: null }] }] };
            }
            if (sql.includes('to_regclass')) return { rows: [{ table_name: null }] };
            if (sql.includes('FROM student_leaves')) return { rows: [] };
            throw new Error(`Unexpected restored SQL: ${sql}`);
        };

        await getDashboardData(
            { user: { id: 'ctrl-1', role: 'controller' }, query: { start_date: '2026-12-15', end_date: '2026-12-15', academic_year_id: YEAR_ID } } as any,
            { status(c: number) { status = c; return this; }, json(v: any) { body = v; return this; } } as any,
        );
        assert.equal(status, 200);
        assert.equal(body.cancellations.length, 0, 'Restored session must stay uncancelled in dashboard');
        assert.equal(body.class_statuses[0].isCancelled, false);

        await getStudentsForSchedule(
            { user: { role: 'controller' }, query: { schedule_id: SCHED_FN, group_id: GRP_10, date: '2026-12-15', academic_year_id: YEAR_ID } } as any,
            { status(c: number) { status = c; return this; }, json(v: any) { body = v; return this; } } as any,
        );
        assert.equal(status, 200);
        assert.equal(body.students.length, 1, 'Restored session must return 10th students even when institutional leave exists');
        assert.equal(body.cancellation, undefined);
    } finally {
        db.query = savedQuery;
        db.getClient = savedClient;
        (staffUtils as any).getStaffId = savedStaff;
        (academicYear as any).getAcademicYearContext = savedYear;
    }
}

async function main() {
    await testInstitutionalLeaveUsesGroupStandards();
    await testDashboardPerRosterProgress();
    await testMarkAttendanceGroupScoping();
    await testDashboardVirtualLeaveDoesNotShiftDate();
    await testRestoredSessionOverridesInstitutionalLeave();
    console.log('School multi-roster session attendance tests passed.');
}

main().catch(err => { console.error(err); process.exitCode = 1; });
