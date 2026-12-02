-- Safe, additive performance indexes for exam portal, discipline, finance, and WhatsApp audit tables.
-- Uses IF EXISTS checks so no existing tables, columns, or workflows are ever modified or removed.

DO $$
BEGIN
    IF to_regclass('public.exam_results') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_exam_results_exam_subject_student ON public.exam_results (exam_id, subject_id, student_id)';
    END IF;

    IF to_regclass('public.exam_portal_audit') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_exam_portal_audit_exam_student_action ON public.exam_portal_audit (exam_id, (details->>''student_id''), action)';
    END IF;

    IF to_regclass('public.discipline_witnesses') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_discipline_witnesses_incident_created ON public.discipline_witnesses (incident_id, created_at)';
    END IF;

    IF to_regclass('public.discipline_evidence') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_discipline_evidence_incident_created ON public.discipline_evidence (incident_id, created_at)';
    END IF;

    IF to_regclass('public.discipline_student_responses') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_discipline_responses_incident_created_desc ON public.discipline_student_responses (incident_id, created_at DESC)';
    END IF;

    IF to_regclass('public.discipline_actions') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_discipline_actions_incident_created ON public.discipline_actions (incident_id, created_at)';
    END IF;

    IF to_regclass('public.discipline_action_updates') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_discipline_action_updates_action_created_desc ON public.discipline_action_updates (action_id, created_at DESC)';
    END IF;

    IF to_regclass('public.discipline_parent_communications') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_discipline_parent_comms_incident_created_desc ON public.discipline_parent_communications (incident_id, created_at DESC)';
    END IF;

    IF to_regclass('public.discipline_incidents') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_discipline_incidents_reported_active ON public.discipline_incidents (reported_at DESC) WHERE deleted_at IS NULL';
    END IF;

    IF to_regclass('public.finance_obligations') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_finance_obligations_student_created_desc ON public.finance_obligations (student_id, created_at DESC, id DESC)';
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_finance_obligations_active_created_desc ON public.finance_obligations (created_at DESC) WHERE voided_at IS NULL';
    END IF;

    IF to_regclass('public.finance_payments') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_finance_payments_posted_created_desc ON public.finance_payments (created_at DESC) WHERE status = ''posted''';
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_finance_payments_strict_unapplied ON public.finance_payments (student_id, date, created_at, id) WHERE status = ''posted'' AND allocation_status = ''strict'' AND unapplied_amount > 0';
    END IF;

    IF to_regclass('public.whatsapp_notification_attempts') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_whatsapp_attempts_status_created_desc ON public.whatsapp_notification_attempts (status, created_at DESC)';
    END IF;

    IF to_regclass('public.whatsapp_notification_audit') IS NOT NULL THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_whatsapp_audit_created_desc ON public.whatsapp_notification_audit (created_at DESC)';
    END IF;
END $$;
