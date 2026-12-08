import { z } from "zod";
import { DomainError } from "@/platform/errors";

export const NOTIFICATION_CHANNELS = ["IN_APP", "SMS"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_KINDS = [
  "ORDER_PAID",
  "ORDER_READY",
  "ORDER_CANCELLED",
  "ORDER_EXPIRED",
  "ORDER_ON_HOLD",
  "REFUND_COMPLETED",
  "SYSTEM_NOTICE",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_STATUSES = ["PENDING", "SENT", "FAILED", "READ"] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export interface NotificationPermissionDef {
  readonly key: string;
  readonly description: string;
  readonly sensitive: boolean;
}

export const NOTIFICATION_PERMISSIONS: readonly NotificationPermissionDef[] = [
  { key: "notifications.read", description: "View notification delivery records", sensitive: false },
  { key: "notifications.dispatch", description: "Trigger pending notification dispatch", sensitive: false },
];

/**
 * B7 secret-isolation defense: notifications may ONLY carry ready-notices and status updates —
 * NEVER gift codes, account credentials, passwords, OTPs, or secrets.
 */
const SECRET_LABEL_RE = /(password|passwd|secret|totp|otp|pin|private[_-]?key|recovery[_-]?code|login)\s*[:=]/i;
const HIGH_ENTROPY_CODE_RE = /\b[A-Z0-9]{4,}(?:-[A-Z0-9]{4,}){2,}\b/;

export function assertSafeNotificationContent(title: string, body: string): void {
  const combined = `${title}\n${body}`;
  if (SECRET_LABEL_RE.test(combined) || HIGH_ENTROPY_CODE_RE.test(combined)) {
    throw new DomainError("INVALID_ARGUMENT", "notification content violates B7 secret-isolation policy (codes and credentials must never be placed in notifications)");
  }
}

export const enqueueNotificationSchema = z.strictObject({
  userRef: z.string().min(1).max(200),
  channel: z.enum(NOTIFICATION_CHANNELS),
  kind: z.enum(NOTIFICATION_KINDS),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(500),
  referenceType: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/),
  referenceId: z.string().min(1).max(200),
  idempotencyKey: z.string().min(4).max(200),
});
export type EnqueueNotificationInput = z.infer<typeof enqueueNotificationSchema>;

/** Ready-notice templates strictly complying with B7 (no secrets, codes, or credentials). */
export function buildOrderNotice(kind: NotificationKind, orderRef: string): { title: string; body: string } {
  switch (kind) {
    case "ORDER_PAID":
      return {
        title: "Payment confirmed",
        body: `Your payment for order ${orderRef} has been confirmed. Fulfillment is in progress.`,
      };
    case "ORDER_READY":
      return {
        title: "Order ready for secure reveal",
        body: `Your digital item for order ${orderRef} is ready. Sign in to your account dashboard to reveal it securely.`,
      };
    case "ORDER_CANCELLED":
      return {
        title: "Order cancelled",
        body: `Order ${orderRef} has been cancelled. Check your dashboard for full details.`,
      };
    case "ORDER_EXPIRED":
      return {
        title: "Order payment window expired",
        body: `Order ${orderRef} expired before payment completed and any reserved stock was released.`,
      };
    case "ORDER_ON_HOLD":
      return {
        title: "Order under review",
        body: `Order ${orderRef} has been placed on hold for manual review by our operations team.`,
      };
    case "REFUND_COMPLETED":
      return {
        title: "Refund completed",
        body: `Your refund for order ${orderRef} has been completed. Review your order or wallet history for details.`,
      };
    default:
      return {
        title: "Account update",
        body: `There is a new update regarding reference ${orderRef}. Visit your dashboard for details.`,
      };
  }
}
