import { describe, expect, it } from "vitest";
import {
  convertUsdAmount,
  displayCurrencyForCountry,
  trustedCountryCode,
} from "./display-currency.js";

describe("display currency", () => {
  it("uses DOP only for the Dominican Republic", () => {
    expect(displayCurrencyForCountry("DO")).toBe("DOP");
    expect(displayCurrencyForCountry("do")).toBe("DOP");
    expect(displayCurrencyForCountry("US")).toBe("USD");
    expect(displayCurrencyForCountry(null)).toBe("USD");
  });

  it("converts USD to DOP and never relabels the original amount", () => {
    expect(convertUsdAmount(10, "USD", 60)).toEqual({ amount: 10, currency: "USD" });
    expect(convertUsdAmount(10, "DOP", 60)).toEqual({ amount: 600, currency: "DOP" });
    expect(convertUsdAmount(10, "DOP", null)).toBeNull();
  });

  it("accepts only a trusted ISO country code", () => {
    expect(trustedCountryCode("do")).toBe("DO");
    expect(trustedCountryCode("XX")).toBeNull();
    expect(trustedCountryCode("DOM")).toBeNull();
  });
});
