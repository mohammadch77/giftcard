-- P1-B follow-ups (B2-STOCK, C-2c, B2-LEGAL, OPS-2b) + P1-D (D10 accounting policy gate).
-- Forward-only. SQLSTATEs: PC001 lifecycle, PC003 catalog/legal/strategy rule, PC005 game/platform/region, PV001 inventory rule.

-- ===================================================================== B2-STOCK: game-account strategies
-- Support both preloaded inventory (AUTO_CODE / PRELOADED_INVENTORY) and per-order creation (MANUAL / PER_ORDER_CREATION)
-- or supplier provisioning (SUPPLIER_API / SUPPLIER_PROVISIONING). Never weakens GIFT_CARD or subscription rules.
INSERT INTO product_type_fulfillment (product_type, method) VALUES
  ('GAME_ACCOUNT', 'AUTO_CODE'),
  ('GAME_ACCOUNT', 'SUPPLIER_API')
ON CONFLICT (product_type, method) DO NOTHING;
--> statement-breakpoint

-- Backfill existing GAME_ACCOUNT variants' account_strategy from their existing fulfillment_method without altering any other column.
UPDATE product_variants v
   SET account_strategy = CASE v.fulfillment_method
         WHEN 'AUTO_CODE' THEN 'PRELOADED_INVENTORY'
         WHEN 'MANUAL' THEN 'PER_ORDER_CREATION'
         WHEN 'SUPPLIER_API' THEN 'SUPPLIER_PROVISIONING'
       END
  FROM products p
 WHERE p.id = v.product_id AND p.type = 'GAME_ACCOUNT' AND v.account_strategy IS NULL;
--> statement-breakpoint

-- ===================================================================== B2-LEGAL: append-only legal clearance log
CREATE TRIGGER catalog_legal_clearances_no_mutation BEFORE UPDATE OR DELETE ON catalog_legal_clearances
  FOR EACH ROW EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER catalog_legal_clearances_no_truncate BEFORE TRUNCATE ON catalog_legal_clearances
  FOR EACH STATEMENT EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint

CREATE FUNCTION catalog_game_account_legally_cleared() RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $fn$
  SELECT coalesce((SELECT kind = 'CLEARED' FROM public.catalog_legal_clearances WHERE scope = 'GAME_ACCOUNT_PUBLICATION' ORDER BY id DESC LIMIT 1), false);
$fn$;
--> statement-breakpoint

-- ===================================================================== catalog_variant_guard (B2-STOCK + B2-LEGAL + C-2)
CREATE OR REPLACE FUNCTION catalog_variant_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_type text; v_pstatus text; v_game uuid; v_ok boolean;
BEGIN
  SELECT type, status, game_id INTO v_type, v_pstatus, v_game FROM public.products WHERE id = NEW.product_id;

  -- B2-STOCK: strategy must exist for GAME_ACCOUNT (matching method via CHECK) and be NULL for every other product type.
  IF v_type = 'GAME_ACCOUNT' AND NEW.account_strategy IS NULL THEN
    NEW.account_strategy := CASE NEW.fulfillment_method
      WHEN 'AUTO_CODE' THEN 'PRELOADED_INVENTORY'
      WHEN 'MANUAL' THEN 'PER_ORDER_CREATION'
      WHEN 'SUPPLIER_API' THEN 'SUPPLIER_PROVISIONING'
    END;
  END IF;
  IF v_type <> 'GAME_ACCOUNT' AND NEW.account_strategy IS NOT NULL THEN
    RAISE EXCEPTION 'account_strategy is only allowed for GAME_ACCOUNT variants' USING ERRCODE = 'PC003';
  END IF;

  -- C-2: the method must suit the product type; on UPDATE it may change only while DRAFT AND only through the recorded, protected change.
  IF TG_OP = 'INSERT' OR NEW.fulfillment_method IS DISTINCT FROM OLD.fulfillment_method THEN
    IF TG_OP = 'UPDATE' THEN
      IF OLD.status <> 'DRAFT' THEN
        RAISE EXCEPTION 'fulfilment method can only change while the variant is DRAFT' USING ERRCODE = 'PC003';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.variant_fulfillment_changes c
                      WHERE c.variant_id = NEW.id AND c.txid = txid_current() AND c.from_method = OLD.fulfillment_method AND c.to_method = NEW.fulfillment_method) THEN
        RAISE EXCEPTION 'a fulfilment-method change must go through the protected change (reason, actor, usage checks)' USING ERRCODE = 'PC003';
      END IF;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.product_type_fulfillment WHERE product_type = v_type AND method = NEW.fulfillment_method) THEN
      RAISE EXCEPTION 'fulfilment method % is not allowed for product type %', NEW.fulfillment_method, v_type USING ERRCODE = 'PC003';
    END IF;
  END IF;

  -- B1/B2: platform is frozen outside DRAFT, must belong to the product's game, and (with a region) the triple must be offered.
  IF TG_OP = 'UPDATE' AND NEW.platform_id IS DISTINCT FROM OLD.platform_id AND OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'the platform can only change while the variant is DRAFT' USING ERRCODE = 'PC003';
  END IF;
  IF NEW.platform_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.platform_id IS DISTINCT FROM OLD.platform_id OR NEW.region_id IS DISTINCT FROM OLD.region_id) THEN
    IF (TG_OP = 'INSERT' OR NEW.platform_id IS DISTINCT FROM OLD.platform_id)
       AND NOT EXISTS (SELECT 1 FROM public.platforms WHERE id = NEW.platform_id AND status = 'ACTIVE') THEN
      RAISE EXCEPTION 'the platform is archived' USING ERRCODE = 'PC005';
    END IF;
    IF v_game IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.game_platforms WHERE game_id = v_game AND platform_id = NEW.platform_id) THEN
        RAISE EXCEPTION 'the game is not offered on this platform' USING ERRCODE = 'PC005';
      END IF;
      IF NEW.region_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.game_platform_regions WHERE game_id = v_game AND platform_id = NEW.platform_id AND region_id = NEW.region_id) THEN
        RAISE EXCEPTION 'the game is not offered on this platform in this region' USING ERRCODE = 'PC005';
      END IF;
    END IF;
  END IF;

  IF NEW.status = 'PUBLISHED' THEN
    IF v_pstatus <> 'PUBLISHED' THEN
      RAISE EXCEPTION 'a variant can only be published under a published product' USING ERRCODE = 'PC001';
    END IF;
    IF NEW.price <= 0 THEN
      RAISE EXCEPTION 'a published variant needs a price above zero' USING ERRCODE = 'PC003';
    END IF;
    IF TG_OP = 'INSERT' OR OLD.status <> 'PUBLISHED' THEN
      SELECT EXISTS (SELECT 1 FROM public.product_type_fulfillment WHERE product_type = v_type AND method = NEW.fulfillment_method) INTO v_ok;
      IF NOT v_ok THEN
        RAISE EXCEPTION 'fulfilment method % is not allowed for product type %', NEW.fulfillment_method, v_type USING ERRCODE = 'PC003';
      END IF;
      IF v_type = 'GAME_ACCOUNT' THEN
        IF v_game IS NULL OR NEW.platform_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.game_account_attributes WHERE variant_id = NEW.id) THEN
          RAISE EXCEPTION 'a game account needs a game, a platform and its typed attributes before publication' USING ERRCODE = 'PC003';
        END IF;
        IF NOT public.catalog_game_account_legally_cleared() THEN
          RAISE EXCEPTION 'game-account publication requires recorded legal clearance (B2-LEGAL)' USING ERRCODE = 'PC003';
        END IF;
      END IF;
      IF (v_game IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.games WHERE id = v_game AND status = 'ACTIVE'))
         OR (NEW.platform_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.platforms WHERE id = NEW.platform_id AND status = 'ACTIVE')) THEN
        RAISE EXCEPTION 'cannot publish a variant of an archived game or platform' USING ERRCODE = 'PC001';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint

-- ===================================================================== catalog_product_guard (B2-LEGAL)
CREATE OR REPLACE FUNCTION catalog_product_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF NEW.status = 'PUBLISHED' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'PUBLISHED') THEN
    IF NOT EXISTS (SELECT 1 FROM public.brands b WHERE b.id = NEW.brand_id AND b.status = 'ACTIVE')
       OR NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.id = NEW.category_id AND c.status = 'ACTIVE') THEN
      RAISE EXCEPTION 'cannot publish a product with an archived brand or category' USING ERRCODE = 'PC001';
    END IF;
    IF NEW.type = 'GAME_ACCOUNT' THEN
      IF NEW.game_id IS NULL THEN
        RAISE EXCEPTION 'a game-account product needs a game before publication' USING ERRCODE = 'PC003';
      END IF;
      IF NOT public.catalog_game_account_legally_cleared() THEN
        RAISE EXCEPTION 'game-account publication requires recorded legal clearance (B2-LEGAL)' USING ERRCODE = 'PC003';
      END IF;
    END IF;
    IF NEW.game_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.games g WHERE g.id = NEW.game_id AND g.status = 'ACTIVE') THEN
      RAISE EXCEPTION 'cannot publish a product of an archived game' USING ERRCODE = 'PC001';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'PUBLISHED' AND NEW.status <> 'PUBLISHED'
     AND EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = NEW.id AND v.status = 'PUBLISHED') THEN
    RAISE EXCEPTION 'product still has published variants' USING ERRCODE = 'PC001';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.game_id IS DISTINCT FROM OLD.game_id THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'the game can only change while the product is DRAFT' USING ERRCODE = 'PC003';
    END IF;
  END IF;
  IF NEW.game_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.game_id IS DISTINCT FROM OLD.game_id) THEN
    IF NOT EXISTS (SELECT 1 FROM public.games g WHERE g.id = NEW.game_id AND g.status = 'ACTIVE') THEN
      RAISE EXCEPTION 'the game is archived' USING ERRCODE = 'PC005';
    END IF;
    IF TG_OP = 'UPDATE' AND EXISTS (
         SELECT 1 FROM public.product_variants v
          WHERE v.product_id = NEW.id AND v.platform_id IS NOT NULL
            AND (NOT EXISTS (SELECT 1 FROM public.game_platforms gp WHERE gp.game_id = NEW.game_id AND gp.platform_id = v.platform_id)
                 OR (v.region_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.game_platform_regions r WHERE r.game_id = NEW.game_id AND r.platform_id = v.platform_id AND r.region_id = v.region_id)))) THEN
      RAISE EXCEPTION 'a variant platform/region is not offered for this game' USING ERRCODE = 'PC005';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint

-- ===================================================================== OPS-2b: replacement codes (immutable, linked, never overwrite original)
ALTER TABLE digital_codes ADD CONSTRAINT digital_codes_replaces_fk FOREIGN KEY (replaces_code_id) REFERENCES digital_codes(id);
--> statement-breakpoint
DROP TRIGGER digital_codes_immutable ON digital_codes;
--> statement-breakpoint
CREATE TRIGGER digital_codes_immutable BEFORE UPDATE ON digital_codes
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('id', 'variant_id', 'batch_id', 'code_fp', 'hmac_version', 'payload_kind', 'expires_at', 'source', 'replaces_code_id', 'created_at');
--> statement-breakpoint

CREATE FUNCTION inventory_code_replacement_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_orig_variant uuid; v_orig_status text;
BEGIN
  IF NEW.replaces_code_id IS NOT NULL THEN
    SELECT variant_id, status INTO v_orig_variant, v_orig_status FROM public.digital_codes WHERE id = NEW.replaces_code_id;
    IF v_orig_variant IS NULL OR v_orig_variant <> NEW.variant_id THEN
      RAISE EXCEPTION 'replacement code must belong to the same variant as the original code' USING ERRCODE = 'PV001';
    END IF;
    IF v_orig_status NOT IN ('EXPIRED', 'VOID') THEN
      RAISE EXCEPTION 'only an EXPIRED or VOID code can be replaced (original is %)', v_orig_status USING ERRCODE = 'PV001';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER digital_codes_replacement_guard BEFORE INSERT ON digital_codes
  FOR EACH ROW EXECUTE FUNCTION inventory_code_replacement_guard();
--> statement-breakpoint

-- ===================================================================== P1-D (D10): accounting policy versions (fail-closed until accountant approval)
CREATE TRIGGER accounting_policy_versions_no_delete BEFORE DELETE ON accounting_policy_versions
  FOR EACH ROW EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER accounting_policy_versions_no_truncate BEFORE TRUNCATE ON accounting_policy_versions
  FOR EACH STATEMENT EXECUTE FUNCTION platform_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER accounting_policy_versions_immutable BEFORE UPDATE ON accounting_policy_versions
  FOR EACH ROW EXECUTE FUNCTION identity_forbid_change('version', 'status', 'accountant_approved', 'accountant_reference', 'revenue_recognition_mode', 'description', 'created_at');
--> statement-breakpoint

INSERT INTO accounting_policy_versions (version, status, accountant_approved, accountant_reference, revenue_recognition_mode, active, description, created_at)
VALUES (
  'd10-provisional-0',
  'PROVISIONAL',
  false,
  NULL,
  'ON_DELIVERY',
  true,
  'PROVISIONAL D10 Mode-B direction (prepayment liability -> revenue on delivery, separate supplier COGS). Fails closed until accountant validation is explicitly recorded.',
  now()
);
--> statement-breakpoint

-- ===================================================================== grants & permissions
SELECT platform_register_grants('product_variants', 'append_only',
  ARRAY['name', 'region_id', 'platform_id', 'face_value', 'face_currency', 'duration_days', 'fulfillment_method', 'account_strategy', 'price', 'sale_price', 'sale_starts_at', 'sale_ends_at', 'attrs', 'status', 'availability', 'updated_at']);
--> statement-breakpoint
SELECT platform_register_grants('catalog_legal_clearances', 'append_only');
--> statement-breakpoint
SELECT platform_register_grants('accounting_policy_versions', 'read_only');
--> statement-breakpoint

INSERT INTO role_permissions (id, role_id, permission, granted_by, granted_at)
SELECT gen_random_uuid(), r.id, p.permission, NULL, now()
  FROM roles r
  CROSS JOIN (VALUES ('catalog.legal.record'), ('inventory.codes.replace')) AS p(permission)
 WHERE r.name = 'owner';
