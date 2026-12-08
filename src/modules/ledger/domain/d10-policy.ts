import { DomainError } from "@/platform/errors";
import { rial } from "@/platform/money";
import type { Rial } from "@/platform/money";
import { gatewayReceivable, systemAccount, walletAccount } from "./chart-of-accounts";
import type { AccountSpec } from "./chart-of-accounts";
import type { RuleEntry } from "./posting-rules";

/**
 * P1-D (D10) Mode-B accounting posting builders (working direction approved 2026-11-11; production activation
 * requires accountant sign-off recorded in `accounting_policy_versions`):
 *  1. Order payment books a liability (CUSTOMER_PREPAYMENTS) — never immediate revenue.
 *  2. Revenue is recognized on delivery (DR CUSTOMER_PREPAYMENTS / CR SALES_REVENUE).
 *  3. Supplier COGS is recorded separately (DR COGS / CR SUPPLIER_PREPAID or SUPPLIER_PAYABLE).
 *  4. Refunds reverse the exact original postings via ledger.reverse().
 * Zero invented account numbers, VAT rates, or fee schedules.
 */

export function supplierPrepaidAccount(supplierId: string): AccountSpec {
  return { code: "SUPPLIER_PREPAID", ownerType: "supplier", ownerId: supplierId };
}

export function supplierPayableAccount(supplierId: string): AccountSpec {
  return { code: "SUPPLIER_PAYABLE", ownerType: "supplier", ownerId: supplierId };
}

function balancedPair(debit: AccountSpec, credit: AccountSpec, rawAmount: number): RuleEntry[] {
  const amount: Rial = rial(rawAmount);
  if (amount <= 0) throw new DomainError("LEDGER_INVALID", "amount must be positive");
  return [
    { account: debit, side: "DEBIT", amount },
    { account: credit, side: "CREDIT", amount },
  ];
}

export interface OrderPrepaymentInput {
  method: "WALLET" | "GATEWAY";
  userId: string;
  gatewayKey?: string;
  amount: number;
  fromSuspense: boolean;
}

/** Order payment -> liability (CUSTOMER_PREPAYMENTS), never immediate revenue. */
export function orderPrepaymentEntries(input: OrderPrepaymentInput): RuleEntry[] {
  const debit: AccountSpec = input.fromSuspense
    ? systemAccount("SUSPENSE_UNRESOLVED_RECEIPTS")
    : input.method === "WALLET"
      ? walletAccount(input.userId)
      : gatewayReceivable(input.gatewayKey ?? "unknown");
  if (!input.fromSuspense && input.method === "GATEWAY" && !input.gatewayKey) {
    throw new DomainError("LEDGER_INVALID", "gatewayKey is required for gateway order prepayment");
  }
  return balancedPair(debit, systemAccount("CUSTOMER_PREPAYMENTS"), input.amount);
}

/** Delivery event -> recognize revenue from customer prepayments liability. */
export function deliveryRevenueEntries(input: { amount: number }): RuleEntry[] {
  return balancedPair(systemAccount("CUSTOMER_PREPAYMENTS"), systemAccount("SALES_REVENUE"), input.amount);
}

export type SupplierSettlementModel = "PREPAID" | "PAYABLE";

/** Supplier cost of goods sold recorded separately from revenue. */
export function supplierCogsEntries(input: { supplierId: string; amount: number; settlementModel: SupplierSettlementModel }): RuleEntry[] {
  if (!input.supplierId.trim()) throw new DomainError("LEDGER_INVALID", "supplierId is required for COGS posting");
  const credit = input.settlementModel === "PREPAID" ? supplierPrepaidAccount(input.supplierId) : supplierPayableAccount(input.supplierId);
  return balancedPair(systemAccount("COGS"), credit, input.amount);
}
