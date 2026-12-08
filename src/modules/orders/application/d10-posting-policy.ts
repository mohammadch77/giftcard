import { getActiveAccountingPolicy, postDeliveryRevenueRecognition, postOrderPrepayment } from "@/modules/ledger";
import type { Database, Tx } from "@/platform/db";
import { DomainError } from "@/platform/errors";
import type { OrderPaymentPostingPolicy, OrderPostingRequest, OrderPostingResult } from "../domain/types";

/**
 * P1-D (D10): OrderPaymentPostingPolicy backed by the ledger's versioned accounting policy gate.
 *  - `configured` is true ONLY when the active accounting policy has explicit accountant approval (`APPROVED`).
 *  - While `d10-provisional-0` is active (unapproved), `configured` is false and checkout/settlement fail closed.
 *  - `postOrderPayment` delegates all chart-account selection to `ledger.postOrderPrepayment`, which re-verifies
 *    accountant approval inside the settlement transaction and books the order payment as a prepayment liability.
 *  - `recognizeDeliveryRevenue` delegates delivery-time revenue recognition to `ledger.postDeliveryRevenueRecognition`.
 */
export class D10OrderPostingPolicy implements OrderPaymentPostingPolicy {
  readonly configured: boolean;
  readonly policyVersion: string;

  constructor(opts: { policyVersion: string; approved: boolean }) {
    this.policyVersion = opts.policyVersion;
    this.configured = opts.approved;
  }

  async postOrderPayment(tx: Tx, req: OrderPostingRequest): Promise<OrderPostingResult> {
    if (!this.configured) {
      throw new DomainError("ORDER_ACCOUNTING_NOT_CONFIGURED", `accounting policy '${this.policyVersion}' is not accountant-approved (D10)`);
    }
    const r = await postOrderPrepayment(tx, {
      orderId: req.orderId,
      userId: req.userRef,
      amount: Number(req.amount),
      method: req.method,
      ...(req.gatewayKey !== undefined ? { gatewayKey: req.gatewayKey } : {}),
      fromSuspense: req.fromSuspense,
    });
    return { ledgerTransactionId: r.transactionId };
  }

  async recognizeDeliveryRevenue(tx: Tx, req: { orderId: string; orderItemRef: string; amount: number }): Promise<OrderPostingResult> {
    if (!this.configured) {
      throw new DomainError("ORDER_ACCOUNTING_NOT_CONFIGURED", `accounting policy '${this.policyVersion}' is not accountant-approved (D10)`);
    }
    const r = await postDeliveryRevenueRecognition(tx, req);
    return { ledgerTransactionId: r.transactionId };
  }
}

/** Load the active D10 posting policy from the database. Fails closed (`configured = false`) while provisional. */
export async function loadOrderPostingPolicy(db: Database | Tx): Promise<D10OrderPostingPolicy> {
  const p = await getActiveAccountingPolicy(db);
  return new D10OrderPostingPolicy({ policyVersion: p.version, approved: p.accountantApproved && p.status === "APPROVED" });
}
