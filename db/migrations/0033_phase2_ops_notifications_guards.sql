-- Phase 2: Operational job locks/runs (ORD-1/OPS-3) and B7 notifications guards, seeds, grants, and permissions.
-- Forward-only.

-- ===================================================================== operational_job_locks
CREATE TRIGGER operational_job_locks_no_delete BEFORE DELETE ON operational_job_locks
  FOR EACH ROW EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER operational_job_locks_no_truncate BEFORE TRUNCATE ON operational_job_locks
  FOR EACH STATEMENT EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER operational_job_locks_immutable BEFORE UPDATE ON operational_job_locks
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('job_name', 'critical');
--> statement-breakpoint

INSERT INTO operational_job_locks (job_name, critical, enabled, interval_seconds, updated_at) VALUES
  ('OUTBOX_DISPATCH',        true,  true, 5,     now()),
  ('EXPIRE_ORDERS',          true,  true, 60,    now()),
  ('RELEASE_RESERVATIONS',   true,  true, 60,    now()),
  ('VERIFY_PAYMENTS',        true,  true, 60,    now()),
  ('SYNC_SUPPLIER_ORDERS',   true,  true, 120,   now()),
  ('SYNC_SUPPLIER_CATALOG',  false, true, 900,   now()),
  ('RECONCILE_REFUNDS',      true,  true, 180,   now()),
  ('DAILY_RECONCILIATION',   true,  true, 86400, now()),
  ('EXPIRE_CODES',           true,  true, 300,   now()),
  ('DISPATCH_NOTIFICATIONS', false, true, 30,    now())
ON CONFLICT (job_name) DO NOTHING;
--> statement-breakpoint

-- ===================================================================== operational_job_runs (append-only, finish columns mutable once)
CREATE TRIGGER operational_job_runs_no_delete BEFORE DELETE ON operational_job_runs
  FOR EACH ROW EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER operational_job_runs_no_truncate BEFORE TRUNCATE ON operational_job_runs
  FOR EACH STATEMENT EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER operational_job_runs_immutable BEFORE UPDATE ON operational_job_runs
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('id', 'job_name', 'trigger', 'triggered_by', 'started_at');
--> statement-breakpoint

-- ===================================================================== notifications (B7 ready-notices only, append-only)
CREATE TRIGGER notifications_no_delete BEFORE DELETE ON notifications
  FOR EACH ROW EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER notifications_no_truncate BEFORE TRUNCATE ON notifications
  FOR EACH STATEMENT EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER notifications_immutable BEFORE UPDATE ON notifications
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('id', 'user_ref', 'channel', 'kind', 'title', 'body', 'reference_type', 'reference_id', 'idempotency_key', 'created_at');
--> statement-breakpoint

-- ===================================================================== grants & permissions
SELECT platform_register_grants('operational_job_locks', 'append_only',
  ARRAY['enabled', 'interval_seconds', 'lease_owner', 'lease_until', 'last_run_id', 'last_started_at', 'last_finished_at', 'last_status', 'last_error_code', 'consecutive_failures', 'updated_at']);
--> statement-breakpoint
SELECT platform_register_grants('operational_job_runs', 'append_only',
  ARRAY['status', 'processed_count', 'detail', 'error_code', 'finished_at']);
--> statement-breakpoint
SELECT platform_register_grants('notifications', 'append_only',
  ARRAY['status', 'attempts', 'last_error', 'read_at', 'sent_at', 'updated_at']);
--> statement-breakpoint

INSERT INTO role_permissions (id, role_id, permission, granted_by, granted_at)
SELECT gen_random_uuid(), r.id, p.permission, NULL, now()
  FROM roles r
  CROSS JOIN (VALUES ('notifications.read'), ('notifications.dispatch')) AS p(permission)
 WHERE r.name = 'owner';
