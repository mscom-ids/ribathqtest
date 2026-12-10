-- =====================================================================
-- Track student campus residency stays, alumni transfers, and readmissions
-- Purely additive: does not alter or backfill any finance ledger tables.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.student_campus_periods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id TEXT NOT NULL REFERENCES public.students(adm_no) ON DELETE CASCADE,
    started_on DATE NOT NULL,
    ended_on DATE NULL,
    entry_type TEXT NOT NULL DEFAULT 'admission' CHECK (entry_type IN ('admission', 'readmission', 'backfill')),
    exit_status TEXT NULL CHECK (exit_status IS NULL OR exit_status IN ('completed', 'dropout', 'stopped', 'higher_education', 'alumni')),
    exit_reason TEXT NULL,
    skip_start_month_billing BOOLEAN NOT NULL DEFAULT false,
    recorded_by UUID NULL REFERENCES public.staff(id) ON DELETE SET NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT student_campus_periods_dates_chk CHECK (ended_on IS NULL OR ended_on >= started_on)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_campus_periods_one_open
    ON public.student_campus_periods (student_id)
    WHERE ended_on IS NULL;

CREATE INDEX IF NOT EXISTS idx_student_campus_periods_student_dates
    ON public.student_campus_periods (student_id, started_on, ended_on);

-- Idempotent non-financial backfill from existing student admission/exit metadata
WITH parsed AS (
    SELECT s.adm_no,
           s.status,
           s.admission_date,
           s.exit_date,
           CASE
             WHEN COALESCE(s.comprehensive_details->>'leaving_date', '') ~ '^\d{4}-\d{2}-\d{2}$'
             THEN (s.comprehensive_details->>'leaving_date')::date
             ELSE NULL
           END AS json_leaving_date,
           CASE
             WHEN COALESCE(s.comprehensive_details->>'finance_readmission_date', '') ~ '^\d{4}-\d{2}-\d{2}$'
             THEN (s.comprehensive_details->>'finance_readmission_date')::date
             ELSE NULL
           END AS readmission_date,
           NULLIF(TRIM(COALESCE(s.comprehensive_details->>'reason_for_leaving', '')), '') AS reason_for_leaving
    FROM public.students s
    WHERE NOT EXISTS (
        SELECT 1 FROM public.student_campus_periods existing
        WHERE existing.student_id = s.adm_no
    )
),
readmitted_prior AS (
    SELECT p.adm_no AS student_id,
           LEAST(COALESCE(p.admission_date, COALESCE(p.json_leaving_date, p.exit_date)), COALESCE(p.json_leaving_date, p.exit_date)) AS started_on,
           COALESCE(p.json_leaving_date, p.exit_date) AS ended_on,
           'backfill'::text AS entry_type,
           'alumni'::text AS exit_status,
           p.reason_for_leaving AS exit_reason,
           false AS skip_start_month_billing,
           jsonb_build_object('backfilled', true, 'phase', 'prior_stay_before_readmission') AS metadata
    FROM parsed p
    WHERE p.status = 'active'
      AND p.readmission_date IS NOT NULL
      AND COALESCE(p.json_leaving_date, p.exit_date) IS NOT NULL
      AND COALESCE(p.json_leaving_date, p.exit_date) <= p.readmission_date
),
readmitted_current AS (
    SELECT p.adm_no AS student_id,
           p.readmission_date AS started_on,
           NULL::date AS ended_on,
           'readmission'::text AS entry_type,
           NULL::text AS exit_status,
           NULL::text AS exit_reason,
           false AS skip_start_month_billing,
           jsonb_build_object(
               'backfilled', true,
               'previous_leaving_date', COALESCE(p.json_leaving_date, p.exit_date)::text
           ) AS metadata
    FROM parsed p
    WHERE p.status = 'active'
      AND p.readmission_date IS NOT NULL
),
active_regular AS (
    SELECT p.adm_no AS student_id,
           COALESCE(p.admission_date, CURRENT_DATE) AS started_on,
           NULL::date AS ended_on,
           'backfill'::text AS entry_type,
           NULL::text AS exit_status,
           NULL::text AS exit_reason,
           false AS skip_start_month_billing,
           jsonb_build_object('backfilled', true) AS metadata
    FROM parsed p
    WHERE p.status = 'active'
      AND p.readmission_date IS NULL
),
alumni_stays AS (
    SELECT p.adm_no AS student_id,
           CASE
             WHEN p.admission_date IS NOT NULL
              AND p.admission_date <= COALESCE(p.exit_date, p.json_leaving_date, p.admission_date, CURRENT_DATE)
             THEN p.admission_date
             ELSE COALESCE(p.exit_date, p.json_leaving_date, p.admission_date, CURRENT_DATE)
           END AS started_on,
           COALESCE(p.exit_date, p.json_leaving_date, p.admission_date, CURRENT_DATE) AS ended_on,
           'backfill'::text AS entry_type,
           CASE
             WHEN p.status IN ('completed', 'dropout', 'stopped', 'higher_education') THEN p.status
             ELSE 'alumni'
           END AS exit_status,
           p.reason_for_leaving AS exit_reason,
           false AS skip_start_month_billing,
           jsonb_strip_nulls(jsonb_build_object(
               'backfilled', true,
               'start_unknown', CASE
                   WHEN p.admission_date IS NULL
                     OR p.admission_date > COALESCE(p.exit_date, p.json_leaving_date, p.admission_date, CURRENT_DATE)
                   THEN true
                   ELSE NULL
               END,
               'recorded_admission_date', p.admission_date::text
           )) AS metadata
    FROM parsed p
    WHERE p.status <> 'active'
)
INSERT INTO public.student_campus_periods
    (student_id, started_on, ended_on, entry_type, exit_status, exit_reason, skip_start_month_billing, metadata)
SELECT student_id, started_on, ended_on, entry_type, exit_status, exit_reason, skip_start_month_billing, metadata FROM readmitted_prior
UNION ALL
SELECT student_id, started_on, ended_on, entry_type, exit_status, exit_reason, skip_start_month_billing, metadata FROM readmitted_current
UNION ALL
SELECT student_id, started_on, ended_on, entry_type, exit_status, exit_reason, skip_start_month_billing, metadata FROM active_regular
UNION ALL
SELECT student_id, started_on, ended_on, entry_type, exit_status, exit_reason, skip_start_month_billing, metadata FROM alumni_stays;
