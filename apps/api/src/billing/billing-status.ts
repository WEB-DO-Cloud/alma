import type {
  BillingPrice,
  BillingProvider,
  MediaGenerationProvider,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import {
  mediaBalance,
  mediaWithinAllowance,
  sandboxAllowance,
  sandboxDisplayedHourMicros,
  sandboxHoursLeft,
} from "@rakazo/adapters";
import type { Actor, BillingStatus } from "@rakazo/contracts";
import {
  byokTierPriceCents,
  resolveByokMonthlyPriceCents,
  SANDBOX_SIZE_HOURLY_COST_MICROS,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  activeFreeByokTier,
  almaTrialActive,
  billingAccountForOrganization,
  byokFreeUntil,
  ensureAlmaTrial,
  hasBillingAccess,
  hasModelAccess,
  MICROS_PER_DOLLAR,
  monthlyCreditUsage,
  needsBillingPortal,
  noteTrialClock,
  organizationOwnerHadTrial,
  organizationSeatCount,
  readAlmaFlags,
  runAsSystem,
  trialCountdown,
  unexpiredCreditAccount,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { applyAccessGrants } from "../auth/access-grants.js";
import { byokTierOffers, byokTrialAvailable, subscribedByokPrice } from "./byok-terms.js";

export async function readBillingStatus(
  actor: Actor,
  ctx: {
    modelCredits: boolean;
    organization: (actor: Actor) => Promise<{ organizationId: string; isOwner: boolean }>;
    prisma: PrismaClient;
    sandbox: SandboxProvider | undefined;
    media: MediaGenerationProvider | undefined;
    managedModelsAvailable: boolean | undefined;
    supportsComputerSizing: () => boolean | undefined;
    trialDays: (organizationId: string) => Promise<number>;
    price: () => Promise<BillingPrice | null>;
    provider: BillingProvider;
    referrals: {
      status: (organizationId: string, isOwner: boolean) => Promise<BillingStatus["referral"]>;
    };
    promoForSubscriber: (
      provider: BillingProvider,
      trialAvailable: boolean,
      monthlyCents: number | null,
    ) => Promise<BillingStatus["byokPromo"]>;
  },
): Promise<BillingStatus> {
  if (ctx.modelCredits) {
    const { organizationId, isOwner } = await ctx.organization(actor);
    if (isOwner)
      await applyAccessGrants(ctx.prisma, { ...actor, organizationId }).catch((error) =>
        getLogger().error("access grant failed", error),
      );
    const sized = ctx.supportsComputerSizing();
    const media = ctx.media;
    const fits = media && mediaWithinAllowance(media);
    const [credits, account, computerAllowance, mediaLeft, days, hadTrial, usage] =
      await Promise.all([
        unexpiredCreditAccount(ctx.prisma, organizationId),
        billingAccountForOrganization(ctx.prisma, organizationId),
        ctx.sandbox
          ? sandboxAllowance({ prisma: ctx.prisma, sandbox: ctx.sandbox }, organizationId)
          : null,
        media &&
        ((fits?.images && media.prices.imageMicros > 0) ||
          (fits?.video && media.prices.videoMicros > 0))
          ? mediaBalance(ctx.prisma, organizationId)
          : null,
        ctx.trialDays(organizationId),
        organizationOwnerHadTrial(ctx.prisma, organizationId, "byok"),
        monthlyCreditUsage(ctx.prisma, organizationId),
      ]);
    const now = new Date();
    const subscriptionStatus = account?.status ?? null;
    const free = activeFreeByokTier(credits, subscriptionStatus, now);
    const freeAccessUntil = byokFreeUntil(credits, now);
    const standardMonthly = resolveByokMonthlyPriceCents();
    const freeUntil =
      credits.mode === "byok" &&
      standardMonthly !== null &&
      !hasBillingAccess(subscriptionStatus) &&
      !needsBillingPortal(subscriptionStatus)
        ? freeAccessUntil
        : null;
    const flags = readAlmaFlags();
    if (flags.trialEnabled) {
      await ensureAlmaTrial(ctx.prisma, { organizationId, userId: actor.userId });
    }
    const almaRow = flags.trialEnabled
      ? await runAsSystem("read the no-card trial", () =>
          ctx.prisma.almaTrial.findUnique({ where: { organizationId } }),
        )
      : null;
    const profile =
      flags.trialEnabled || flags.onboardingV2
        ? await runAsSystem("read the activation profile", () =>
            ctx.prisma.almaProfile.findUnique({
              where: { organizationId },
              select: { sector: true, use: true },
            }),
          )
        : null;
    if (almaRow) {
      await noteTrialClock(ctx.prisma, {
        organizationId,
        userId: actor.userId,
        endsAt: almaRow.endsAt,
        sector: profile?.sector,
        use: profile?.use,
      });
    }
    const almaTrialAccess =
      flags.trialEnabled && almaRow
        ? {
            endsAt: almaRow.endsAt,
            messagesUsed: almaRow.messagesUsed,
            messageCap: almaRow.messageCap,
          }
        : null;
    const access =
      hasModelAccess(credits, subscriptionStatus, now, almaTrialAccess) ||
      almaTrialActive(almaTrialAccess, now);
    const freePeriodEnded =
      !access && !account?.subscribedAt && credits.byokFreeUntil !== null && !freeAccessUntil;
    const subscribed = subscribedByokPrice(account);
    const tier = free?.tier ?? subscribed?.tier ?? "standard";
    const hourMicros = ctx.sandbox && sandboxDisplayedHourMicros(ctx.sandbox);
    const offers = byokTierOffers(Boolean(sized), hourMicros);
    const newSubscriber =
      standardMonthly !== null && byokTrialAvailable(account, credits, hadTrial);
    const trialAvailable = newSubscriber && !almaRow;
    const byokPromo = await ctx.promoForSubscriber(
      ctx.provider,
      newSubscriber && tier === "standard",
      standardMonthly,
    );
    return {
      access,
      ...(freePeriodEnded && { freePeriodEnded: true as const }),
      funding:
        credits.mode === "byok"
          ? "byok"
          : credits.balanceMicros > 0n || credits.mode === "credits"
            ? "credits"
            : null,
      balanceUsd: Number(credits.balanceMicros) / MICROS_PER_DOLLAR,
      monthlyAmountCents: account?.creditAmountCents ?? null,
      ...(credits.mode === "credits" &&
        account?.creditAmountCents &&
        hasBillingAccess(subscriptionStatus) &&
        usage && {
          planUsage: {
            usedPercent: usage.usedPercent,
            resetsAt: usage.resetsAt.toISOString(),
            // Top-ups stay outside the meter, so what is left of them is shown beside it.
            extraUsd: Number(usage.extraMicros) / MICROS_PER_DOLLAR,
          },
        }),
      ...(isOwner && ctx.provider.setMonthlyCredits && { canChangeMonthlyCredits: true as const }),
      creditPurchasesEnabled: ctx.managedModelsAvailable ?? true,
      byokPriceCents:
        standardMonthly &&
        (free ? byokTierPriceCents(free.tier, "month") : (subscribed?.cents ?? standardMonthly)),
      byokInterval: free ? "month" : (subscribed?.interval ?? "month"),
      byokAnnualPriceCents: byokTierPriceCents(tier, "year"),
      byokTier: tier,
      ...(isOwner &&
        ctx.provider.changeByokPlan && {
          canChangeByokPlan: true as const,
          canRenewByokTrial: true as const,
        }),
      ...(offers.length ? { byokTiers: offers } : {}),
      byokPromo,
      byokFreeUntil: freeUntil?.toISOString() ?? null,
      canManage: isOwner,
      ...(isOwner && ctx.provider.endTrial && { canEndTrial: true as const }),
      trialAvailable,
      trialDays: days,
      state: (account?.status ?? "none") as BillingStatus["state"],
      price: account?.creditAmountCents
        ? {
            amount: account.creditAmountCents,
            currency: "usd",
            interval: "month" as const,
            intervalCount: 1,
          }
        : null,
      seats: 1,
      trialEndsAt: account?.trialEndsAt?.toISOString() ?? null,
      currentPeriodEndsAt: account?.currentPeriodEndsAt?.toISOString() ?? null,
      cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
      hasCustomer: Boolean(account),
      almaTrial: flags.trialEnabled ? trialCountdown(almaRow) : null,
      planClarity: flags.trialEnabled || flags.onboardingV2,
      computerHoursLeft:
        computerAllowance &&
        sandboxHoursLeft(
          computerAllowance,
          sized ? SANDBOX_SIZE_HOURLY_COST_MICROS.standard : hourMicros,
        ),
      ...(sized && { standardComputerHours: true as const }),
      computerHoursResetAt: computerAllowance?.resetsAt?.toISOString() ?? null,
      ...(mediaLeft?.limitMicros && {
        media: {
          // A cent is 10,000 micros; a part-spent cent shows as spent.
          leftCents: Math.max(
            0,
            Math.floor((mediaLeft.limitMicros - mediaLeft.usedMicros) / 10_000),
          ),
          limitCents: mediaLeft.limitMicros / 10_000,
        },
      }),
      referral: await ctx.referrals.status(organizationId, isOwner),
    };
  }
  const { organizationId, isOwner } = await ctx.organization(actor);
  const [account, currentPrice, days, hadTrial] = await Promise.all([
    billingAccountForOrganization(ctx.prisma, organizationId),
    ctx.price(),
    ctx.trialDays(organizationId),
    organizationOwnerHadTrial(ctx.prisma, organizationId, "managed"),
  ]);
  const status = account?.status ?? null;
  return {
    access: hasBillingAccess(status),
    canManage: isOwner,
    ...(isOwner && ctx.provider.endTrial && { canEndTrial: true as const }),
    trialAvailable: !account?.subscribedAt && !hadTrial,
    trialDays: days,
    state: (status ?? "none") as BillingStatus["state"],
    price: currentPrice,
    seats: account?.seats ?? (await organizationSeatCount(ctx.prisma, organizationId)),
    trialEndsAt: account?.trialEndsAt?.toISOString() ?? null,
    currentPeriodEndsAt: account?.currentPeriodEndsAt?.toISOString() ?? null,
    cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
    hasCustomer: Boolean(account),
  };
}
