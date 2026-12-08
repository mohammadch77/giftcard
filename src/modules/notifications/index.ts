/**
 * Module: notifications — B7 ready-notices (in-app & SMS via SmsProvider port).
 * PUBLIC API of this module: the only file other code may import (enforced by dependency-cruiser).
 * NEVER carries codes, account credentials, passwords, or OTP secrets.
 */
export const MODULE_NAME = "notifications" as const;
export {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_KINDS,
  NOTIFICATION_PERMISSIONS,
  NOTIFICATION_STATUSES,
  assertSafeNotificationContent,
  buildOrderNotice,
} from "./domain/rules";
export type {
  EnqueueNotificationInput,
  NotificationChannel,
  NotificationKind,
  NotificationPermissionDef,
  NotificationStatus,
} from "./domain/rules";
export {
  dispatchPendingSmsNotifications,
  enqueueNotification,
  listNotificationsAdmin,
  listUserNotifications,
  markNotificationRead,
} from "./application/notifications";
export type { DispatchSmsDeps, DispatchSmsSummary, NotificationView, NotificationsAdminContext } from "./application/notifications";
