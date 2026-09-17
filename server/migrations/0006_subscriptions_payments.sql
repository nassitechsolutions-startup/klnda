-- klnda-spec.md §5.6. Subscriptions and Mobile Money payments.
CREATE TABLE subscriptions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  plan                subscription_plan   NOT NULL,
  status              subscription_status NOT NULL,
  amount_xaf          integer NOT NULL DEFAULT 0,       -- gelé au moment de la souscription (§10.4)

  trial_started_at    timestamptz,                      -- = validation KYC (§10.2)
  trial_ends_at       timestamptz,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  next_due_on         date,                             -- « Prochaine échéance »
  auto_renew          boolean NOT NULL DEFAULT true,

  failed_attempts     smallint NOT NULL DEFAULT 0,      -- 2 échecs ⇒ IMPAYE (§10.5)
  past_due_since      date,
  cut_off_at          timestamptz,                      -- accès coupé automatiquement
  cancel_requested_at timestamptz,
  access_ends_at      timestamptz,                      -- fin de période déjà payée
  previous_plan       subscription_plan,                -- pour la réactivation
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sub_active_per_biz ON subscriptions (business_id)
  WHERE status IN ('ESSAI','ACTIF','IMPAYE','COUPE','RESILIE');
CREATE INDEX sub_status_idx ON subscriptions (status, next_due_on);

CREATE TABLE payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  business_id    uuid NOT NULL REFERENCES businesses(id),
  provider       text NOT NULL DEFAULT 'kpay',          -- KPay : agrégateur Mobile Money (MTN MoMo + Orange Money), §10.5
  provider_ref   text UNIQUE,                           -- 'MM-8841029'
  msisdn         text,                                  -- numéro débité
  amount_xaf     integer NOT NULL,
  period_label   text NOT NULL,                         -- 'juil. 2026' | '2026'
  period_start   date,
  period_end     date,
  status         payment_status NOT NULL DEFAULT 'PENDING',
  attempted_at   timestamptz NOT NULL DEFAULT now(),
  paid_at        timestamptz,
  failure_code   text,
  failure_message text,
  receipt_url    text,                                  -- NULL si ECHEC (§17.15)
  retry_of       uuid REFERENCES payments(id),
  idempotency_key text UNIQUE,
  raw_callback   jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_biz_idx ON payments (business_id, attempted_at DESC);
