CREATE TABLE "operational_job_locks" (
	"job_name" text PRIMARY KEY NOT NULL,
	"critical" boolean DEFAULT true NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"interval_seconds" integer NOT NULL,
	"lease_owner" text,
	"lease_until" timestamp with time zone,
	"last_run_id" uuid,
	"last_started_at" timestamp with time zone,
	"last_finished_at" timestamp with time zone,
	"last_status" text,
	"last_error_code" text,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "operational_job_locks_name" CHECK ("operational_job_locks"."job_name" in ('OUTBOX_DISPATCH','EXPIRE_ORDERS','RELEASE_RESERVATIONS','VERIFY_PAYMENTS','SYNC_SUPPLIER_ORDERS','SYNC_SUPPLIER_CATALOG','RECONCILE_REFUNDS','DAILY_RECONCILIATION','EXPIRE_CODES','DISPATCH_NOTIFICATIONS')),
	CONSTRAINT "operational_job_locks_critical_enabled" CHECK (not "operational_job_locks"."critical" or "operational_job_locks"."enabled" = true),
	CONSTRAINT "operational_job_locks_interval" CHECK ("operational_job_locks"."interval_seconds" between 5 and 86400),
	CONSTRAINT "operational_job_locks_status" CHECK ("operational_job_locks"."last_status" is null or "operational_job_locks"."last_status" in ('RUNNING','SUCCEEDED','FAILED','SKIPPED')),
	CONSTRAINT "operational_job_locks_failures" CHECK ("operational_job_locks"."consecutive_failures" >= 0),
	CONSTRAINT "operational_job_locks_lease_pair" CHECK (("operational_job_locks"."lease_owner" is null) = ("operational_job_locks"."lease_until" is null))
);
--> statement-breakpoint
CREATE TABLE "operational_job_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job_name" text NOT NULL,
	"trigger" text NOT NULL,
	"triggered_by" text NOT NULL,
	"status" text NOT NULL,
	"processed_count" integer DEFAULT 0 NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_code" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "operational_job_runs_name" CHECK ("operational_job_runs"."job_name" in ('OUTBOX_DISPATCH','EXPIRE_ORDERS','RELEASE_RESERVATIONS','VERIFY_PAYMENTS','SYNC_SUPPLIER_ORDERS','SYNC_SUPPLIER_CATALOG','RECONCILE_REFUNDS','DAILY_RECONCILIATION','EXPIRE_CODES','DISPATCH_NOTIFICATIONS')),
	CONSTRAINT "operational_job_runs_trigger" CHECK ("operational_job_runs"."trigger" in ('SCHEDULED','MANUAL')),
	CONSTRAINT "operational_job_runs_status" CHECK ("operational_job_runs"."status" in ('RUNNING','SUCCEEDED','FAILED','SKIPPED')),
	CONSTRAINT "operational_job_runs_processed" CHECK ("operational_job_runs"."processed_count" >= 0),
	CONSTRAINT "operational_job_runs_detail_obj" CHECK (jsonb_typeof("operational_job_runs"."detail") = 'object' and pg_column_size("operational_job_runs"."detail") <= 8192)
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_ref" text NOT NULL,
	"channel" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"reference_type" text NOT NULL,
	"reference_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"read_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "notifications_channel" CHECK ("notifications"."channel" in ('IN_APP','SMS')),
	CONSTRAINT "notifications_kind" CHECK ("notifications"."kind" in ('ORDER_PAID','ORDER_READY','ORDER_CANCELLED','ORDER_EXPIRED','ORDER_ON_HOLD','REFUND_COMPLETED','SYSTEM_NOTICE')),
	CONSTRAINT "notifications_status" CHECK ("notifications"."status" in ('PENDING','SENT','FAILED','READ')),
	CONSTRAINT "notifications_text_len" CHECK (char_length("notifications"."title") between 1 and 200 and char_length("notifications"."body") between 1 and 500),
	CONSTRAINT "notifications_no_secret_labels" CHECK ("notifications"."body" !~* '(password|passwd|totp|secret_key|private_key)\s*[:=]'),
	CONSTRAINT "notifications_attempts" CHECK ("notifications"."attempts" >= 0)
);
--> statement-breakpoint
CREATE INDEX "operational_job_runs_job_started_idx" ON "operational_job_runs" USING btree ("job_name","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_idempotency_uq" ON "notifications" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "notifications" USING btree ("user_ref","created_at");--> statement-breakpoint
CREATE INDEX "notifications_pending_sms_idx" ON "notifications" USING btree ("created_at") WHERE "notifications"."channel" = 'SMS' and "notifications"."status" = 'PENDING';