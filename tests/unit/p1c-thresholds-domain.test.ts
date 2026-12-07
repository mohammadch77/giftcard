import { describe, expect, it } from "vitest";
import {
  REFUND_REVIEW_REASONS,
  classifyRefundDecision,
  defaultReviewReasonForHold,
  determineRefundTier,
  sanitizeEvidenceReferences,
} from "@/modules/orders";
import type { DisclosureStateName, RefundDecision } from "@/modules/orders";
import { determineAdjustmentTier } from "@/modules/wallet";

describe("P1-C: Domain & Logic Unit Tests (B10, B12, B13)", () => {
  describe("B10 Approval tier determination", () => {
    it("determines tier at exact boundaries for wallet adjustments and refunds", () => {
      const threshold = 100_000_000;
      for (const determineTier of [determineAdjustmentTier, determineRefundTier]) {
        expect(determineTier(10, threshold)).toBe("TIER_1");
        expect(determineTier(50_000_000, threshold)).toBe("TIER_1");
        expect(determineTier(100_000_000, threshold)).toBe("TIER_1"); // exact boundary stays TIER_1
        expect(determineTier(100_000_010, threshold)).toBe("TIER_2"); // above boundary requires TIER_2
        expect(determineTier(500_000_000, threshold)).toBe("TIER_2");

        // Fail-closed initial seed: threshold = 0 => every positive amount requires TIER_2
        expect(determineTier(10, 0)).toBe("TIER_2");
        expect(determineTier(1_000_000, 0)).toBe("TIER_2");
      }
    });
  });

  describe("B12 Refund Review Workflows classification (production classifyRefundDecision)", () => {
    const tempRules = new Map<DisclosureStateName, RefundDecision>([
      ["NOT_DELIVERED", "ELIGIBLE"],
      ["DELIVERED_UNREVEALED", "REVIEW_REQUIRED"],
      ["REVEALED_BY_CUSTOMER", "OVERRIDE_REQUIRED"],
      ["REVEALED_BY_ADMIN_ONLY", "OVERRIDE_REQUIRED"],
    ]);

    it("clean undelivered items with no disputes evaluate to ELIGIBLE", () => {
      expect(classifyRefundDecision({ rules: tempRules, states: ["NOT_DELIVERED"] })).toBe("ELIGIBLE");
    });

    it("late payment hold with no delivered items evaluates to ELIGIBLE (still requires manual approval)", () => {
      expect(classifyRefundDecision({ rules: tempRules, states: [], holdReason: "LATE_PAYMENT_NO_RESERVATION" })).toBe("ELIGIBLE");
    });

    it("non-late holds (PAYMENT_NEEDS_REVIEW, FRAUD_REVIEW, FULFILLMENT_FAILED, SUPPLIER_UNKNOWN) evaluate to REVIEW_REQUIRED", () => {
      for (const holdReason of ["PAYMENT_NEEDS_REVIEW", "FRAUD_REVIEW", "FULFILLMENT_FAILED", "SUPPLIER_UNKNOWN"]) {
        expect(classifyRefundDecision({ rules: tempRules, states: [], holdReason }), holdReason).toBe("REVIEW_REQUIRED");
      }
    });

    it("defaultReviewReasonForHold maps operational holds to explicit review reasons", () => {
      expect(defaultReviewReasonForHold("FRAUD_REVIEW")).toBe("FRAUD_REVIEW");
      expect(defaultReviewReasonForHold("FULFILLMENT_FAILED")).toBe("FULFILLMENT_FAILURE");
      expect(defaultReviewReasonForHold("SUPPLIER_UNKNOWN")).toBe("SUPPLIER_UNKNOWN");
      expect(defaultReviewReasonForHold("LATE_PAYMENT_NO_RESERVATION")).toBeNull();
      expect(defaultReviewReasonForHold("PAYMENT_NEEDS_REVIEW")).toBeNull();
    });

    it("every supported manual review reason routes to REVIEW_REQUIRED or OVERRIDE_REQUIRED", () => {
      for (const reviewReason of REFUND_REVIEW_REASONS) {
        const result = classifyRefundDecision({ rules: tempRules, states: ["NOT_DELIVERED"], reviewReason });
        expect(result, reviewReason).toBe(reviewReason === "REVEALED_DISPUTE" ? "OVERRIDE_REQUIRED" : "REVIEW_REQUIRED");
      }
    });

    it("revealed items or REVEALED_DISPUTE evaluate to OVERRIDE_REQUIRED under temporary-0", () => {
      expect(classifyRefundDecision({ rules: tempRules, states: ["REVEALED_BY_CUSTOMER"] })).toBe("OVERRIDE_REQUIRED");
      expect(classifyRefundDecision({ rules: tempRules, states: ["REVEALED_BY_ADMIN_ONLY"] })).toBe("OVERRIDE_REQUIRED");
      expect(classifyRefundDecision({ rules: tempRules, states: ["NOT_DELIVERED"], reviewReason: "REVEALED_DISPUTE" })).toBe("OVERRIDE_REQUIRED");
    });

    it("strict monotonic precedence: a policy that returns DENIED is NEVER weakened by revealed items or reviewReason", () => {
      const denyAll = new Map<DisclosureStateName, RefundDecision>([
        ["NOT_DELIVERED", "DENIED"],
        ["DELIVERED_UNREVEALED", "DENIED"],
        ["REVEALED_BY_CUSTOMER", "DENIED"],
        ["REVEALED_BY_ADMIN_ONLY", "DENIED"],
      ]);
      expect(classifyRefundDecision({ rules: denyAll, states: ["REVEALED_BY_CUSTOMER"], reviewReason: "REVEALED_DISPUTE" })).toBe("DENIED");
      expect(classifyRefundDecision({ rules: denyAll, states: ["NOT_DELIVERED"], reviewReason: "DEFECTIVE_PRODUCT" })).toBe("DENIED");
      // Missing rule fails closed to DENIED
      expect(classifyRefundDecision({ rules: new Map(), states: ["NOT_DELIVERED"] })).toBe("DENIED");
    });
  });

  describe("B12 Evidence References Sanitization (production sanitizeEvidenceReferences)", () => {
    it("accepts and deduplicates opaque ticket references, gateway IDs, and supplier audit IDs", () => {
      const input = ["TICKET-12345", "pay_gw_ref:987654", "SUPP-ORD-2026-11-01", "audit#4421", "TICKET-12345"];
      expect(sanitizeEvidenceReferences(input)).toEqual(["TICKET-12345", "pay_gw_ref:987654", "SUPP-ORD-2026-11-01", "audit#4421"]);
      expect(sanitizeEvidenceReferences([])).toEqual([]);
      expect(sanitizeEvidenceReferences(undefined)).toEqual([]);
    });

    it("rejects credentials, tokens, passwords, API keys, CVV, and 16-digit card numbers", () => {
      for (const bad of [
        ["bearer-eyJhbGciOi"],
        ["my-secret-value"],
        ["user-password-123"],
        ["api_key-998877"],
        ["card-5022291012345678"],
        ["cvv-123"],
        ["credential-dump-1"],
      ]) {
        expect(() => sanitizeEvidenceReferences(bad), JSON.stringify(bad)).toThrow(/credentials or secrets/);
      }
    });

    it("rejects unsafe characters, invalid lengths, and oversized lists", () => {
      expect(() => sanitizeEvidenceReferences(["ab"])).toThrow(/length/);
      expect(() => sanitizeEvidenceReferences(["x".repeat(101)])).toThrow(/length/);
      expect(() => sanitizeEvidenceReferences(["hello<script>"])).toThrow(/safe identifiers/);
      expect(() => sanitizeEvidenceReferences(["free form text with spaces"])).toThrow(/safe identifiers/);
      expect(() => sanitizeEvidenceReferences(Array.from({ length: 21 }, (_, i) => `REF-${i + 100}`))).toThrow(/at most 20/);
    });
  });
});
