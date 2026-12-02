-- Failed notifications kept their payload, so an admin invitation that could not be sent left its
-- temporary password in the queue indefinitely. markFailed now clears it in the same statement, as
-- markSent always did; this clears the rows that failed before that change.
UPDATE notifications
   SET payload = '{}'::jsonb
 WHERE status = 'failed'
   AND template_key IN ('admin_invite', 'password_reset')
   AND payload <> '{}'::jsonb;
