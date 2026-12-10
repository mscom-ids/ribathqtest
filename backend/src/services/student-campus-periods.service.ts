import { FinanceError } from '../modules/finance/finance.types';

type Queryable = {
    query: (text: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
};

export type StudentCampusPeriod = {
    id: string;
    student_id: string;
    started_on: string;
    ended_on: string | null;
    entry_type: 'admission' | 'readmission' | 'backfill';
    exit_status: string | null;
    exit_reason: string | null;
    skip_start_month_billing: boolean;
    recorded_by?: string | null;
    metadata?: Record<string, any>;
    created_at?: string;
    updated_at?: string;
};

let campusPeriodsTableExistsCache: boolean | null = null;

export async function hasCampusPeriodsTable(client: Queryable): Promise<boolean> {
    if (campusPeriodsTableExistsCache === true) return true;
    try {
        const res = await client.query(`SELECT to_regclass('public.student_campus_periods') AS table_name`);
        const found = Boolean(res.rows[0]?.table_name);
        if (found) campusPeriodsTableExistsCache = true;
        return found;
    } catch {
        return false;
    }
}

function isoDateOnly(value: unknown, label: string): string {
    const raw = String(value || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        throw new FinanceError(400, `${label} must be a valid YYYY-MM-DD date.`, 'INVALID_CAMPUS_DATE');
    }
    return raw;
}

export async function listStudentCampusPeriods(
    client: Queryable,
    studentId: string,
): Promise<StudentCampusPeriod[]> {
    if (!(await hasCampusPeriodsTable(client))) return [];
    const res = await client.query(
        `SELECT id,
                student_id,
                started_on::text AS started_on,
                ended_on::text AS ended_on,
                entry_type,
                exit_status,
                exit_reason,
                skip_start_month_billing,
                recorded_by,
                metadata,
                created_at,
                updated_at
         FROM student_campus_periods
         WHERE student_id = $1
         ORDER BY started_on ASC, COALESCE(ended_on, '9999-12-31'::date) ASC, created_at ASC`,
        [studentId],
    );
    return res.rows as StudentCampusPeriod[];
}

export async function recordStudentAdmissionPeriod(
    client: Queryable,
    params: {
        studentId: string;
        startedOn: string;
        staffId?: string | null;
    },
): Promise<void> {
    if (!(await hasCampusPeriodsTable(client))) return;
    const startedOn = isoDateOnly(params.startedOn, 'Admission date');
    await client.query(
        `INSERT INTO student_campus_periods
            (student_id, started_on, ended_on, entry_type, skip_start_month_billing, recorded_by)
         SELECT $1, $2::date, NULL, 'admission', false, $3::uuid
         WHERE NOT EXISTS (
             SELECT 1 FROM student_campus_periods WHERE student_id = $1 AND ended_on IS NULL
         )`,
        [params.studentId, startedOn, params.staffId || null],
    );
}

export async function syncInitialAdmissionPeriod(
    client: Queryable,
    studentId: string,
    admissionDate: string,
): Promise<void> {
    if (!(await hasCampusPeriodsTable(client))) return;
    const cleanDate = isoDateOnly(admissionDate, 'Admission date');
    const existing = await client.query(
        `SELECT id, entry_type, ended_on::text AS ended_on
         FROM student_campus_periods
         WHERE student_id = $1
         ORDER BY started_on ASC, created_at ASC`,
        [studentId],
    );
    if (existing.rows.length === 1 && !existing.rows[0].ended_on && existing.rows[0].entry_type !== 'readmission') {
        await client.query(
            `UPDATE student_campus_periods
             SET started_on = $2::date, updated_at = NOW()
             WHERE id = $1`,
            [existing.rows[0].id, cleanDate],
        );
    }
}

export async function recordStudentAlumniExitPeriod(
    client: Queryable,
    params: {
        studentId: string;
        exitDate: string;
        exitStatus: string;
        exitReason?: string | null;
        fallbackStartDate?: string | null;
        staffId?: string | null;
    },
): Promise<void> {
    if (!(await hasCampusPeriodsTable(client))) return;
    const exitDate = isoDateOnly(params.exitDate, 'Leaving date');
    const exitStatus = String(params.exitStatus || 'alumni').toLowerCase();
    const exitReason = params.exitReason ? String(params.exitReason).trim() || null : null;

    const openPeriod = await client.query(
        `SELECT id, started_on::text AS started_on, metadata
         FROM student_campus_periods
         WHERE student_id = $1 AND ended_on IS NULL
         ORDER BY started_on DESC, created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [params.studentId],
    );

    if (openPeriod.rows[0]) {
        const row = openPeriod.rows[0];
        const clampedStart = row.started_on > exitDate ? exitDate : row.started_on;
        const meta = row.started_on > exitDate
            ? { ...(row.metadata || {}), original_started_on: row.started_on, clamped_to_exit_date: true }
            : row.metadata || {};
        await client.query(
            `UPDATE student_campus_periods
             SET started_on = $2::date,
                 ended_on = $3::date,
                 exit_status = $4,
                 exit_reason = COALESCE($5, exit_reason),
                 metadata = $6::jsonb,
                 updated_at = NOW()
             WHERE id = $1`,
            [row.id, clampedStart, exitDate, exitStatus, exitReason, JSON.stringify(meta)],
        );
        return;
    }

    const latestClosed = await client.query(
        `SELECT id, started_on::text AS started_on, metadata
         FROM student_campus_periods
         WHERE student_id = $1 AND ended_on IS NOT NULL
         ORDER BY ended_on DESC, started_on DESC, created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [params.studentId],
    );

    if (latestClosed.rows[0]) {
        const row = latestClosed.rows[0];
        const clampedStart = row.started_on > exitDate ? exitDate : row.started_on;
        await client.query(
            `UPDATE student_campus_periods
             SET started_on = $2::date,
                 ended_on = $3::date,
                 exit_status = $4,
                 exit_reason = COALESCE($5, exit_reason),
                 updated_at = NOW()
             WHERE id = $1`,
            [row.id, clampedStart, exitDate, exitStatus, exitReason],
        );
        return;
    }

    const rawStart = params.fallbackStartDate && /^\d{4}-\d{2}-\d{2}/.test(String(params.fallbackStartDate))
        ? String(params.fallbackStartDate).slice(0, 10)
        : exitDate;
    const startDate = rawStart <= exitDate ? rawStart : exitDate;

    await client.query(
        `INSERT INTO student_campus_periods
            (student_id, started_on, ended_on, entry_type, exit_status, exit_reason, recorded_by, metadata)
         VALUES ($1, $2::date, $3::date, 'backfill', $4, $5, $6::uuid, $7::jsonb)`,
        [
            params.studentId,
            startDate,
            exitDate,
            exitStatus,
            exitReason,
            params.staffId || null,
            JSON.stringify(rawStart > exitDate ? { recorded_admission_date: rawStart, start_unknown: true } : {}),
        ],
    );
}

export async function recordStudentReadmissionPeriod(
    client: Queryable,
    params: {
        studentId: string;
        readmissionDate: string;
        skipStartMonthBilling?: boolean;
        staffId?: string | null;
    },
): Promise<{ previousLeavingDate: string | null }> {
    const readmissionDate = isoDateOnly(params.readmissionDate, 'Readmission date');
    if (!(await hasCampusPeriodsTable(client))) {
        return { previousLeavingDate: null };
    }

    const latestRes = await client.query(
        `SELECT id, started_on::text AS started_on, ended_on::text AS ended_on
         FROM student_campus_periods
         WHERE student_id = $1
         ORDER BY COALESCE(ended_on, '9999-12-31'::date) DESC, started_on DESC, created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [params.studentId],
    );
    const latest = latestRes.rows[0] || null;
    const previousLeavingDate = latest?.ended_on ? String(latest.ended_on).slice(0, 10) : null;

    if (previousLeavingDate && readmissionDate < previousLeavingDate) {
        throw new FinanceError(
            400,
            `Readmission date (${readmissionDate}) cannot be earlier than the student's leaving date (${previousLeavingDate}).`,
            'INVALID_READMISSION_DATE',
        );
    }

    if (latest && !latest.ended_on) {
        await client.query(
            `UPDATE student_campus_periods
             SET started_on = $2::date,
                 entry_type = 'readmission',
                 skip_start_month_billing = $3::boolean,
                 updated_at = NOW()
             WHERE id = $1`,
            [latest.id, readmissionDate, Boolean(params.skipStartMonthBilling)],
        );
        return { previousLeavingDate };
    }

    await client.query(
        `INSERT INTO student_campus_periods
            (student_id, started_on, ended_on, entry_type, skip_start_month_billing, recorded_by, metadata)
         VALUES ($1, $2::date, NULL, 'readmission', $3::boolean, $4::uuid, $5::jsonb)`,
        [
            params.studentId,
            readmissionDate,
            Boolean(params.skipStartMonthBilling),
            params.staffId || null,
            JSON.stringify({ previous_leaving_date: previousLeavingDate }),
        ],
    );
    return { previousLeavingDate };
}
