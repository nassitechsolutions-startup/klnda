-- A claimed notification is reserved until claimed_until, so a second worker running at the same
-- time skips it (src/lib/notifications/queue.ts, claimDue). The previous claim took row locks with a
-- lone SELECT ... FOR UPDATE SKIP LOCKED, whose locks ended with the statement: two overlapping
-- workers could both claim, and both send, the same message.
-- NULL means never claimed. A run that dies before sending leaves the reservation to lapse, and the
-- row is claimed again once claimed_until has passed.
ALTER TABLE notifications ADD COLUMN claimed_until timestamptz;
