import { t } from "@lingui/core/macro";
import type { ModelMark } from "@rakazo/core";
import { botModelKey, botModelState } from "@rakazo/core";
import { localizeModelEntry } from "@rakazo/i18n/model-provider";
import { thinkingLevelLabel } from "@rakazo/i18n/thinking-level";
import type { MobileMe, MobileModel, MobileModelCredential } from "../api/mobile-types";

export type ComposerModel = {
  label: string;
  /** The maker's mark; a generic chip shows without one. */
  mark?: ModelMark;
  thinking?: string;
  onPress: () => void;
};

type BotModel = {
  modelProvider?: string | null;
  modelId?: string | null;
  modelCredentialId?: string | null;
  thinkingLevel?: string | null;
};

/** What the chip says: the model's own name (the Space default's, when the bot follows it) and its thinking. */
export function composerModelChip(
  bot: BotModel,
  me: MobileMe,
  catalog: MobileModel[],
  credentials: MobileModelCredential[],
): Omit<ComposerModel, "onPress"> | null {
  const modelKey = botModelKey(bot);
  const state = botModelState({
    credentials,
    catalog: catalog.map(localizeModelEntry),
    me,
    modelKey,
  });
  const level = (bot.thinkingLevel as typeof state.defaultThinkingLevel | null | undefined) ?? null;
  return {
    label: state.selectedName ?? t`Choose a model`,
    mark: state.selectedMark,
    thinking: state.thinkingLevels.length
      ? thinkingLevelLabel(level ?? state.defaultThinkingLevel)
      : undefined,
  };
}
