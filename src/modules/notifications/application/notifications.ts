import { sql } from "drizzle-orm";
import type { Clock } from "@/platform/clock";
import type { Database, Tx } from "@/platform/db";
import { withTransaction } from "@/platform/db";
import { DomainError, isDomainError } from "@/platform/errors";
import { isUuid, uuidv7 } from "@/platform/ids";
import type { SmsProvider } from "@/platform/sms";
import { assertSafeNotificationContent, enqueueNotificationSchema } from "../domain/rules";
import type { EnqueueNotificationInput, NotificationChannel, NotificationKind, NotificationStatus } from "../domain/rules";

type Ts = Date | string;
const iso = (d: Date): string => d.toISOString();
const toDate = (v: Ts | null): Date | null =>
  v === null ? null : v instanceof Date ? v : new Date(v.replace(" ", "T").replace(/(\.\d{3})\d*/, "$1").replace(/([+-]\d{2})$/, "$1:00"));

export interface NotificationView {
  id: string;
  userRef: string;
  channel: NotificationChannel;
  kind: NotificationKind;
  title: string;
  body: string;
  referenceType: string;
  referenceId: string;
  status: NotificationStatus;
  attempts: number;
  lastError: string | null;
  readAt: Date | null;
  sentAt: Date | null;
  createdAt: Date;
}

interface NotificationRow {
  id: string;
  user_ref: string;
  channel: NotificationChannel;
  kind: NotificationKind;
  title: string;
  body: string;
  reference_type: string;
  reference_id: string;
  status: NotificationStatus;
  attempts: number;
  last_error: string | null;
  read_at: Ts | null;
  sent_at: Ts | null;
  created_at: Ts;
}

function toView(r: NotificationRow): NotificationView {
  return {
    id: r.id,
    userRef: r.user_ref,
    channel: r.channel,
    kind: r.kind,
    title: r.title,
    body: r.body,
    referenceType: r.reference_type,
    referenceId: r.reference_id,
    status: r.status,
    attempts: Number(r.attempts),
    lastError: r.last_error,
    readAt: toDate(r.read_at),
    sentAt: toDate(r.sent_at),
    createdAt: toDate(r.created_at)!,
  };
}

const COLS = sql`id, user_ref, channel, kind, title, body, reference_type, reference_id, status, attempts, last_error, read_at, sent_at, created_at`;

/**
 * Enqueue a customer notification (idempotent on idempotencyKey).
 * Enforces B7 secret isolation before writing. IN_APP notices are immediately SENT; SMS notices start PENDING.
 */
export async function enqueueNotification(
  db: Database | Tx,
  clock: Clock,
  raw: EnqueueNotificationInput,
): Promise<{ notificationId: string; created: boolean }> {
  const parsed = enqueueNotificationSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DomainError("INVALID_ARGUMENT", "invalid notification input");
  }
  const input = parsed.data;
  assertSafeNotificationContent(input.title, input.body);

  const now = clock.now();
  const id = uuidv7(clock);
  const initialStatus: NotificationStatus = input.channel === "IN_APP" ? "SENT" : "PENDING";
  const sentAt = input.channel === "IN_APP" ? iso(now) : null;

  const inserted = (
    await db.execute(
      sql`insert into notifications (id, user_ref, channel, kind, title, body, reference_type, reference_id, idempotency_key, status, attempts, sent_at, created_at, updated_at)
          values (${id}, ${input.userRef}, ${input.channel}, ${input.kind}, ${input.title}, ${input.body}, ${input.referenceType}, ${input.referenceId}, ${input.idempotencyKey}, ${initialStatus}, 0, ${sentAt}::timestamptz, ${iso(now)}::timestamptz, ${iso(now)}::timestamptz)
          on conflict (idempotency_key) do nothing
          returning id`,
    )
  ).rows as { id: string }[];

  if (inserted.length > 0) {
    return { notificationId: inserted[0]!.id, created: true };
  }
  const existing = (
    await db.execute(sql`select id from notifications where idempotency_key = ${input.idempotencyKey}`)
  ).rows[0] as { id: string };
  return { notificationId: existing.id, created: false };
}

/** Customer-scoped notifications (IDOR-safe: strictly filtered by userRef). */
export async function listUserNotifications(
  db: Database | Tx,
  userRef: string,
  opts: { limit?: number; unreadOnly?: boolean } = {},
): Promise<NotificationView[]> {
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
  const rows = (
    await db.execute(
      sql`select ${COLS} from notifications
           where user_ref = ${userRef} and channel = 'IN_APP' ${opts.unreadOnly ? sql`and read_at is null` : sql``}
           order by created_at desc limit ${limit}`,
    )
  ).rows as unknown as NotificationRow[];
  return rows.map(toView);
}

/** Mark one in-app notification as read (IDOR-safe: user can only mark their own). */
export async function markNotificationRead(
  db: Database | Tx,
  clock: Clock,
  userRef: string,
  notificationId: string,
): Promise<{ updated: boolean }> {
  if (!isUuid(notificationId)) throw new DomainError("INVALID_ARGUMENT", "invalid notification id");
  const now = iso(clock.now());
  const r = await db.execute(
    sql`update notifications set status = 'READ', read_at = coalesce(read_at, ${now}::timestamptz), updated_at = ${now}::timestamptz
         where id = ${notificationId}::uuid and user_ref = ${userRef} and channel = 'IN_APP'
         returning id`,
  );
  return { updated: r.rows.length > 0 };
}

export interface NotificationsAdminContext {
  db: Database;
  authorize(permission: string): Promise<void>;
}

export async function listNotificationsAdmin(
  c: NotificationsAdminContext,
  opts: { status?: NotificationStatus; channel?: NotificationChannel; limit?: number } = {},
): Promise<NotificationView[]> {
  await c.authorize("notifications.read");
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const conds = [sql`true`];
  if (opts.status) conds.push(sql`status = ${opts.status}`);
  if (opts.channel) conds.push(sql`channel = ${opts.channel}`);
  const rows = (
    await c.db.execute(sql`select ${COLS} from notifications where ${sql.join(conds, sql` and `)} order by created_at desc limit ${limit}`)
  ).rows as unknown as NotificationRow[];
  return rows.map(toView);
}

export interface DispatchSmsDeps {
  db: Database;
  clock: Clock;
  sms: SmsProvider;
  /** Resolve the E.164 phone for a userRef; returns null if unavailable. */
  resolvePhone: (userRef: string) => Promise<string | null>;
}

export interface DispatchSmsSummary {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
}

const MAX_SMS_ATTEMPTS = 5;

function classifyError(error: unknown): string {
  if (isDomainError(error)) return `DomainError:${error.code}`;
  if (error instanceof Error) return `Error:${error.name}`.slice(0, 80);
  return "UnknownError";
}

/**
 * Worker entry: dispatch pending SMS ready-notices strictly OUTSIDE any DB transaction.
 * Claims rows under FOR UPDATE SKIP LOCKED, sends via SmsProvider, and updates outcomes cleanly.
 * Fails closed gracefully when NullSmsProvider is active (no secrets logged, bounded retries).
 */
export async function dispatchPendingSmsNotifications(
  deps: DispatchSmsDeps,
  opts: { batchSize?: number } = {},
): Promise<DispatchSmsSummary> {
  const limit = Math.min(Math.max(opts.batchSize ?? 25, 1), 100);
  const summary: DispatchSmsSummary = { claimed: 0, sent: 0, retried: 0, failed: 0 };

  const claimed = await withTransaction(deps.db, async (tx) => {
    const rows = (
      await tx.execute(
        sql`select ${COLS} from notifications
             where channel = 'SMS' and status = 'PENDING' and attempts < ${MAX_SMS_ATTEMPTS}
             order by created_at asc limit ${limit} for update skip locked`,
      )
    ).rows as unknown as NotificationRow[];
    if (rows.length > 0) {
      const now = iso(deps.clock.now());
      await tx.execute(
        sql`update notifications set attempts = attempts + 1, updated_at = ${now}::timestamptz
             where id in (${sql.join(rows.map((r) => sql`${r.id}::uuid`), sql`, `)})`,
      );
    }
    return rows;
  });

  summary.claimed = claimed.length;

  for (const row of claimed) {
    const attemptNo = Number(row.attempts) + 1;
    let outcome: "SENT" | "RETRY" | "FAILED" = "RETRY";
    let errCode: string | null = null;

    try {
      assertSafeNotificationContent(row.title, row.body);
      const phone = await deps.resolvePhone(row.user_ref);
      if (!phone) {
        outcome = "FAILED";
        errCode = "PHONE_NOT_FOUND";
      } else {
        const res = await deps.sms.send({ to: phone, text: `${row.title}: ${row.body}` });
        if (res.status === "ACCEPTED") {
          outcome = "SENT";
        } else {
          outcome = attemptNo >= MAX_SMS_ATTEMPTS ? "FAILED" : "RETRY";
          errCode = "SMS_REJECTED";
        }
      }
    } catch (e) {
      errCode = classifyError(e);
      if (isDomainError(e) && e.code === "SMS_PROVIDER_NOT_CONFIGURED") {
        // Keep PENDING (or mark FAILED at max attempts) without crashing the worker.
        outcome = attemptNo >= MAX_SMS_ATTEMPTS ? "FAILED" : "RETRY";
      } else {
        outcome = attemptNo >= MAX_SMS_ATTEMPTS ? "FAILED" : "RETRY";
      }
    }

    const now = iso(deps.clock.now());
    if (outcome === "SENT") {
      await deps.db.execute(
        sql`update notifications set status = 'SENT', sent_at = ${now}::timestamptz, last_error = null, updated_at = ${now}::timestamptz where id = ${row.id}::uuid`,
      );
      summary.sent += 1;
    } else if (outcome === "FAILED") {
      await deps.db.execute(
        sql`update notifications set status = 'FAILED', last_error = ${errCode}, updated_at = ${now}::timestamptz where id = ${row.id}::uuid`,
      );
      summary.failed += 1;
    } else {
      await deps.db.execute(
        sql`update notifications set status = 'PENDING', last_error = ${errCode}, updated_at = ${now}::timestamptz where id = ${row.id}::uuid`,
      );
      summary.retried += 1;
    }
  }

  return summary;
}
