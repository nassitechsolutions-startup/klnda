-- KPay is retired: SasPay is the only Mobile Money provider (spec §10.5, decision of 2026-12-12).
--
-- New payments are SasPay's. Rows KPay already settled stay as they are: they are the payment
-- history and the receipts of real or test payments, and payments.provider says who took them.
ALTER TABLE payments ALTER COLUMN provider SET DEFAULT 'saspay';

-- A KPay collection still PENDING can no longer settle: nothing in the code asks KPay any more.
-- Left PENDING it would block every new attempt by that business (one collection at a time), so it
-- is closed as a failure. failed_attempts is NOT incremented: no debit is known to have been
-- refused, and counting it could make the business IMPAYE for our change of provider.
UPDATE payments
   SET status = 'ECHEC',
       failure_code = 'PROVIDER_ERROR',
       failure_message = 'KPay retired before this payment was confirmed'
 WHERE provider = 'kpay'
   AND status = 'PENDING';
