import { useLingui } from "@lingui/react/macro";
import { formatBillingAmount } from "@rakazo/i18n/billing";

type PricePeriod = "day" | "week" | "month" | "year";

/**
 * The plan price in US dollars, the currency Stripe Checkout charges, so the plan screen
 * and the payment screen show the same currency ("$59 / month" in English, "US$59 / mes" in Spanish).
 */
export function DualPrice({
  cents,
  period,
  className = "",
}: {
  cents: number;
  period: PricePeriod;
  className?: string;
}) {
  const { t, i18n } = useLingui();
  const price = formatBillingAmount(cents, "usd", i18n.locale);
  const label =
    period === "day"
      ? t`day`
      : period === "week"
        ? t`week`
        : period === "month"
          ? t`month`
          : t`year`;
  return (
    <span className={`flex items-baseline gap-1 whitespace-nowrap ${className}`}>
      <span>{price}</span>
      <span className="text-body font-normal text-muted-foreground">/ {label}</span>
    </span>
  );
}
