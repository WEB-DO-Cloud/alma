import { useLingui } from "@lingui/react/macro";
import { MarkdownLinkPromptProvider } from "@rakazo/chat-ui/web-context";
import type { ReactNode } from "react";
import { useMemo } from "react";

export function MarkdownLinkPrompt({ children }: { children: ReactNode }) {
  const { t } = useLingui();
  // Stable while the locale is, so the chat below does not redraw with every app render.
  const copy = useMemo(
    () => ({
      title: t`Open external link?`,
      cancel: t`Cancel`,
      open: t`Open`,
      alwaysOpen: (site: string) => t`Always open ${site}`,
    }),
    [t],
  );
  return (
    <MarkdownLinkPromptProvider copy={copy} trustedSites="all">
      {children}
    </MarkdownLinkPromptProvider>
  );
}
