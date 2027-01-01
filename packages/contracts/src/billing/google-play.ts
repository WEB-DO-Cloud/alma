import type { ModelCreditAmount } from "./billing.js";
import { MODEL_CREDIT_AMOUNTS } from "./billing.js";
import type { StorePlanTerms } from "./store-plans.js";
import { STORE_STANDARD_PRICES, storeStandardPlan } from "./store-plans.js";

/** Standard subscriptions sold through Google Play. Play Console products must use these ids. */
export const GOOGLE_PLAY_OWN_KEY = {
  productId: "own_key",
  /** Legacy $15/mo ($144/yr) BYOK-only base plans, kept supported for existing subscribers. */
  basePlans: { month: "monthly", year: "yearly" },
  /** Current $20/mo ($192/yr) unified Standard base plans with monthly included AI credits. */
  unifiedBasePlans: { month: "standard-monthly", year: "standard-yearly" },
  /** No-trial $20/mo ($192/yr) base plans used with CHARGE_FULL_PRICE to end a trial early. */
  immediateBasePlans: { month: "standard-monthly-now", year: "standard-yearly-now" },
  /** USD reference prices for the legacy BYOK-only base plans. */
  priceCents: STORE_STANDARD_PRICES.legacy,
  /** A free trial on each base plan, for new customers only. */
  trialOfferId: "trial",
} as const;

const GOOGLE_PLAY_BASE_PLANS: Record<string, StorePlanTerms> = {
  [GOOGLE_PLAY_OWN_KEY.basePlans.month]: storeStandardPlan("legacy", "month"),
  [GOOGLE_PLAY_OWN_KEY.basePlans.year]: storeStandardPlan("legacy", "year"),
  [GOOGLE_PLAY_OWN_KEY.unifiedBasePlans.month]: storeStandardPlan("unified", "month"),
  [GOOGLE_PLAY_OWN_KEY.unifiedBasePlans.year]: storeStandardPlan("unified", "year"),
  [GOOGLE_PLAY_OWN_KEY.immediateBasePlans.month]: storeStandardPlan("unified", "month"),
  [GOOGLE_PLAY_OWN_KEY.immediateBasePlans.year]: storeStandardPlan("unified", "year"),
};

export function googlePlayPlanForBasePlan(basePlanId: string | undefined): StorePlanTerms | null {
  return basePlanId ? (GOOGLE_PLAY_BASE_PLANS[basePlanId] ?? null) : null;
}

/** Monthly AI credit plans sold through Google Play. Amounts are USD cents. */
export const GOOGLE_PLAY_AI_CREDITS = {
  basePlan: "monthly",
  products: {
    2000: "ai_credits_20",
    5000: "ai_credits_50",
    10000: "ai_credits_100",
    20000: "ai_credits_200",
  },
} as const satisfies { basePlan: string; products: Record<ModelCreditAmount, string> };

export const GOOGLE_PLAY_PRODUCT_IDS = [
  GOOGLE_PLAY_OWN_KEY.productId,
  ...MODEL_CREDIT_AMOUNTS.map((amount) => GOOGLE_PLAY_AI_CREDITS.products[amount]),
] as const;

export function googlePlayCreditProductId(amountCents: number): string | null {
  return amountCents in GOOGLE_PLAY_AI_CREDITS.products
    ? GOOGLE_PLAY_AI_CREDITS.products[amountCents as ModelCreditAmount]
    : null;
}

export function googlePlayCreditAmountCents(productId: string): ModelCreditAmount | null {
  for (const amount of MODEL_CREDIT_AMOUNTS) {
    if (GOOGLE_PLAY_AI_CREDITS.products[amount] === productId) return amount;
  }
  return null;
}

export function isGooglePlaySubscription(productId: string): boolean {
  return (
    productId === GOOGLE_PLAY_OWN_KEY.productId || googlePlayCreditAmountCents(productId) !== null
  );
}

export const GOOGLE_PLAY_SUBSCRIPTIONS_URL = "https://play.google.com/store/account/subscriptions";

/** Google Play's own page for managing the app's subscriptions. */
export function googlePlaySubscriptionsUrl(packageName: string): string {
  const query = new URLSearchParams({ package: packageName });
  return `${GOOGLE_PLAY_SUBSCRIPTIONS_URL}?${query}`;
}
