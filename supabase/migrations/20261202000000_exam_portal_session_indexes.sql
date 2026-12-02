CREATE INDEX IF NOT EXISTS exam_portal_sessions_expires_at ON exam_portal_sessions(expires_at);
CREATE INDEX IF NOT EXISTS exam_portal_admin_sessions_expires_at ON exam_portal_admin_sessions(expires_at);
