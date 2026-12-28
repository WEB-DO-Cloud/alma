import type { ByokInterval, ModelCreditAmount } from "@rakazo/contracts";
import {
  GOOGLE_PLAY_AI_CREDITS,
  GOOGLE_PLAY_OWN_KEY,
  GOOGLE_PLAY_PRODUCT_IDS,
  googlePlayCreditProductId,
} from "@rakazo/contracts";
import type { SubscriptionOffer } from "expo-iap";
import type { StoreOffer, StoreOffers } from "./store-purchase";

const { productId, basePlans, unifiedBasePlans, immediateBasePlans, trialOfferId } =
  GOOGLE_PLAY_OWN_KEY;
export const playProductIds: string[] = [...GOOGLE_PLAY_PRODUCT_IDS];

function playOfferForBasePlan(
  offers: SubscriptionOffer[],
  basePlanId: string,
  interval: ByokInterval,
  trialAvailable: boolean,
): StoreOffer | null {
  const period = interval === "month" ? "P1M" : "P1Y";
  const matches = offers.filter((o) => o.basePlanIdAndroid === basePlanId && o.offerTokenAndroid);
  let base: StoreOffer | null = null;
  for (const offer of matches) {
    const phases = offer.pricingPhasesAndroid?.pricingPhaseList;
    const price = phases?.at(-1);
    if (
      !phases ||
      !price ||
      price.billingPeriod !== period ||
      !price.formattedPrice ||
      price.recurrenceMode !== 1 ||
      !(Number(price.priceAmountMicros) > 0)
    )
      continue;
    if (phases.length === 1)
      base = {
        productId,
        offerToken: offer.offerTokenAndroid!,
        price: price.formattedPrice,
        trial: false,
      };
    if (
      trialAvailable &&
      offer.id === trialOfferId &&
      phases.length === 2 &&
      phases[0]?.priceAmountMicros === "0" &&
      ["P7D", "P1W"].includes(phases[0].billingPeriod)
    )
      return {
        productId,
        offerToken: offer.offerTokenAndroid!,
        price: price.formattedPrice,
        trial: true,
      };
  }
  return base;
}

/** Prefers the unified $20/$192 base plans when active in Play Console, else legacy $15/$144. */
export function playOffer(
  offers: SubscriptionOffer[],
  interval: ByokInterval,
  trialAvailable: boolean,
): StoreOffer | null {
  return (
    playOfferForBasePlan(offers, unifiedBasePlans[interval], interval, trialAvailable) ??
    playOfferForBasePlan(offers, basePlans[interval], interval, trialAvailable)
  );
}

/** Picks unified month+year together when both exist so the paywall never mixes generations. */
export function playOfferPair(
  offers: SubscriptionOffer[],
  trialAvailable: boolean,
): StoreOffers | null {
  for (const plans of [unifiedBasePlans, basePlans]) {
    const month = playOfferForBasePlan(offers, plans.month, "month", trialAvailable);
    const year = playOfferForBasePlan(offers, plans.year, "year", trialAvailable);
    if (month && year) return { month, year };
  }
  return null;
}

/** Picks the no-trial base plan used with CHARGE_FULL_PRICE to end an active Play trial early. */
export function playImmediateOffer(
  offers: SubscriptionOffer[],
  interval: ByokInterval,
): StoreOffer | null {
  return playOfferForBasePlan(offers, immediateBasePlans[interval], interval, false);
}

function playCreditOffer(offers: SubscriptionOffer[]) {
  const matches = offers.filter(
    (o) => o.basePlanIdAndroid === GOOGLE_PLAY_AI_CREDITS.basePlan && o.offerTokenAndroid,
  );
  for (const offer of matches) {
    const phases = offer.pricingPhasesAndroid?.pricingPhaseList;
    const price = phases?.at(-1);
    if (
      phases?.length !== 1 ||
      !price ||
      price.billingPeriod !== "P1M" ||
      !price.formattedPrice ||
      price.recurrenceMode !== 1 ||
      !(Number(price.priceAmountMicros) > 0)
    )
      continue;
    return { token: offer.offerTokenAndroid!, price: price.formattedPrice, trial: false };
  }
  return null;
}

async function fetchPlaySubscriptionOffers(
  iap: typeof import("expo-iap"),
): Promise<SubscriptionOffer[]> {
  const products = await iap.fetchProducts({ skus: [productId], type: "subs" });
  const product = products?.find((p) => p.id === productId && p.platform === "android");
  return product?.subscriptionOffers ?? [];
}

export async function playOffers(
  iap: typeof import("expo-iap"),
  trialAvailable: boolean,
): Promise<StoreOffers | null> {
  const products = await iap.fetchProducts({ skus: [...GOOGLE_PLAY_PRODUCT_IDS], type: "subs" });
  const ownKey = products?.find((p) => p.id === productId && p.platform === "android");
  const pair = playOfferPair(ownKey?.subscriptionOffers ?? [], trialAvailable);
  const credits: Partial<Record<ModelCreditAmount, StoreOffer>> = {};
  for (const amount of Object.keys(GOOGLE_PLAY_AI_CREDITS.products).map(
    Number,
  ) as ModelCreditAmount[]) {
    const sku = googlePlayCreditProductId(amount);
    const product = products?.find((p) => p.id === sku && p.platform === "android");
    const offer = product ? playCreditOffer(product.subscriptionOffers ?? []) : null;
    if (offer && sku)
      credits[amount] = {
        productId: sku,
        offerToken: offer.token,
        price: offer.price,
        trial: offer.trial,
      };
  }
  if (!pair && !Object.keys(credits).length) return null;
  return { month: pair?.month ?? null, year: pair?.year ?? null, credits };
}

export async function playImmediateOfferForBilling(
  iap: typeof import("expo-iap"),
  interval: ByokInterval,
): Promise<StoreOffer | null> {
  return playImmediateOffer(await fetchPlaySubscriptionOffers(iap), interval);
}
