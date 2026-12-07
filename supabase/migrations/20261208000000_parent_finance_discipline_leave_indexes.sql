-- Covering & lookup indexes for parent portal finance, parent-visible discipline notices, and pending out-campus leave queues.

CREATE INDEX IF NOT EXISTS idx_student_leaves_pending_outcampus
  ON public.student_leaves (created_at DESC)
  WHERE status = 'pending' AND institutional_leave_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_finance_obligations_parent_summary
  ON public.finance_obligations (student_id, due_date, created_at)
  WHERE voided_at IS NULL AND approval_status = 'approved';

CREATE INDEX IF NOT EXISTS idx_finance_payments_parent_history
  ON public.finance_payments (student_id, date DESC, created_at DESC)
  WHERE status = 'posted';

CREATE INDEX IF NOT EXISTS idx_discipline_incidents_parent_visible
  ON public.discipline_incidents (student_id, reported_at DESC)
  WHERE deleted_at IS NULL AND parent_notification_required = true;
