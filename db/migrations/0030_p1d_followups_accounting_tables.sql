CREATE TABLE "catalog_legal_clearances" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "catalog_legal_clearances_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"scope" text NOT NULL,
	"kind" text NOT NULL,
	"reference" text NOT NULL,
	"note" text NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "catalog_legal_clearances_scope" CHECK ("catalog_legal_clearances"."scope" in ('GAME_ACCOUNT_PUBLICATION')),
	CONSTRAINT "catalog_legal_clearances_kind" CHECK ("catalog_legal_clearances"."kind" in ('CLEARED','REVOKED')),
	CONSTRAINT "catalog_legal_clearances_ref" CHECK (char_length(btrim("catalog_legal_clearances"."reference")) between 3 and 200),
	CONSTRAINT "catalog_legal_clearances_note" CHECK (char_length(btrim("catalog_legal_clearances"."note")) between 10 and 1000)
);
--> statement-breakpoint
CREATE TABLE "accounting_policy_versions" (
	"version" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"accountant_approved" boolean DEFAULT false NOT NULL,
	"accountant_reference" text,
	"revenue_recognition_mode" text DEFAULT 'ON_DELIVERY' NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "accounting_policy_status" CHECK ("accounting_policy_versions"."status" IN ('PROVISIONAL','APPROVED')),
	CONSTRAINT "accounting_policy_mode" CHECK ("accounting_policy_versions"."revenue_recognition_mode" IN ('ON_DELIVERY')),
	CONSTRAINT "accounting_policy_approval" CHECK (("accounting_policy_versions"."status" = 'PROVISIONAL' AND "accounting_policy_versions"."accountant_approved" = false)
        OR ("accounting_policy_versions"."status" = 'APPROVED' AND "accounting_policy_versions"."accountant_approved" = true AND char_length(btrim(coalesce("accounting_policy_versions"."accountant_reference", ''))) >= 5))
);
--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "account_strategy" text;--> statement-breakpoint
ALTER TABLE "digital_codes" ADD COLUMN "source" text DEFAULT 'IMPORT' NOT NULL;--> statement-breakpoint
ALTER TABLE "digital_codes" ADD COLUMN "replaces_code_id" uuid;--> statement-breakpoint
CREATE INDEX "catalog_legal_clearances_scope_idx" ON "catalog_legal_clearances" USING btree ("scope","id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "accounting_policy_active_uq" ON "accounting_policy_versions" USING btree ("active") WHERE "accounting_policy_versions"."active";--> statement-breakpoint
CREATE UNIQUE INDEX "digital_codes_replaces_uq" ON "digital_codes" USING btree ("replaces_code_id") WHERE "digital_codes"."replaces_code_id" is not null;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_account_strategy" CHECK ("product_variants"."account_strategy" is null
        or ("product_variants"."account_strategy" = 'PRELOADED_INVENTORY' and "product_variants"."fulfillment_method" = 'AUTO_CODE')
        or ("product_variants"."account_strategy" = 'PER_ORDER_CREATION' and "product_variants"."fulfillment_method" = 'MANUAL')
        or ("product_variants"."account_strategy" = 'SUPPLIER_PROVISIONING' and "product_variants"."fulfillment_method" = 'SUPPLIER_API'));--> statement-breakpoint
ALTER TABLE "digital_codes" ADD CONSTRAINT "digital_codes_source" CHECK ("digital_codes"."source" in ('IMPORT','SUPPLIER_REPLACEMENT'));--> statement-breakpoint
ALTER TABLE "digital_codes" ADD CONSTRAINT "digital_codes_replacement_pair" CHECK (("digital_codes"."source" = 'IMPORT' and "digital_codes"."replaces_code_id" is null)
       or ("digital_codes"."source" = 'SUPPLIER_REPLACEMENT' and "digital_codes"."replaces_code_id" is not null and "digital_codes"."replaces_code_id" <> "digital_codes"."id"));