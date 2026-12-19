import type { Bot } from "@rakazo/contracts";
import { isSupportBot } from "@rakazo/contracts";
import { useEffect } from "react";
import { requestComposerFill, writeComposerDraft } from "../lib/composer/composer-draft";
import { ALMA_SECTOR_SCREEN } from "./onboarding/alma-sector-screen";

/** Sends a new account to the sector question once, until it has answered. */
export function useSectorRedirect(
  needed: boolean | undefined,
  navigate: (path: string, options: { replace: boolean }) => void,
) {
  useEffect(() => {
    if (ALMA_SECTOR_SCREEN && needed) navigate("/onboarding/sector", { replace: true });
  }, [needed, navigate]);
}

/** A draft in the support chat, so a comment starts from the desk. */
export function supportFeedback(input: {
  bots: Bot[];
  locale: string | null | undefined;
  activeId: string | undefined;
  navigate: (path: string) => void;
}): (() => void) | undefined {
  const support = input.bots.find((bot) => bot.kind === "support");
  if (!support) return undefined;
  return () => {
    const english = (input.locale ?? "").toLowerCase().startsWith("en");
    const draft = english
      ? "I want to comment on an answer.\nWhat I expected:\nWhat happened:\n"
      : "Quiero comentar una respuesta.\nQué esperaba:\nQué ocurrió:\n";
    writeComposerDraft(`bot:${support.id}`, draft);
    if (input.activeId === support.id) requestComposerFill(draft);
    else input.navigate(`/app/${support.id}`);
  };
}

export function composerModelPicker<T>(input: {
  enabled: boolean;
  managedModel: boolean | undefined;
  active: Bot | null | undefined;
  picker: T;
}): T | null {
  if (!input.enabled || input.managedModel === true || isSupportBot(input.active)) return null;
  return input.picker;
}
