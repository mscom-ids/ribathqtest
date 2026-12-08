-- Structured numeric Fee Receipt Number + auto-calculated Receipt Book Number (50 receipts per book)

BEGIN;

ALTER TABLE public.finance_payments
    ADD COLUMN IF NOT EXISTS fee_receipt_number bigint
        CHECK (fee_receipt_number IS NULL OR fee_receipt_number > 0),
    ADD COLUMN IF NOT EXISTS fee_receipt_book_number bigint
        CHECK (fee_receipt_book_number IS NULL OR fee_receipt_book_number > 0);

CREATE INDEX IF NOT EXISTS idx_finance_payments_fee_receipt_no
    ON public.finance_payments (fee_receipt_number, fee_receipt_book_number)
    WHERE fee_receipt_number IS NOT NULL;

CREATE OR REPLACE FUNCTION public.finance_guard_payment_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_backfill boolean :=
        current_setting('app.finance_receipt_backfill', true) = 'on'
        AND OLD.receipt_number IS NULL
        AND NEW.receipt_number IS NOT NULL;
    written_receipt_backfill boolean :=
        current_setting('app.finance_written_receipt_backfill', true) = 'on'
        AND OLD.fee_receipt_number IS NULL
        AND NEW.fee_receipt_number IS NOT NULL;
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.student_id IS DISTINCT FROM OLD.student_id
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.method IS DISTINCT FROM OLD.method
       OR NEW.payment_account_id IS DISTINCT FROM OLD.payment_account_id
       OR (NOT receipt_backfill AND NEW.receipt_number IS DISTINCT FROM OLD.receipt_number)
       OR NEW.written_receipt_number IS DISTINCT FROM OLD.written_receipt_number
       OR (NOT written_receipt_backfill AND NEW.fee_receipt_number IS DISTINCT FROM OLD.fee_receipt_number)
       OR (NOT written_receipt_backfill AND NEW.fee_receipt_book_number IS DISTINCT FROM OLD.fee_receipt_book_number)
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

    IF receipt_backfill OR written_receipt_backfill THEN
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

    IF NEW.allocated_amount < 0
       OR NEW.unapplied_amount < 0
       OR COALESCE(NEW.refunded_amount, 0) < 0
       OR NEW.allocated_amount + NEW.unapplied_amount <> NEW.amount
       OR COALESCE(NEW.refunded_amount, 0) > NEW.unapplied_amount THEN
        RAISE EXCEPTION 'Invalid payment allocation or refund amounts.';
    END IF;

    RETURN NEW;
END;
$$;

-- Backfill existing N/B written receipt entries (e.g. "7532/151", "6801/137")
-- without altering system receipt_number (e.g. "RQ-2612-0047").
SET LOCAL app.finance_written_receipt_backfill = 'on';

UPDATE public.finance_payments
SET fee_receipt_number = ((regexp_match(written_receipt_number, '^\s*([0-9]+)\s*/\s*([0-9]+)\s*$'))[1])::bigint,
    fee_receipt_book_number = ((regexp_match(written_receipt_number, '^\s*([0-9]+)\s*/\s*([0-9]+)\s*$'))[2])::bigint
WHERE written_receipt_number ~ '^\s*[0-9]+\s*/\s*[0-9]+\s*$'
  AND fee_receipt_number IS NULL;

COMMIT;
