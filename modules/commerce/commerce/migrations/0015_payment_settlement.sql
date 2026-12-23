-- Evidence is separate from the original per-payment projection and the credit ledger.
CREATE TABLE IF NOT EXISTS starter_order_merchants (
  order_id TEXT PRIMARY KEY NOT NULL REFERENCES starter_orders(id),
  merchant_ref TEXT NOT NULL CHECK (length(merchant_ref) > 0)
);

CREATE TABLE IF NOT EXISTS starter_refund_evidence (
  provider TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('test','live')),
  refund_ref TEXT NOT NULL CHECK (length(refund_ref) > 0),
  payment_ref TEXT NOT NULL CHECK (length(payment_ref) > 0),
  amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
  source_event_ref TEXT NOT NULL,
  original_amount INTEGER CHECK (original_amount IS NULL OR original_amount > 0),
  merchant_ref TEXT,
  alias_ref TEXT,
  conflicted INTEGER NOT NULL DEFAULT 0 CHECK (conflicted IN (0,1)),
  applied_event_ref TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, environment, refund_ref)
);
CREATE INDEX IF NOT EXISTS starter_refund_evidence_payment
  ON starter_refund_evidence(provider, environment, payment_ref);
CREATE INDEX IF NOT EXISTS starter_refund_evidence_alias
  ON starter_refund_evidence(provider, environment, alias_ref);

CREATE TABLE IF NOT EXISTS starter_dispute_cases (
  provider TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('test','live')),
  payment_ref TEXT NOT NULL,
  dispute_ref TEXT NOT NULL,
  charge_id TEXT REFERENCES starter_charges(id),
  order_id TEXT REFERENCES starter_orders(id),
  account_id TEXT REFERENCES starter_accounts(id),
  merchant_ref TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','won','lost')),
  stage TEXT NOT NULL DEFAULT '',
  dispute_amount INTEGER CHECK (dispute_amount IS NULL OR dispute_amount >= 0),
  currency TEXT,
  source_event_ref TEXT NOT NULL,
  upstream_at_ms INTEGER NOT NULL,
  legacy INTEGER NOT NULL DEFAULT 0 CHECK (legacy IN (0,1)),
  adopted INTEGER NOT NULL DEFAULT 0 CHECK (adopted IN (0,1)),
  reclaim_applied INTEGER NOT NULL DEFAULT 0 CHECK (reclaim_applied IN (0,1)),
  PRIMARY KEY (provider, environment, payment_ref, dispute_ref),
  UNIQUE (provider, environment, dispute_ref)
);
CREATE INDEX IF NOT EXISTS starter_dispute_cases_charge ON starter_dispute_cases(charge_id);
CREATE INDEX IF NOT EXISTS starter_dispute_cases_history
  ON starter_dispute_cases(environment, legacy, upstream_at_ms);
CREATE INDEX IF NOT EXISTS starter_dispute_cases_order
  ON starter_dispute_cases(provider, environment, order_id);

-- Read-path indexes for per-channel webhook health & return reminder lookups.
CREATE INDEX IF NOT EXISTS starter_payment_events_env_provider_received
  ON starter_payment_events(environment, provider, received);
CREATE INDEX IF NOT EXISTS starter_billing_reviews_order
  ON starter_billing_reviews(provider, environment, order_id);
CREATE INDEX IF NOT EXISTS starter_payment_disputes_order
  ON starter_payment_disputes(provider, environment, order_id);

CREATE TABLE IF NOT EXISTS starter_dispute_decisions (
  provider TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('test','live')),
  payment_ref TEXT NOT NULL,
  dispute_ref TEXT NOT NULL,
  charge_id TEXT NOT NULL REFERENCES starter_charges(id),
  action TEXT NOT NULL CHECK (action IN ('recorded','executed')),
  actor TEXT NOT NULL,
  request_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  evidence_ref TEXT,
  detail TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, environment, payment_ref, dispute_ref),
  UNIQUE (actor, request_id),
  FOREIGN KEY (provider, environment, payment_ref, dispute_ref)
    REFERENCES starter_dispute_cases(provider, environment, payment_ref, dispute_ref)
);
CREATE UNIQUE INDEX IF NOT EXISTS starter_dispute_decisions_evidence
  ON starter_dispute_decisions(environment, evidence_ref) WHERE evidence_ref IS NOT NULL;

-- Older writers can still create unlinked projections between migration and rollout.
-- Archive those rows without inferring ownership or changing a single entitlement.
CREATE TRIGGER IF NOT EXISTS starter_capture_dispute_history
AFTER INSERT ON starter_payment_disputes WHEN NEW.charge_id IS NULL
BEGIN
  INSERT INTO starter_dispute_cases(
    provider, environment, payment_ref, dispute_ref, order_id, status, stage,
    dispute_amount, currency, source_event_ref, upstream_at_ms, legacy, reclaim_applied
  ) VALUES (
    NEW.provider, NEW.environment, NEW.payment_ref, NEW.dispute_ref, NEW.order_id, NEW.status, NEW.stage,
    NEW.dispute_amount, NEW.currency, NEW.source_event_ref, NEW.upstream_at_ms, 1, NEW.reclaim_applied
  ) ON CONFLICT DO NOTHING;
END;

-- Older writers upsert the projection before any balance changes. Reject that
-- entire batch for a decided case. Current writers update its status in place.
CREATE TRIGGER IF NOT EXISTS starter_guard_decided_dispute
BEFORE INSERT ON starter_payment_disputes
WHEN EXISTS (
  SELECT 1 FROM starter_dispute_decisions x
   WHERE x.provider = NEW.provider AND x.environment = NEW.environment
     AND x.payment_ref = NEW.payment_ref AND x.dispute_ref = NEW.dispute_ref
)
BEGIN
  SELECT RAISE(ABORT, 'dispute_already_decided');
END;

INSERT INTO starter_dispute_cases(
  provider, environment, payment_ref, dispute_ref, order_id, status, stage,
  dispute_amount, currency, source_event_ref, upstream_at_ms, legacy, reclaim_applied
)
SELECT provider, environment, payment_ref, dispute_ref, order_id, status, stage,
       dispute_amount, currency, source_event_ref, upstream_at_ms, 1, reclaim_applied
  FROM starter_payment_disputes WHERE charge_id IS NULL
ON CONFLICT DO NOTHING;
