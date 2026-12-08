-- Finance 2.0 production hardening, credit refunds, auto-receipts,
-- flexible rule end-dates, all-category staff permissions, and performance fixes.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Ensure monthly fee partial unique index matches void/re-bill lifecycle
-- ---------------------------------------------------------------------------
DROP INDEX IF EXISTS public.uq_finance_obligations_student_monthly_fee;
CREATE UNIQUE INDEX uq_finance_obligations_student_monthly_fee
    ON public.finance_obligations (student_id, service_month)
    WHERE obligation_type = 'monthly_fee' AND status <> 'void';

-- ---------------------------------------------------------------------------
-- 2. Sequential auto-receipt numbering & unique active receipt numbers
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.finance_receipt_seq START 1;

CREATE OR REPLACE FUNCTION public.finance_assign_receipt_number()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.legacy_source IS DISTINCT FROM 'payments'
       AND (NEW.receipt_number IS NULL OR btrim(NEW.receipt_number) = '') THEN
        NEW.receipt_number := 'RQ-' || to_char(COALESCE(NEW.date, CURRENT_DATE), 'YYMM')
                              || '-' || lpad(nextval('public.finance_receipt_seq')::text, 4, '0');
    ELSIF NEW.receipt_number IS NOT NULL THEN
        NEW.receipt_number := NULLIF(btrim(NEW.receipt_number), '');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_finance_payments_assign_receipt ON public.finance_payments;
CREATE TRIGGER trg_finance_payments_assign_receipt
BEFORE INSERT ON public.finance_payments
FOR EACH ROW EXECUTE FUNCTION public.finance_assign_receipt_number();

-- ---------------------------------------------------------------------------
-- 3. Advance credit refunds & reconciled payment ledger transitions
-- ---------------------------------------------------------------------------
ALTER TABLE public.finance_payments
    ADD COLUMN IF NOT EXISTS refunded_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0);

CREATE TABLE IF NOT EXISTS public.finance_credit_refunds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id uuid NOT NULL REFERENCES public.finance_payments(id) ON DELETE RESTRICT,
    student_id text NOT NULL REFERENCES public.students(adm_no) ON DELETE RESTRICT,
    amount numeric(12,2) NOT NULL CHECK (amount > 0),
    method text NOT NULL CHECK (method IN ('cash', 'upi', 'bank')),
    payment_account_id uuid REFERENCES public.payment_accounts(id) ON DELETE RESTRICT,
    reference_number text,
    refund_date date NOT NULL DEFAULT CURRENT_DATE,
    reason text NOT NULL,
    idempotency_key text NOT NULL UNIQUE,
    refunded_by uuid REFERENCES public.staff(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT finance_credit_refunds_account_check CHECK (
        (method = 'cash' AND payment_account_id IS NULL)
        OR (method IN ('upi', 'bank') AND payment_account_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_finance_credit_refunds_student
    ON public.finance_credit_refunds (student_id, refund_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_finance_credit_refunds_payment
    ON public.finance_credit_refunds (payment_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_finance_credit_refunds_no_delete ON public.finance_credit_refunds;
CREATE TRIGGER trg_finance_credit_refunds_no_delete
BEFORE UPDATE OR DELETE ON public.finance_credit_refunds
FOR EACH ROW EXECUTE FUNCTION public.finance_reject_delete();

ALTER TABLE public.finance_payments
    DROP CONSTRAINT IF EXISTS finance_payments_allocation_check;

ALTER TABLE public.finance_payments
    ADD CONSTRAINT finance_payments_allocation_check CHECK (
        (allocation_status = 'strict'
            AND allocated_amount + unapplied_amount + refunded_amount = amount)
        OR (
            allocation_status = 'legacy_snapshot'
            AND allocated_amount = amount
            AND unapplied_amount = 0
            AND refunded_amount = 0
            AND legacy_source = 'payments'
        )
    );

CREATE OR REPLACE FUNCTION public.finance_guard_payment_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_backfill boolean :=
        current_setting('app.finance_receipt_backfill', true) = 'on'
        AND OLD.receipt_number IS NULL
        AND NEW.receipt_number IS NOT NULL;
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.student_id IS DISTINCT FROM OLD.student_id
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.method IS DISTINCT FROM OLD.method
       OR NEW.payment_account_id IS DISTINCT FROM OLD.payment_account_id
       OR (NOT receipt_backfill AND NEW.receipt_number IS DISTINCT FROM OLD.receipt_number)
       OR NEW.date IS DISTINCT FROM OLD.date
       OR NEW.notes IS DISTINCT FROM OLD.notes
       OR NEW.allocation_status IS DISTINCT FROM OLD.allocation_status
       OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
       OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
       OR NEW.reverses_payment_id IS DISTINCT FROM OLD.reverses_payment_id
       OR NEW.legacy_source IS DISTINCT FROM OLD.legacy_source
       OR NEW.legacy_id IS DISTINCT FROM OLD.legacy_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Payment source, amount, ownership, and authorship are immutable.';
    END IF;

    IF receipt_backfill THEN
        RETURN NEW;
    END IF;

    IF OLD.status = 'reversed' THEN
        IF NEW IS DISTINCT FROM OLD THEN
            RAISE EXCEPTION 'A reversed payment is immutable.';
        END IF;
        RETURN NEW;
    END IF;

    IF NOT (
        (OLD.status = 'posted' AND NEW.status = 'posted')
        OR (OLD.status = 'posted' AND NEW.status = 'reversed')
    ) THEN
        RAISE EXCEPTION 'Invalid payment transition from % to %.', OLD.status, NEW.status;
    END IF;

    IF NEW.status = 'reversed' AND OLD.refunded_amount > 0 THEN
        RAISE EXCEPTION 'Cannot reverse a payment that already has recorded credit refunds.';
    END IF;

    IF NEW.allocated_amount IS DISTINCT FROM OLD.allocated_amount
       OR NEW.unapplied_amount IS DISTINCT FROM OLD.unapplied_amount
       OR NEW.refunded_amount IS DISTINCT FROM OLD.refunded_amount THEN
        IF OLD.status <> 'posted'
           OR NEW.status <> 'posted'
           OR NEW.allocated_amount < OLD.allocated_amount
           OR NEW.refunded_amount < OLD.refunded_amount
           OR NEW.unapplied_amount > OLD.unapplied_amount THEN
            RAISE EXCEPTION 'Posted payment unapplied credit may only move into allocations or refunds.';
        END IF;
    END IF;

    IF NEW.reversed_at IS DISTINCT FROM OLD.reversed_at
       OR NEW.reversed_by IS DISTINCT FROM OLD.reversed_by
       OR NEW.reversal_reason IS DISTINCT FROM OLD.reversal_reason THEN
        IF OLD.status <> 'posted'
           OR NEW.status <> 'reversed'
           OR NEW.reversed_at IS NULL
           OR NEW.reversed_by IS NULL
           OR NEW.reversal_reason IS NULL THEN
            RAISE EXCEPTION 'Reversal attribution can only be set while reversing a posted payment.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_assert_payment_reconciled(target_payment_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    payment_row public.finance_payments%ROWTYPE;
    allocation_total numeric(12,2);
    allocation_count bigint;
    refund_total numeric(12,2);
    refund_count bigint;
BEGIN
    SELECT * INTO payment_row
    FROM public.finance_payments
    WHERE id = target_payment_id;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    SELECT COALESCE(sum(amount), 0), count(*)
    INTO allocation_total, allocation_count
    FROM public.finance_payment_allocations
    WHERE payment_id = target_payment_id;

    SELECT COALESCE(sum(amount), 0), count(*)
    INTO refund_total, refund_count
    FROM public.finance_credit_refunds
    WHERE payment_id = target_payment_id;

    IF payment_row.allocation_status = 'legacy_snapshot' THEN
        IF allocation_count <> 0
           OR refund_count <> 0
           OR payment_row.allocated_amount <> payment_row.amount
           OR payment_row.unapplied_amount <> 0
           OR payment_row.refunded_amount <> 0 THEN
            RAISE EXCEPTION 'Legacy snapshot payment % cannot carry allocation or refund rows.', target_payment_id;
        END IF;
        RETURN;
    END IF;

    IF allocation_total IS DISTINCT FROM payment_row.allocated_amount
       OR refund_total IS DISTINCT FROM payment_row.refunded_amount
       OR payment_row.allocated_amount + payment_row.unapplied_amount + payment_row.refunded_amount <> payment_row.amount
       OR allocation_total + refund_total > payment_row.amount THEN
        RAISE EXCEPTION
            'Payment % is not reconciled: allocations %, refunds %, header allocated %, refunded %, amount %.',
            target_payment_id, allocation_total, refund_total,
            payment_row.allocated_amount, payment_row.refunded_amount, payment_row.amount;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.finance_payment_allocations allocation
        JOIN public.finance_obligations obligation
          ON obligation.id = allocation.obligation_id
        WHERE allocation.payment_id = target_payment_id
          AND obligation.student_id IS DISTINCT FROM payment_row.student_id
    ) THEN
        RAISE EXCEPTION 'Payment % contains an allocation for another student.', target_payment_id;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.finance_credit_refunds refund
        WHERE refund.payment_id = target_payment_id
          AND refund.student_id IS DISTINCT FROM payment_row.student_id
    ) THEN
        RAISE EXCEPTION 'Payment % contains a credit refund for another student.', target_payment_id;
    END IF;

    IF payment_row.status = 'posted' AND EXISTS (
        SELECT 1
        FROM public.finance_payment_allocations allocation
        JOIN public.finance_obligations obligation
          ON obligation.id = allocation.obligation_id
        WHERE allocation.payment_id = target_payment_id
          AND (
              obligation.approval_status <> 'approved'
              OR obligation.status = 'void'
          )
    ) THEN
        RAISE EXCEPTION 'Posted payment % is allocated to an ineligible obligation.', target_payment_id;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_deferred_check_credit_refund()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM public.finance_assert_payment_reconciled(NEW.payment_id);
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_finance_credit_refunds_reconcile ON public.finance_credit_refunds;
CREATE CONSTRAINT TRIGGER trg_finance_credit_refunds_reconcile
AFTER INSERT ON public.finance_credit_refunds
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.finance_deferred_check_credit_refund();

-- Backfill existing empty receipt numbers safely
SELECT set_config('app.finance_receipt_backfill', 'on', true);
UPDATE public.finance_payments
SET receipt_number = 'RQ-' || to_char(COALESCE(date, CURRENT_DATE), 'YYMM')
                     || '-' || lpad(nextval('public.finance_receipt_seq')::text, 4, '0')
WHERE receipt_number IS NULL OR btrim(receipt_number) = '';
SELECT set_config('app.finance_receipt_backfill', 'off', true);

COMMIT;

BEGIN;

DROP INDEX IF EXISTS public.idx_finance_payments_receipt;
CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_payments_receipt
    ON public.finance_payments (lower(receipt_number))
    WHERE receipt_number IS NOT NULL AND status = 'posted';

-- ---------------------------------------------------------------------------
-- 4. Allow updating effective_until on active fee rules + lock agreements
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finance_guard_fee_schedule_version()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.name IS DISTINCT FROM OLD.name
       OR NEW.scope_type IS DISTINCT FROM OLD.scope_type
       OR NEW.standard IS DISTINCT FROM OLD.standard
       OR NEW.division IS DISTINCT FROM OLD.division
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.notes IS DISTINCT FROM OLD.notes
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.legacy_source IS DISTINCT FROM OLD.legacy_source
       OR NEW.legacy_id IS DISTINCT FROM OLD.legacy_id THEN
        RAISE EXCEPTION 'A fee schedule rate, scope, or start month cannot be edited; archive and create a new rule.';
    END IF;

    IF OLD.archived_at IS NOT NULL AND (
        NEW.archived_at IS DISTINCT FROM OLD.archived_at
        OR NEW.archived_by IS DISTINCT FROM OLD.archived_by
        OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.effective_until IS DISTINCT FROM OLD.effective_until
    ) THEN
        RAISE EXCEPTION 'An archived fee schedule cannot be changed.';
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_guard_fee_agreement_version()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.student_id IS DISTINCT FROM OLD.student_id
       OR NEW.adjustment_type IS DISTINCT FROM OLD.adjustment_type
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.reason IS DISTINCT FROM OLD.reason
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.legacy_source IS DISTINCT FROM OLD.legacy_source
       OR NEW.legacy_id IS DISTINCT FROM OLD.legacy_id THEN
        RAISE EXCEPTION 'A student fee agreement rate or start month cannot be edited; archive and create a new rule.';
    END IF;

    IF OLD.archived_at IS NOT NULL AND (
        NEW.archived_at IS DISTINCT FROM OLD.archived_at
        OR NEW.archived_by IS DISTINCT FROM OLD.archived_by
        OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.effective_until IS DISTINCT FROM OLD.effective_until
    ) THEN
        RAISE EXCEPTION 'An archived student fee agreement cannot be changed.';
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_lock_fee_agreement_student()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.status <> 'active' THEN
        RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended('finance_fee_agreement|' || NEW.student_id, 0)
    );

    IF EXISTS (
        SELECT 1
        FROM public.finance_student_fee_agreements existing
        WHERE existing.status = 'active'
          AND existing.student_id = NEW.student_id
          AND existing.effective_from = NEW.effective_from
    ) THEN
        RAISE EXCEPTION 'An active fee agreement already starts on % for this student.', NEW.effective_from
            USING ERRCODE = 'unique_violation';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_finance_student_fee_agreements_lock ON public.finance_student_fee_agreements;
CREATE TRIGGER trg_finance_student_fee_agreements_lock
BEFORE INSERT ON public.finance_student_fee_agreements
FOR EACH ROW EXECUTE FUNCTION public.finance_lock_fee_agreement_student();

-- ---------------------------------------------------------------------------
-- 5. Support All-Categories (NULL category_id) on charge:create grants
-- ---------------------------------------------------------------------------
ALTER TABLE public.finance_staff_permissions
    DROP CONSTRAINT IF EXISTS finance_staff_permissions_category_check;

ALTER TABLE public.finance_staff_permissions
    ADD CONSTRAINT finance_staff_permissions_category_check CHECK (
        category_id IS NULL OR capability = 'charge:create'
    );

-- ---------------------------------------------------------------------------
-- 6. Targeted mobile_sync_changes trigger + fee rule triggers + perf indexes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.publish_finance_mobile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  changed_row jsonb := COALESCE(to_jsonb(NEW), to_jsonb(OLD));
  changed_id text := COALESCE(changed_row ->> 'id', TG_TABLE_NAME);
  changed_type text := CASE TG_TABLE_NAME
    WHEN 'finance_obligations' THEN 'finance_obligation'
    WHEN 'finance_payments' THEN 'finance_payment'
    WHEN 'finance_payment_allocations' THEN 'finance_allocation'
    WHEN 'finance_staff_permissions' THEN 'finance_permission'
    WHEN 'finance_credit_refunds' THEN 'finance_payment'
    ELSE 'finance_setup'
  END;
BEGIN
  INSERT INTO public.mobile_sync_changes (
    audience_staff_id, entity_type, entity_id, operation, entity_version, payload
  )
  SELECT DISTINCT device.staff_id,
         changed_type,
         changed_id,
         'invalidate',
         (extract(epoch FROM clock_timestamp()) * 1000)::bigint,
         '{}'::jsonb
  FROM public.mobile_devices device
  JOIN public.staff st ON st.id = device.staff_id
  WHERE device.revoked_at IS NULL
    AND st.is_active = true
    AND (
        lower(COALESCE(st.role, '')) IN ('admin', 'principal', 'vice_principal')
        OR EXISTS (
            SELECT 1
            FROM public.finance_staff_permissions fp
            WHERE fp.staff_id = st.id
              AND fp.revoked_at IS NULL
              AND (fp.valid_from IS NULL OR fp.valid_from <= CURRENT_DATE)
              AND (fp.valid_until IS NULL OR fp.valid_until >= CURRENT_DATE)
        )
    );
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_finance_fee_schedules_mobile_change ON public.finance_fee_schedules;
CREATE TRIGGER trg_finance_fee_schedules_mobile_change
AFTER INSERT OR UPDATE ON public.finance_fee_schedules
FOR EACH ROW EXECUTE FUNCTION public.publish_finance_mobile_change();

DROP TRIGGER IF EXISTS trg_finance_student_fee_agreements_mobile_change ON public.finance_student_fee_agreements;
CREATE TRIGGER trg_finance_student_fee_agreements_mobile_change
AFTER INSERT OR UPDATE ON public.finance_student_fee_agreements
FOR EACH ROW EXECUTE FUNCTION public.publish_finance_mobile_change();

DROP TRIGGER IF EXISTS trg_finance_credit_refunds_mobile_change ON public.finance_credit_refunds;
CREATE TRIGGER trg_finance_credit_refunds_mobile_change
AFTER INSERT ON public.finance_credit_refunds
FOR EACH ROW EXECUTE FUNCTION public.publish_finance_mobile_change();

CREATE INDEX IF NOT EXISTS idx_finance_payments_posted_date
    ON public.finance_payments (date DESC, created_at DESC)
    WHERE status = 'posted';

CREATE INDEX IF NOT EXISTS idx_finance_obligations_active_due
    ON public.finance_obligations (due_date, student_id)
    WHERE voided_at IS NULL AND approval_status = 'approved' AND balance > 0;

-- Restrict direct Data API access for credit refunds and any lingering V1 tables
ALTER TABLE public.finance_credit_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.finance_credit_refunds FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.finance_receipt_seq FROM anon, authenticated;

DO $$
DECLARE
    legacy_table text;
    legacy_tables text[] := ARRAY['fee_plans', 'monthly_fees', 'student_charges', 'payments'];
BEGIN
    FOREACH legacy_table IN ARRAY legacy_tables LOOP
        IF to_regclass('public.' || legacy_table) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', legacy_table);
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', legacy_table);
        END IF;
    END LOOP;
END $$;

COMMIT;
