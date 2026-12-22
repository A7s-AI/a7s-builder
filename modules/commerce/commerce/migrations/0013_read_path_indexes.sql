-- Include refunded charges in order lookups. The partial unique index still
-- enforces one active charge per cycle and permits a purchase after refund.
CREATE INDEX IF NOT EXISTS starter_charges_order ON starter_charges(order_id);

-- Keep buyer lookups on starter_orders_buyer even without planner statistics.
CREATE INDEX IF NOT EXISTS starter_orders_recent ON starter_orders(created DESC, id DESC);
CREATE INDEX IF NOT EXISTS starter_credit_ledger_recent
  ON starter_credit_ledger(created DESC, batch_id DESC, task_id DESC, action DESC);
CREATE INDEX IF NOT EXISTS starter_admin_audit_target ON starter_admin_audit(target_id, created DESC);
