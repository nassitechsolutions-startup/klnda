-- A superadmin can issue a fresh temporary password to an invited admin who never activated their
-- account (the first e-mail was lost, or the 72 hours ran out). The moderation log records it
-- like the creation and the removal.
ALTER TYPE moderation_action ADD VALUE IF NOT EXISTS 'admin_reinvite';
