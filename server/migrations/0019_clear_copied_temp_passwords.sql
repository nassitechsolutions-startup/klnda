-- Admins invited before the fix had their temporary password copied into password_hash, where its
-- 72-hour expiry was never checked. Until they change it, that copy is their only "real" password:
-- clear it, so the temporary password keeps working only through temp_password_hash, until it expires.
UPDATE users
   SET password_hash = NULL
 WHERE must_change_password
   AND password_hash IS NOT NULL
   AND password_hash = temp_password_hash;
