import type { ByokInterval, ModelCreditAmount } from "@rakazo/contracts";
import {
  GOOGLE_PLAY_AI_CREDITS,
  GOOGLE_PLAY_OWN_KEY,
  GOOGLE_PLAY_PRODUCT_IDS,
  googlePlayCreditProductId,
} from "@rakazo/contracts";
import type { SubscriptionOffer } from "expo-iap";
import type { StoreOffer, StoreOffers } from "./store-purchase";

const { productId: ownKeyProductId, basePlans, trialOfferId } = GOOGLE_PLAY_OWN_KEY;

export type PlayOffer = { token: string; price: string; trial: boolean };

export function playOffer(
  offers: SubscriptionOffer[],
  interval: ByokInterval,
  trialAvailable: boolean,
) {
  const period = interval === "month" ? "P1M" : "P1Y";
  const matches = offers.filter(
    (o) => o.basePlanIdAndroid === basePlans[interval] && o.offerTokenAndroid,
  );
  let base: PlayOffer | null = null;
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
      base = { token: offer.offerTokenAndroid!, price: price.formattedPrice, trial: false };
    if (
      trialAvailable &&
      offer.id === trialOfferId &&
      phases.length === 2 &&
      phases[0]?.priceAmountMicros === "0" &&
      ["P7D", "P1W"].includes(phases[0].billingPeriod)
    )
      return { token: offer.offerTokenAndroid!, price: price.formattedPrice, trial: true };
  }
  return base;
}

export function playCreditOffer(offers: SubscriptionOffer[]) {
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

export const playProductIds = [...GOOGLE_PLAY_PRODUCT_IDS];

export async function playOffers(
  iap: typeof import("expo-iap"),
  trialAvailable: boolean,
): Promise<StoreOffers | null> {
  const products = await iap.fetchProducts({ skus: [...GOOGLE_PLAY_PRODUCT_IDS], type: "subs" });
  const ownKey = products?.find((p) => p.id === ownKeyProductId && p.platform === "android");
  const ownKeyOffers = ownKey?.subscriptionOffers ?? [];
  const month = playOffer(ownKeyOffers, "month", trialAvailable);
  const year = playOffer(ownKeyOffers, "year", trialAvailable);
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
  const normalize = (offer: PlayOffer | null): StoreOffer | null =>
    offer && {
      productId: ownKeyProductId,
      offerToken: offer.token,
      price: offer.price,
      trial: offer.trial,
    };
  if ((!month || !year) && !Object.keys(credits).length) return null;
  return { month: normalize(month), year: normalize(year), credits };
}
