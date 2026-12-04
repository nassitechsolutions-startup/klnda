-- Payments taken while PAYMENTS_MODE=test (KPay's sandbox, no real money) must stay recognisable
-- after the test period: they are kept out of revenue, their receipts say so, and the subscriptions
-- they paid for are ended when payments go live (lib/paymentsMode.ts).
ALTER TABLE payments ADD COLUMN is_test boolean NOT NULL DEFAULT false;
-- Set when a test payment activates the subscription, cleared when a real one does.
ALTER TABLE subscriptions ADD COLUMN granted_by_test boolean NOT NULL DEFAULT false;
