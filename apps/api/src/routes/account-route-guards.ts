import { ORPCError } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { requireAdmin } from "../auth/admins.js";
import type { BillingService } from "../billing/billing.js";
import type { RouterDeps } from "../router.js";

export function requireBilling(deps: RouterDeps): BillingService {
  if (!deps.billing) throw new ORPCError("NOT_FOUND", { message: "Billing is not enabled" });
  return deps.billing;
}

export async function requireGrantAdmin(deps: RouterDeps, actor: Actor) {
  await requireAdmin(deps, actor.userId);
  if (!deps.billing?.modelCreditsEnabled)
    throw new ORPCError("NOT_FOUND", { message: "Model credits are not enabled" });
}
