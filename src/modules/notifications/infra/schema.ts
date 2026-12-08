import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Notifications module tables (B7: ready-notices ONLY — NEVER codes, credentials, passwords, or OTP secrets).
 * Rows are append-only / status-updated only, never deleted (P-7).
 */
const ts = (n: string) => timestamp(n, { withTimezone: true });

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey(),
    userRef: text("user_ref").notNull(),
    channel: text("channel").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    referenceType: text("reference_type").notNull(),
    referenceId: text("reference_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    readAt: ts("read_at"),
    sentAt: ts("sent_at"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    check("notifications_channel", sql`${t.channel} in ('IN_APP','SMS')`),
    check("notifications_kind", sql`${t.kind} in ('ORDER_PAID','ORDER_READY','ORDER_CANCELLED','ORDER_EXPIRED','ORDER_ON_HOLD','REFUND_COMPLETED','SYSTEM_NOTICE')`),
    check("notifications_status", sql`${t.status} in ('PENDING','SENT','FAILED','READ')`),
    check("notifications_text_len", sql`char_length(${t.title}) between 1 and 200 and char_length(${t.body}) between 1 and 500`),
    check("notifications_no_secret_labels", sql`${t.body} !~* '(password|passwd|totp|secret_key|private_key)\\s*[:=]'`),
    check("notifications_attempts", sql`${t.attempts} >= 0`),
    uniqueIndex("notifications_idempotency_uq").on(t.idempotencyKey),
    index("notifications_user_created_idx").on(t.userRef, t.createdAt),
    index("notifications_pending_sms_idx").on(t.createdAt).where(sql`${t.channel} = 'SMS' and ${t.status} = 'PENDING'`),
  ],
);
