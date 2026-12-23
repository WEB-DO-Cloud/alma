import type { ModelCreditAmount } from "./billing.js";
import { MODEL_CREDIT_AMOUNTS } from "./billing.js";

/** The own-key plan as sold through Google Play. Play Console products must use these ids. */
export const GOOGLE_PLAY_OWN_KEY = {
  productId: "own_key",
  basePlans: { month: "monthly", year: "yearly" },
  /** A free trial on each base plan, for new customers only. */
  trialOfferId: "trial",
} as const;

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
