import { useLingui } from "@lingui/react/macro";
import { formatDopUsd } from "../../lib/alma-price";

type PricePeriod = "day" | "week" | "month" | "year";

export function DualPrice({
  cents,
  period,
  className = "",
}: {
  cents: number;
  period: PricePeriod;
  className?: string;
}) {
  const { t } = useLingui();
  const { dop, usd } = formatDopUsd(cents);
  const label =
    period === "day"
      ? t`day`
      : period === "week"
        ? t`week`
        : period === "month"
          ? t`month`
          : t`year`;
  return (
    <span className={`flex flex-col leading-tight ${className}`}>
      <span className="flex items-baseline gap-1 whitespace-nowrap">
        <span>{dop}</span>
        <span className="text-body font-normal text-muted-foreground">/ {label}</span>
      </span>
      <span className="text-label font-normal whitespace-nowrap text-muted-foreground">{usd}</span>
    </span>
  );
}
