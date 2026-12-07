import { DomainError } from "@/platform/errors";
import type { DisclosureStateName, HoldReason, RefundDecision, RefundReviewReason } from "./types";

/**
 * Refund policy evaluation. The RULES are data (tables refund_policy_versions / refund_policy_rules, versioned); this function only applies
 * them. The active version 'temporary-0' holds the documented SAFE PLACEHOLDERS (B12, legal review pending). It contains no deadlines, fees or
 * partial-refund logic — those do not exist and must not be invented here.
 */
const STRICTNESS: Record<RefundDecision, number> = { ELIGIBLE: 0, REVIEW_REQUIRED: 1, OVERRIDE_REQUIRED: 2, DENIED: 3 };

export function evaluateRefundPolicy(rules: ReadonlyMap<DisclosureStateName, RefundDecision>, states: readonly DisclosureStateName[]): RefundDecision {
  let worst: RefundDecision = "ELIGIBLE";
  for (const s of states) {
    const d = rules.get(s);
    if (!d) return "DENIED"; // a state without a rule is never refundable (fail closed)
    if (STRICTNESS[d] > STRICTNESS[worst]) worst = d;
  }
  return worst;
}

const DISCLOSURE_ORDER: DisclosureStateName[] = ["NOT_DELIVERED", "DELIVERED_UNREVEALED", "REVEALED_BY_ADMIN_ONLY", "REVEALED_BY_CUSTOMER"];
/** The most disclosed state among the units of one item. */
export function worstDisclosure(states: readonly DisclosureStateName[]): DisclosureStateName {
  return states.reduce((a, b) => (DISCLOSURE_ORDER.indexOf(b) > DISCLOSURE_ORDER.indexOf(a) ? b : a), "NOT_DELIVERED" as DisclosureStateName);
}

/**
 * B12: Classify a refund request into ELIGIBLE, REVIEW_REQUIRED, OVERRIDE_REQUIRED, or DENIED.
 * Precedence is strictly monotonic (DENIED > OVERRIDE_REQUIRED > REVIEW_REQUIRED > ELIGIBLE):
 * - If the order's recorded policy denies the item states, it is always DENIED.
 * - Any revealed item or REVEALED_DISPUTE requires OVERRIDE_REQUIRED (special permission + written reason).
 * - Any explicit manual review reason, DELIVERED_UNREVEALED state, or non-late hold requires REVIEW_REQUIRED.
 * - Even ELIGIBLE refunds are never auto-approved; all refunds require explicit two-person approval.
 */
export function classifyRefundDecision(input: {
  rules: ReadonlyMap<DisclosureStateName, RefundDecision>;
  states: readonly DisclosureStateName[];
  holdReason?: HoldReason | string | null;
  reviewReason?: RefundReviewReason | null;
}): RefundDecision {
  const policyDecision: RefundDecision = input.states.length > 0 ? evaluateRefundPolicy(input.rules, input.states) : "ELIGIBLE";
  if (policyDecision === "DENIED") return "DENIED";
  const hasRevealed = input.states.some((s) => s === "REVEALED_BY_CUSTOMER" || s === "REVEALED_BY_ADMIN_ONLY");
  if (hasRevealed || input.reviewReason === "REVEALED_DISPUTE" || policyDecision === "OVERRIDE_REQUIRED") {
    return "OVERRIDE_REQUIRED";
  }
  if (
    input.reviewReason != null ||
    policyDecision === "REVIEW_REQUIRED" ||
    (input.holdReason != null && input.holdReason !== "LATE_PAYMENT_NO_RESERVATION")
  ) {
    return "REVIEW_REQUIRED";
  }
  return "ELIGIBLE";
}

export function defaultReviewReasonForHold(holdReason: string | null | undefined): RefundReviewReason | null {
  switch (holdReason) {
    case "FRAUD_REVIEW":
      return "FRAUD_REVIEW";
    case "FULFILLMENT_FAILED":
      return "FULFILLMENT_FAILURE";
    case "SUPPLIER_UNKNOWN":
      return "SUPPLIER_UNKNOWN";
    default:
      return null;
  }
}

/**
 * B12: Validate and deduplicate opaque evidence references (ticket IDs, gateway refs, supplier audit IDs).
 * Never accepts free-form text, credentials, codes, PANs, or secrets.
 */
export function sanitizeEvidenceReferences(refs?: readonly string[]): string[] {
  if (!refs || refs.length === 0) return [];
  if (refs.length > 20) throw new DomainError("REFUND_INVALID", "at most 20 evidence references allowed");
  const sanitized: string[] = [];
  for (const raw of refs) {
    if (typeof raw !== "string") throw new DomainError("REFUND_INVALID", "evidence references must be strings");
    const r = raw.trim();
    if (r.length < 3 || r.length > 100) throw new DomainError("REFUND_INVALID", "evidence reference length must be between 3 and 100 characters");
    if (!/^[A-Za-z0-9_.:#/-]{3,100}$/.test(r)) throw new DomainError("REFUND_INVALID", "evidence references must be safe identifiers");
    if (/bearer|token|password|passcode|secret|apikey|api_key|credential|cvv|\b\d{16}\b/i.test(r)) {
      throw new DomainError("REFUND_INVALID", "evidence references cannot contain credentials or secrets");
    }
    if (!sanitized.includes(r)) sanitized.push(r);
  }
  return sanitized;
}
