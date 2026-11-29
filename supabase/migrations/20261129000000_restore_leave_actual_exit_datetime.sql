-- Some existing databases predate the optional exit column in the original
-- leave-table definition. History coalesces it with movement/start timestamps.
-- Restore the nullable field without changing recorded leaves or movements.
ALTER TABLE public.student_leaves
    ADD COLUMN IF NOT EXISTS actual_exit_datetime timestamptz;
