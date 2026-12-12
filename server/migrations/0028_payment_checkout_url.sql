-- SasPay on Orange Money answers a collection with a checkout page instead of a push: the payer
-- approves the debit there (spec §10.5, decision of 2026-12-12). Stored on the payment so a
-- business that reloads its subscription page can open the page again while the payment is
-- pending; without it, the link was lost and the pending row blocked any new attempt.
-- Only ever an https URL (lib/providers/saspay.ts), and only returned for a PENDING payment.
ALTER TABLE payments ADD COLUMN checkout_url text;

-- With SasPay's fee taken out of the price (fee_charge_mode DEDUCTED), what the platform actually
-- receives differs from amount_xaf. Both figures are recorded from the provider's own verify
-- answer when the payment settles, so the accounts reconcile without SasPay's dashboard. NULL for a
-- provider that does not report them.
ALTER TABLE payments ADD COLUMN net_amount_xaf numeric(12, 2);
ALTER TABLE payments ADD COLUMN fee_amount_xaf numeric(12, 2);
