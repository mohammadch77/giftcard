import { z } from "zod";
import { importCodes } from "@/modules/inventory";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  variantId: z.string().uuid(),
  payloadKind: z.enum(["CODE", "ACCOUNT"]),
  note: z.string().max(500).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  codes: z.array(
    z.union([
      z.string(),
      z.strictObject({ code: z.string(), expiresAt: z.string().datetime().nullable().optional() }),
    ]),
  ).min(1).max(5000),
});

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "inventory.codes.import");
    const admin = buildAdminContexts(actor, rt);
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("INVENTORY_INVALID", "invalid code import payload");
    const codes = parsed.data.codes.map((c) =>
      typeof c === "string"
        ? c
        : { code: c.code, ...(c.expiresAt !== undefined ? { expiresAt: c.expiresAt ? new Date(c.expiresAt) : null } : {}) },
    );
    const result = await importCodes(admin.inventory, parsed.data.variantId, {
      payloadKind: parsed.data.payloadKind,
      codes,
      ...(parsed.data.note ? { note: parsed.data.note } : {}),
      ...(parsed.data.expiresAt !== undefined ? { expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null } : {}),
    });
    return jsonResponse({ result }, 201);
  });
}
