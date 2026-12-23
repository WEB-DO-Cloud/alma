import type { ByokInterval, ModelCreditAmount } from "@rakazo/contracts";
import {
  GOOGLE_PLAY_AI_CREDITS,
  GOOGLE_PLAY_OWN_KEY,
  GOOGLE_PLAY_PRODUCT_IDS,
  googlePlayCreditProductId,
  isGooglePlaySubscription,
} from "@rakazo/contracts";
import type { SubscriptionOffer } from "expo-iap";
import type { SaveSend } from "../query/query";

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

async function playConnection() {
  const { requireOptionalNativeModule } = await import("expo-modules-core");
  if (!requireOptionalNativeModule("ExpoIap")) return null;
  const iap = await import("expo-iap");
  if (!(await iap.initConnection())) return null;
  return iap;
}

export async function playOffers(trialAvailable: boolean) {
  const iap = await playConnection();
  if (!iap) return null;
  const products = await iap.fetchProducts({ skus: [...GOOGLE_PLAY_PRODUCT_IDS], type: "subs" });
  const ownKey = products?.find((p) => p.id === ownKeyProductId && p.platform === "android");
  const ownKeyOffers = ownKey?.subscriptionOffers ?? [];
  const month = playOffer(ownKeyOffers, "month", trialAvailable);
  const year = playOffer(ownKeyOffers, "year", trialAvailable);
  const credits: Partial<Record<ModelCreditAmount, PlayOffer>> = {};
  for (const amount of Object.keys(GOOGLE_PLAY_AI_CREDITS.products).map(
    Number,
  ) as ModelCreditAmount[]) {
    const sku = googlePlayCreditProductId(amount);
    const product = products?.find((p) => p.id === sku && p.platform === "android");
    const offer = product ? playCreditOffer(product.subscriptionOffers ?? []) : null;
    if (offer) credits[amount] = offer;
  }
  if (!month || !year)
    return Object.keys(credits).length ? { month: null, year: null, credits } : null;
  return { month, year, credits };
}

export async function buyPlayPlan(productId: string, offerToken: string, send: SaveSend) {
  if (!isGooglePlaySubscription(productId)) throw new Error("Unknown Play product");
  const iap = await import("expo-iap");
  const owned = (await iap.getAvailablePurchases()).find((p) => p.productId === productId);
  // Send pending tokens too. The server holds checkout until Play confirms or cancels.
  function verify(item: import("expo-iap").Purchase) {
    if (
      !item.purchaseToken ||
      (item.purchaseState !== "purchased" && item.purchaseState !== "pending")
    )
      return null;
    return send("billing/verifyStorePurchase", { purchaseToken: item.purchaseToken });
  }
  if (owned) return verify(owned);
  const { accountId } = await send("billing/startStorePurchase", undefined);
  const listeners: { remove(): void }[] = [];
  try {
    const item = await new Promise<import("expo-iap").Purchase>((resolve, reject) => {
      listeners.push(
        iap.purchaseUpdatedListener((p) => {
          if (p.productId === productId) resolve(p);
        }),
        iap.purchaseErrorListener(reject),
      );
      void iap
        .requestPurchase({
          type: "subs",
          request: {
            google: {
              skus: [productId],
              obfuscatedAccountId: accountId,
              subscriptionOffers: [{ sku: productId, offerToken }],
            },
          },
        })
        .then((result) => {
          const first = Array.isArray(result) ? result[0] : result;
          if (first?.productId === productId) resolve(first);
        }, reject);
    });
    return await verify(item);
  } catch (error) {
    if (iap.isUserCancelledError(error)) return null;
    throw error;
  } finally {
    for (const listener of listeners) listener.remove();
  }
}
