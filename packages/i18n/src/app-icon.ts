import { t } from "@lingui/core/macro";
import type { AppIcon } from "@rakazo/contracts";

export function appIconLabel(icon: AppIcon): string {
  switch (icon) {
    case "default":
      return t`Chief of staff`;
    case "sales":
      return t`Sales`;
    case "support":
      return t`Customer support`;
    case "accounting":
      return t`Accounting`;
    case "legal":
      return t`Legal`;
    case "marketing":
      return t`Marketing`;
    case "hr":
      return t`Human resources`;
    case "operations":
      return t`Operations`;
    case "it":
      return t`IT`;
    case "reception":
      return t`Reception`;
    case "executive":
      return t`Executive`;
    case "real-estate":
      return t`Real estate`;
  }
}
