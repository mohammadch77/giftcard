import { describe, expect, it } from "vitest";
import { NOTIFICATION_KINDS, assertSafeNotificationContent, buildOrderNotice } from "@/modules/notifications";
import { JOB_NAMES, JOB_SPECS } from "@/worker/jobs";

describe("Phase 2 domain: B7 notification secret-isolation & ORD-1 job specs", () => {
  it("accepts clean ready-notices and rejects any credential, password, OTP, or gift-code-like content (B7)", () => {
    for (const kind of NOTIFICATION_KINDS) {
      const n = buildOrderNotice(kind, "ORD-2026-XYZ");
      expect(() => assertSafeNotificationContent(n.title, n.body)).not.toThrow();
      expect(n.body).not.toMatch(/password|secret|pin|token/i);
    }

    for (const bad of [
      "Your password: MySecret123",
      "login: user@example.com",
      "Your OTP = 123456",
      "Here is your gift code: ABCD-EFGH-JKLM-NPQR",
      "secret: super-hidden",
      "recovery_code: 1111-2222",
    ]) {
      expect(() => assertSafeNotificationContent("Update", bad), bad).toThrow(/B7 secret-isolation/);
    }
  });

  it("defines every operational job with critical financial/security jobs marked non-disableable", () => {
    expect(JOB_SPECS.map((s) => s.name)).toEqual([...JOB_NAMES]);
    const byName = new Map(JOB_SPECS.map((s) => [s.name, s]));
    for (const critical of [
      "OUTBOX_DISPATCH",
      "EXPIRE_ORDERS",
      "RELEASE_RESERVATIONS",
      "VERIFY_PAYMENTS",
      "SYNC_SUPPLIER_ORDERS",
      "RECONCILE_REFUNDS",
      "DAILY_RECONCILIATION",
      "EXPIRE_CODES",
    ] as const) {
      expect(byName.get(critical)?.critical, critical).toBe(true);
    }
  });
});
