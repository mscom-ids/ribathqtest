-- Additive table for Parent mobile app devices, rotating refresh tokens, and FCM push notification tokens.
CREATE TABLE IF NOT EXISTS public.parent_devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id text REFERENCES public.students(adm_no) ON UPDATE CASCADE ON DELETE CASCADE,
    guardian_id uuid REFERENCES public.parent_guardians(id) ON DELETE CASCADE,
    installation_id text NOT NULL,
    platform text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
    device_name text,
    app_version text,
    os_version text,
    push_token text,
    refresh_token_hash bytea,
    refresh_expires_at timestamptz,
    revoked_at timestamptz,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT parent_devices_owner_check CHECK (student_id IS NOT NULL OR guardian_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_parent_devices_student_install
    ON public.parent_devices (student_id, installation_id)
    WHERE student_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_parent_devices_guardian_install
    ON public.parent_devices (guardian_id, installation_id)
    WHERE guardian_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_parent_devices_active_push
    ON public.parent_devices (student_id, guardian_id)
    WHERE push_token IS NOT NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_parent_devices_push_token
    ON public.parent_devices (push_token)
    WHERE push_token IS NOT NULL;

ALTER TABLE public.parent_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parent_devices FROM anon, authenticated;
