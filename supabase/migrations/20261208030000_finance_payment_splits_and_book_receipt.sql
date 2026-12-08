-- Finance split multi-account collections & written paper receipt book numbers

BEGIN;

-- 1. Add written paper receipt book column (e.g. "Sep 2026 - 8535/160")
ALTER TABLE public.finance_payments
    ADD COLUMN IF NOT EXISTS written_receipt_number text;

CREATE INDEX IF NOT EXISTS idx_finance_payments_written_receipt
    ON public.finance_payments (lower(written_receipt_number))
    WHERE written_receipt_number IS NOT NULL;

-- 2. Allow 'split' method on finance_payments when paid across 2+ accounts/cash
DO $$
DECLARE
    c_name text;
BEGIN
    FOR c_name IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.finance_payments'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%method%'
          AND pg_get_constraintdef(oid) ILIKE '%cash%'
          AND conname <> 'finance_payments_account_check'
    LOOP
        EXECUTE format('ALTER TABLE public.finance_payments DROP CONSTRAINT %I', c_name);
    END LOOP;
END $$;

ALTER TABLE public.finance_payments
    ADD CONSTRAINT finance_payments_method_check
    CHECK (method IN ('cash', 'upi', 'bank', 'split'));

ALTER TABLE public.finance_payments
    DROP CONSTRAINT IF EXISTS finance_payments_account_check;

ALTER TABLE public.finance_payments
    ADD CONSTRAINT finance_payments_account_check CHECK (
        (method = 'cash' AND payment_account_id IS NULL)
        OR (method IN ('upi', 'bank') AND payment_account_id IS NOT NULL)
        OR (method = 'split' AND payment_account_id IS NULL)
        OR legacy_source = 'payments'
    );

-- 3. Immutable child rows recording each account/cash portion of a split collection
CREATE TABLE IF NOT EXISTS public.finance_payment_splits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id uuid NOT NULL REFERENCES public.finance_payments(id) ON DELETE RESTRICT,
    method text NOT NULL CHECK (method IN ('cash', 'upi', 'bank')),
    payment_account_id uuid REFERENCES public.payment_accounts(id) ON DELETE RESTRICT,
    amount numeric(12,2) NOT NULL CHECK (amount > 0),
    reference_number text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT finance_payment_splits_account_check CHECK (
        (method = 'cash' AND payment_account_id IS NULL)
        OR (method IN ('upi', 'bank') AND payment_account_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_finance_payment_splits_payment
    ON public.finance_payment_splits (payment_id, created_at, id);

CREATE INDEX IF NOT EXISTS idx_finance_payment_splits_account
    ON public.finance_payment_splits (payment_account_id)
    WHERE payment_account_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_finance_payment_splits_no_delete ON public.finance_payment_splits;
CREATE TRIGGER trg_finance_payment_splits_no_delete
BEFORE UPDATE OR DELETE ON public.finance_payment_splits
FOR EACH ROW EXECUTE FUNCTION public.finance_reject_delete();

REVOKE ALL ON TABLE public.finance_payment_splits FROM anon, authenticated;

-- 4. Guard written_receipt_number immutability on finance_payments updates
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
       OR NEW.written_receipt_number IS DISTINCT FROM OLD.written_receipt_number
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

-- 5. Reconcile split tender sums with payment header amount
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
    split_total numeric(12,2);
    split_count bigint;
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

    SELECT COALESCE(sum(amount), 0), count(*)
    INTO split_total, split_count
    FROM public.finance_payment_splits
    WHERE payment_id = target_payment_id;

    IF payment_row.allocation_status = 'legacy_snapshot' THEN
        IF allocation_count <> 0
           OR refund_count <> 0
           OR split_count <> 0
           OR payment_row.allocated_amount <> payment_row.amount
           OR payment_row.unapplied_amount <> 0
           OR payment_row.refunded_amount <> 0 THEN
            RAISE EXCEPTION 'Legacy snapshot payment % cannot carry allocation, refund, or split rows.', target_payment_id;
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

    IF payment_row.method = 'split' AND split_count < 2 THEN
        RAISE EXCEPTION 'Split payment % must contain at least two split account/cash entries.', target_payment_id;
    END IF;

    IF (payment_row.method = 'split' OR split_count > 0)
       AND split_total IS DISTINCT FROM payment_row.amount THEN
        RAISE EXCEPTION 'Split tenders for payment % sum to %, expected %.', target_payment_id, split_total, payment_row.amount;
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
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_deferred_check_payment_split()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.finance_assert_payment_reconciled(OLD.payment_id);
    ELSE
        PERFORM public.finance_assert_payment_reconciled(NEW.payment_id);
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_finance_payment_splits_reconcile ON public.finance_payment_splits;
CREATE CONSTRAINT TRIGGER trg_finance_payment_splits_reconcile
AFTER INSERT OR UPDATE OR DELETE ON public.finance_payment_splits
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.finance_deferred_check_payment_split();

COMMIT;
