import { sql } from "drizzle-orm";
import type { AuditActor } from "@/modules/audit";
import type { Database, Tx } from "@/platform/db";
import { DomainError } from "@/platform/errors";
import { deliveryRevenueEntries, orderPrepaymentEntries, supplierCogsEntries } from "../domain/d10-policy";
import type { SupplierSettlementModel } from "../domain/d10-policy";
import { ensureAccount, post } from "./ledger-service";
import type { LedgerDeps, PostResult } from "./ledger-service";

export interface AccountingPolicyView {
  version: string;
  status: "PROVISIONAL" | "APPROVED";
  accountantApproved: boolean;
  accountantReference: string | null;
  revenueRecognitionMode: "ON_DELIVERY";
  description: string;
}

const SYSTEM_D10: AuditActor = { type: "SYSTEM", id: "system:ledger-d10" };

/** Read the currently active accounting policy version. Fails closed if none exists. */
export async function getActiveAccountingPolicy(db: Database | Tx): Promise<AccountingPolicyView> {
  const row = (
    await db.execute(
      sql`select version, status, accountant_approved, accountant_reference, revenue_recognition_mode, description
            from accounting_policy_versions where active limit 1`,
    )
  ).rows[0] as
    | {
        version: string;
        status: "PROVISIONAL" | "APPROVED";
        accountant_approved: boolean;
        accountant_reference: string | null;
        revenue_recognition_mode: "ON_DELIVERY";
        description: string;
      }
    | undefined;
  if (!row) {
    throw new DomainError("ORDER_ACCOUNTING_NOT_CONFIGURED", "no active accounting policy version exists (D10)");
  }
  return {
    version: row.version,
    status: row.status,
    accountantApproved: row.accountant_approved,
    accountantReference: row.accountant_reference,
    revenueRecognitionMode: row.revenue_recognition_mode,
    description: row.description,
  };
}

async function requireApprovedPolicy(tx: Tx, expectedVersion?: string): Promise<AccountingPolicyView> {
  const policy = await getActiveAccountingPolicy(tx);
  if (!policy.accountantApproved || policy.status !== "APPROVED") {
    throw new DomainError(
      "ORDER_ACCOUNTING_NOT_CONFIGURED",
      `active accounting policy '${policy.version}' is ${policy.status} (accountant approval required, D10): posting is blocked`,
    );
  }
  if (expectedVersion && policy.version !== expectedVersion) {
    // Allow historical recognition under an already-approved policy version recorded on the order.
    const recorded = (
      await tx.execute(
        sql`select version, status, accountant_approved, accountant_reference, revenue_recognition_mode, description
              from accounting_policy_versions where version = ${expectedVersion}`,
      )
    ).rows[0] as
      | {
          version: string;
          status: "PROVISIONAL" | "APPROVED";
          accountant_approved: boolean;
          accountant_reference: string | null;
          revenue_recognition_mode: "ON_DELIVERY";
          description: string;
        }
      | undefined;
    if (!recorded || !recorded.accountant_approved || recorded.status !== "APPROVED") {
      throw new DomainError("ORDER_ACCOUNTING_NOT_CONFIGURED", `recorded accounting policy '${expectedVersion}' is not approved (D10)`);
    }
    return {
      version: recorded.version,
      status: recorded.status,
      accountantApproved: recorded.accountant_approved,
      accountantReference: recorded.accountant_reference,
      revenueRecognitionMode: recorded.revenue_recognition_mode,
      description: recorded.description,
    };
  }
  return policy;
}

export interface PostOrderPrepaymentRequest {
  orderId: string;
  userId: string;
  amount: number;
  method: "WALLET" | "GATEWAY";
  gatewayKey?: string;
  fromSuspense: boolean;
  actor?: AuditActor;
}

/**
 * D10: Post order payment to CUSTOMER_PREPAYMENTS (liability). Fails closed unless an accountant-approved
 * accounting policy is active. Idempotent per orderId (`order:prepay:<orderId>`).
 */
export async function postOrderPrepayment(tx: Tx, req: PostOrderPrepaymentRequest, deps: LedgerDeps = {}): Promise<PostResult & { policyVersion: string }> {
  const policy = await requireApprovedPolicy(tx);
  const actor = req.actor ?? SYSTEM_D10;
  const entries = orderPrepaymentEntries({
    method: req.method,
    userId: req.userId,
    ...(req.gatewayKey !== undefined ? { gatewayKey: req.gatewayKey } : {}),
    amount: req.amount,
    fromSuspense: req.fromSuspense,
  });
  for (const e of entries) await ensureAccount(tx, e.account, actor, deps);
  const posted = await post(
    tx,
    {
      kind: "ORDER_PREPAYMENT",
      idempotencyKey: `order:prepay:${req.orderId}`,
      reference: { type: "order", id: req.orderId },
      entries,
      description: `order prepayment (${policy.version})`,
      actor,
    },
    deps,
  );
  return { ...posted, policyVersion: policy.version };
}

export interface PostDeliveryRecognitionRequest {
  orderId: string;
  orderItemRef: string;
  amount: number;
  policyVersion?: string;
  actor?: AuditActor;
}

/**
 * D10: Recognize revenue on delivery (DR CUSTOMER_PREPAYMENTS / CR SALES_REVENUE).
 * Fails closed unless the applicable accounting policy is accountant-approved.
 * Idempotent per orderItemRef (`order:rev:<orderItemRef>`).
 */
export async function postDeliveryRevenueRecognition(tx: Tx, req: PostDeliveryRecognitionRequest, deps: LedgerDeps = {}): Promise<PostResult & { policyVersion: string }> {
  const policy = await requireApprovedPolicy(tx, req.policyVersion);
  const actor = req.actor ?? SYSTEM_D10;
  const entries = deliveryRevenueEntries({ amount: req.amount });
  for (const e of entries) await ensureAccount(tx, e.account, actor, deps);
  const safeRef = req.orderItemRef.replace(/[^A-Za-z0-9_.:-]/g, "_");
  const posted = await post(
    tx,
    {
      kind: "REVENUE_RECOGNITION",
      idempotencyKey: `order:rev:${safeRef}`,
      reference: { type: "order", id: req.orderId },
      entries,
      description: `revenue recognized on delivery (${policy.version})`,
      actor,
    },
    deps,
  );
  return { ...posted, policyVersion: policy.version };
}

export interface PostSupplierCogsRequest {
  supplierOrderId: string;
  supplierId: string;
  amount: number;
  settlementModel: SupplierSettlementModel;
  actor?: AuditActor;
}

/**
 * D10: Record supplier cost of goods separately (DR COGS / CR SUPPLIER_PREPAID | SUPPLIER_PAYABLE).
 * Fails closed unless an accountant-approved accounting policy is active.
 * Idempotent per supplierOrderId (`supplier:cogs:<supplierOrderId>`).
 */
export async function postSupplierCogs(tx: Tx, req: PostSupplierCogsRequest, deps: LedgerDeps = {}): Promise<PostResult & { policyVersion: string }> {
  const policy = await requireApprovedPolicy(tx);
  const actor = req.actor ?? SYSTEM_D10;
  const entries = supplierCogsEntries({ supplierId: req.supplierId, amount: req.amount, settlementModel: req.settlementModel });
  for (const e of entries) await ensureAccount(tx, e.account, actor, deps);
  const posted = await post(
    tx,
    {
      kind: "SUPPLIER_COGS",
      idempotencyKey: `supplier:cogs:${req.supplierOrderId}`,
      reference: { type: "supplier_order", id: req.supplierOrderId },
      entries,
      description: `supplier COGS (${policy.version})`,
      actor,
    },
    deps,
  );
  return { ...posted, policyVersion: policy.version };
}
