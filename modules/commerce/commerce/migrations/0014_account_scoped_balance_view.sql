-- Keep account_id on the outer batch row so SQLite can seek to the account
-- before reading holds. A dispute or period conflict only freezes availability.
DROP VIEW IF EXISTS starter_batch_balance;
CREATE VIEW starter_batch_balance AS
  SELECT b.*,
    CASE
      WHEN EXISTS (
        SELECT 1 FROM starter_active_service_windows w
         WHERE w.charge_id = b.id AND w.status = 'disputed'
      ) OR EXISTS (
        SELECT 1 FROM starter_charges c
          JOIN starter_subscription_periods p
            ON p.order_id = c.order_id
           AND p.subscription_ref = c.subscription_ref
           AND p.cycle_ref = c.cycle_ref
         WHERE c.id = b.id AND p.conflict_event_ref IS NOT NULL
      ) THEN 0
      ELSE b.units - COALESCE((
        SELECT SUM(h.units) FROM starter_holds h JOIN starter_tasks t ON t.id = h.task_id
         WHERE h.batch_id = b.id AND t.state IN ('spent', 'held')
      ), 0)
    END AS available,
    COALESCE((
      SELECT SUM(h.units) FROM starter_holds h JOIN starter_tasks t ON t.id = h.task_id
       WHERE h.batch_id = b.id AND t.state = 'spent'
    ), 0) AS spent,
    COALESCE((
      SELECT SUM(h.units) FROM starter_holds h JOIN starter_tasks t ON t.id = h.task_id
       WHERE h.batch_id = b.id AND t.state = 'held'
    ), 0) AS held
  FROM starter_credit_batches b;
