import type { SubscriptionOffer } from "expo-iap";
import { expect, it } from "vitest";
import { playCreditOffer, playOffer } from "./play-purchase";

it("uses the local recurring price and only picks the seven-day trial for eligible owners", () => {
  const renewal = {
    billingPeriod: "P1M",
    formattedPrice: "€15",
    priceAmountMicros: "15000000",
    recurrenceMode: 1,
    billingCycleCount: 0,
    priceCurrencyCode: "EUR",
  };
  const base: SubscriptionOffer = {
    basePlanIdAndroid: "monthly",
    id: "monthly",
    price: 15,
    displayPrice: "€15",
    type: "promotional",
    offerTokenAndroid: "standard",
    pricingPhasesAndroid: { pricingPhaseList: [renewal] },
  };
  const trial = {
    ...base,
    id: "trial",
    offerTokenAndroid: "intro",
    pricingPhasesAndroid: {
      pricingPhaseList: [
        { ...renewal, billingPeriod: "P7D", priceAmountMicros: "0", formattedPrice: "€0" },
        renewal,
      ],
    },
  };
  expect(playOffer([base, trial], "month", true)).toEqual({
    price: "€15",
    token: "intro",
    trial: true,
  });
  expect(playOffer([trial, base], "month", false)?.token).toBe("standard");
  expect(playOffer([trial], "month", false)).toBeNull();
  expect(playOffer([base], "year", true)).toBeNull();
});

it("picks the monthly AI credit offer and ignores a trial phase", () => {
  const renewal = {
    billingPeriod: "P1M",
    formattedPrice: "€20",
    priceAmountMicros: "20000000",
    recurrenceMode: 1,
    billingCycleCount: 0,
    priceCurrencyCode: "EUR",
  };
  const monthly: SubscriptionOffer = {
    basePlanIdAndroid: "monthly",
    id: "monthly",
    price: 20,
    displayPrice: "€20",
    type: "promotional",
    offerTokenAndroid: "credits",
    pricingPhasesAndroid: { pricingPhaseList: [renewal] },
  };
  expect(playCreditOffer([monthly])).toEqual({
    price: "€20",
    token: "credits",
    trial: false,
  });
  expect(
    playCreditOffer([
      {
        ...monthly,
        pricingPhasesAndroid: {
          pricingPhaseList: [
            { ...renewal, billingPeriod: "P7D", priceAmountMicros: "0", formattedPrice: "€0" },
            renewal,
          ],
        },
      },
    ]),
  ).toBeNull();
});
