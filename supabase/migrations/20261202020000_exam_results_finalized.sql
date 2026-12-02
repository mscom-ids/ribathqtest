-- Safe, additive columns to track explicit exam finalization and pass round-off verification.
ALTER TABLE public.exams
    ADD COLUMN IF NOT EXISTS results_finalized boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS finalized_at timestamptz,
    ADD COLUMN IF NOT EXISTS finalized_by text;
