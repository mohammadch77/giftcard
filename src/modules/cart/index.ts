import { z } from "zod";
import { getVariantSnapshot } from "@/modules/catalog";
import type { VariantSnapshot } from "@/modules/catalog";
import { quote } from "@/modules/pricing";
import type { QuoteLine } from "@/modules/pricing";
import type { Database, Tx } from "@/platform/db";
import { DomainError } from "@/platform/errors";

/**
 * Module: cart — server-validated shopping cart quotation on top of `catalog` and `pricing`.
 * PUBLIC API of this module: the only file other code may import (enforced by dependency-cruiser).
 * Never accepts client-supplied prices: every unit price and line total is computed server-side from catalog rows.
 */
export const MODULE_NAME = "cart" as const;

export const cartLinesSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        variantId: z.string().uuid(),
        quantity: z.number().int().min(1).max(100),
      }),
    )
    .min(1)
    .max(50),
});

export interface CartQuoteLine extends QuoteLine {
  snapshot: VariantSnapshot;
}

export interface CartQuote {
  pricingVersion: string;
  currency: "IRR";
  lines: CartQuoteLine[];
  subtotal: number;
  quotedAt: Date;
}

/** Validate cart lines and return authoritative server-side prices + public variant snapshots. */
export async function quoteCart(db: Database | Tx, raw: unknown, now: Date): Promise<CartQuote> {
  const parsed = cartLinesSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DomainError("CATALOG_INVALID", "invalid cart lines");
  }
  const q = await quote(db, parsed.data.lines, now);
  const snapshots = await Promise.all(q.lines.map((l) => getVariantSnapshot(db, l.variantId)));
  const lines: CartQuoteLine[] = q.lines.map((l, idx) => {
    const snap = snapshots[idx];
    if (!snap || !snap.sellable) throw new DomainError("CATALOG_NOT_SELLABLE", "variant is not available for sale");
    return { ...l, snapshot: snap };
  });
  return {
    pricingVersion: q.pricingVersion,
    currency: q.currency,
    lines,
    subtotal: Number(q.subtotal),
    quotedAt: q.quotedAt,
  };
}
