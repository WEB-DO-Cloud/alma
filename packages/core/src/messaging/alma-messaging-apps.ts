/** Linq, Telegram and Feishu stay off ALMA Messaging settings. */
export function isHiddenAlmaMessagingApp(provider: string): boolean {
  return (
    provider === "linq" ||
    provider === "linq-whatsapp" ||
    provider === "lark" ||
    provider === "telegram" ||
    provider.startsWith("telegram-")
  );
}

export function visibleAlmaMessagingProviders(providers: readonly string[]): string[] {
  return providers.filter((provider) => !isHiddenAlmaMessagingApp(provider));
}

export function visibleAlmaMessagingApps<T extends { provider: string }>(items: readonly T[]): T[] {
  return items.filter((item) => !isHiddenAlmaMessagingApp(item.provider));
}

const HIDDEN_SETUP_APP_NAMES = new Set(["Telegram", "Feishu", "Feishu / Lark", "Lark"]);

/** Drop hidden chat-app names from the operator placeholder list. */
export function visibleAlmaSetupApps(setupApps: readonly string[] | undefined): string[] {
  return (setupApps ?? []).filter(
    (name) => !HIDDEN_SETUP_APP_NAMES.has(name) && !/^Telegram(?: \(.+\))?$/.test(name),
  );
}

/**
 * Server chat apps a person may be asked to enable. WhatsApp is configured under
 * WhatsApp Business on the same Messaging page, so it is omitted here.
 */
export function almaSetupAppProviders(providers: readonly string[]): string[] {
  return visibleAlmaMessagingProviders(providers).filter((provider) => provider !== "whatsapp");
}
