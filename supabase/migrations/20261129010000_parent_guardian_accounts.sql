CREATE TABLE public.parent_guardians (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL UNIQUE CHECK (username = lower(username)),
    name text NOT NULL,
    password_hash text,
    session_version integer NOT NULL DEFAULT 0,
    invite_digest text UNIQUE,
    invite_expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((invite_digest IS NULL) = (invite_expires_at IS NULL))
);

CREATE TABLE public.parent_guardian_students (
    guardian_id uuid NOT NULL REFERENCES public.parent_guardians(id) ON DELETE CASCADE,
    student_id text NOT NULL REFERENCES public.students(adm_no) ON UPDATE CASCADE ON DELETE CASCADE,
    PRIMARY KEY (guardian_id, student_id)
);

CREATE INDEX parent_guardian_students_student_idx ON public.parent_guardian_students(student_id);

ALTER TABLE public.parent_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_guardian_students ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parent_guardians, public.parent_guardian_students FROM anon, authenticated;
