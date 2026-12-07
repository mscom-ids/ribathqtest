-- Distinguish an explicitly absent student from a genuine zero or an unentered mark.
ALTER TABLE public.exam_results
    ADD COLUMN IF NOT EXISTS is_absent boolean NOT NULL DEFAULT false;
