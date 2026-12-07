-- P1-C guards: B10 financial approval thresholds, B12 refund review workflows, B13 refund execution safety.
-- Forward-only; touches only wallet and orders threshold/refund objects created in 0028 plus immutability triggers of wallet_adjustments and refunds.
-- SQLSTATE PO003: settings guard violated.

-- ===================================================================== B10: wallet adjustment threshold versions
CREATE TRIGGER wallet_adjustment_threshold_versions_no_delete BEFORE DELETE ON wallet_adjustment_threshold_versions
  FOR EACH ROW EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER wallet_adjustment_threshold_versions_no_truncate BEFORE TRUNCATE ON wallet_adjustment_threshold_versions
  FOR EACH STATEMENT EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER wallet_adjustment_threshold_versions_immutable BEFORE UPDATE ON wallet_adjustment_threshold_versions
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('id', 'requires_tier2_above_rial', 'auto_approval_allowed', 'source', 'base_seq', 'requested_by', 'reason', 'created_at');
--> statement-breakpoint

CREATE FUNCTION wallet_adjustment_threshold_decision_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_max integer;
BEGIN
  IF OLD.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a decided wallet adjustment threshold version can never change' USING ERRCODE = 'PO003';
  END IF;
  IF NEW.status = 'APPROVED' THEN
    SELECT max(approved_seq) INTO v_max FROM public.wallet_adjustment_threshold_versions;
    IF NEW.approved_seq IS DISTINCT FROM coalesce(v_max, 0) + 1 OR NEW.base_seq IS DISTINCT FROM v_max THEN
      RAISE EXCEPTION 'stale wallet adjustment threshold request: the active version changed since it was requested' USING ERRCODE = 'PO003';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER wallet_adjustment_threshold_versions_decision BEFORE UPDATE ON wallet_adjustment_threshold_versions
  FOR EACH ROW EXECUTE FUNCTION wallet_adjustment_threshold_decision_guard();
--> statement-breakpoint

-- Version 1 seed (B10, fail-closed: threshold = 0 rial, Tier 2 two-person approval required for all adjustments until production amounts are approved).
INSERT INTO wallet_adjustment_threshold_versions (id, requires_tier2_above_rial, auto_approval_allowed, source, status, base_seq, approved_seq, requested_by, reason, decided_by, decision_reason, created_at, decided_at)
VALUES (gen_random_uuid(), 0, false, 'SEED', 'APPROVED', NULL, 1, 'decision:B10:2026-11-22',
        'Initial wallet adjustment threshold approved by owner (DECISIONS seventeenth review, B10 fail-closed)', 'owner-approval:seventeenth-review',
        'approved by the project owner; applied by migration 0029', now(), now());
--> statement-breakpoint

-- ===================================================================== B10 / B12: refund threshold versions
CREATE TRIGGER refund_threshold_versions_no_delete BEFORE DELETE ON refund_threshold_versions
  FOR EACH ROW EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER refund_threshold_versions_no_truncate BEFORE TRUNCATE ON refund_threshold_versions
  FOR EACH STATEMENT EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER refund_threshold_versions_immutable BEFORE UPDATE ON refund_threshold_versions
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('id', 'requires_tier2_above_rial', 'auto_approval_allowed', 'source', 'base_seq', 'requested_by', 'reason', 'created_at');
--> statement-breakpoint

CREATE FUNCTION refund_threshold_decision_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_max integer;
BEGIN
  IF OLD.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a decided refund threshold version can never change' USING ERRCODE = 'PO003';
  END IF;
  IF NEW.status = 'APPROVED' THEN
    SELECT max(approved_seq) INTO v_max FROM public.refund_threshold_versions;
    IF NEW.approved_seq IS DISTINCT FROM coalesce(v_max, 0) + 1 OR NEW.base_seq IS DISTINCT FROM v_max THEN
      RAISE EXCEPTION 'stale refund threshold request: the active version changed since it was requested' USING ERRCODE = 'PO003';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER refund_threshold_versions_decision BEFORE UPDATE ON refund_threshold_versions
  FOR EACH ROW EXECUTE FUNCTION refund_threshold_decision_guard();
--> statement-breakpoint

-- Version 1 seed (B10, fail-closed: threshold = 0 rial, Tier 2 two-person approval required for all refunds until production amounts are approved).
INSERT INTO refund_threshold_versions (id, requires_tier2_above_rial, auto_approval_allowed, source, status, base_seq, approved_seq, requested_by, reason, decided_by, decision_reason, created_at, decided_at)
VALUES (gen_random_uuid(), 0, false, 'SEED', 'APPROVED', NULL, 1, 'decision:B10:2026-11-22',
        'Initial refund approval threshold approved by owner (DECISIONS seventeenth review, B10 fail-closed)', 'owner-approval:seventeenth-review',
        'approved by the project owner; applied by migration 0029', now(), now());
--> statement-breakpoint

-- ===================================================================== update immutability triggers on wallet_adjustments & refunds
DROP TRIGGER wallet_adjustments_immutable ON wallet_adjustments;
--> statement-breakpoint
CREATE TRIGGER wallet_adjustments_immutable BEFORE UPDATE ON wallet_adjustments
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('id', 'user_ref', 'direction', 'amount', 'reason', 'requested_by', 'threshold_version', 'tier', 'created_at');
--> statement-breakpoint

DROP TRIGGER refunds_immutable ON refunds;
--> statement-breakpoint
CREATE TRIGGER refunds_immutable BEFORE UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('id', 'order_id', 'hold_id', 'source', 'suspense_key', 'payment_id', 'requested_by', 'requester_type', 'reason_code', 'amount', 'destination', 'threshold_version', 'tier', 'policy_version', 'eligibility_snapshot', 'evidence_references', 'review_reason', 'decision', 'request_hash', 'created_at');
--> statement-breakpoint

-- ===================================================================== platform register grants
SELECT platform_register_grants('wallet_adjustment_threshold_versions', 'append_only', ARRAY['status', 'approved_seq', 'decided_by', 'decision_reason', 'decided_at']);
--> statement-breakpoint
SELECT platform_register_grants('refund_threshold_versions', 'append_only', ARRAY['status', 'approved_seq', 'decided_by', 'decision_reason', 'decided_at']);
--> statement-breakpoint

-- ===================================================================== role permissions
-- Owner receives the threshold and tier-2 approval permissions. orders.refunds.override_revealed remains granted to NO role by default.
INSERT INTO role_permissions (id, role_id, permission, granted_by, granted_at)
SELECT gen_random_uuid(), r.id, p.permission, NULL, now()
  FROM roles r
  CROSS JOIN (VALUES
    ('wallet.adjust.approve_tier2'),
    ('wallet.settings.thresholds.read'),
    ('wallet.settings.thresholds.request'),
    ('wallet.settings.thresholds.approve'),
    ('orders.refunds.approve_tier2'),
    ('orders.settings.thresholds.read'),
    ('orders.settings.thresholds.request'),
    ('orders.settings.thresholds.approve')
  ) AS p(permission)
 WHERE r.name = 'owner';
