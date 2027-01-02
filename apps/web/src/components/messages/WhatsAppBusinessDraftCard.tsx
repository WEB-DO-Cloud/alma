import { Trans, useLingui } from "@lingui/react/macro";
import type { MessageBlock } from "@rakazo/contracts";
import { Button, Textarea } from "@rakazo/ui-web";
import { useState } from "react";
import { useSave } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { Notice } from "../Notice";
import { ChatCard, ChatCardActions, ChatCardHeader } from "./ChatCard";
import { ChatCardStatus } from "./ChatCardStatus";

export function WhatsAppBusinessDraftCard({
  messageId,
  draft,
  canAnswer,
}: {
  messageId: string;
  draft: NonNullable<Extract<MessageBlock, { kind: "card" }>["whatsappBusinessDraft"]>;
  canAnswer: boolean;
}) {
  const { t } = useLingui();
  const [body, setBody] = useState(draft.body);
  const [done, setDone] = useState<"approved" | "discarded" | null>(null);
  const answer = useSave({
    spaceId: draft.spaceId,
    save: async (action: "send" | "discard", rpc) => {
      const result = await rpc.messaging.whatsappBusiness.decideDraft({
        messageId,
        action,
        ...(action === "send" && !draft.attachment ? { body } : {}),
      });
      setDone(result.status);
      return result;
    },
  });
  const status = draft.status !== "pending" ? draft.status : (done ?? "pending");
  const open = status === "pending";
  return (
    <ChatCard>
      <ChatCardHeader label={<Trans>WhatsApp draft</Trans>} />
      <p className="mt-2 text-body-sm text-muted-foreground">
        <Trans>To: {draft.recipient}</Trans>
      </p>
      {draft.incoming ? (
        <p className="mt-2 whitespace-pre-wrap break-words border-s-2 ps-3 text-body-sm text-muted-foreground">
          {draft.incoming}
        </p>
      ) : null}
      {draft.windowClosed ? (
        <Notice tone="warning" className="mt-3">
          <Trans>
            The 24-hour WhatsApp window is closed. WhatsApp will reject this message unless the
            contact writes again.
          </Trans>
        </Notice>
      ) : null}
      <div className="mt-3">
        {draft.attachment ? <p className="text-body">{draft.attachment}</p> : null}
        {open && !draft.attachment ? (
          <Textarea
            aria-label={t`Message`}
            rows={3}
            maxLength={4096}
            className="min-h-20 resize-none leading-relaxed"
            value={body}
            disabled={!canAnswer || answer.pending}
            onChange={(event) => setBody(event.target.value)}
          />
        ) : (open ? body || draft.body : draft.body) ? (
          <p className="whitespace-pre-wrap break-words text-body">
            {status === "pending" ? body : draft.body}
          </p>
        ) : null}
      </div>
      {open && canAnswer ? (
        <ChatCardActions>
          <Button
            type="button"
            disabled={answer.pending || (!draft.attachment && !body.trim())}
            onClick={() => answer.run("send")}
          >
            <Trans>Send</Trans>
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={answer.pending}
            onClick={() => answer.run("discard")}
          >
            <Trans>Discard</Trans>
          </Button>
        </ChatCardActions>
      ) : (
        <ChatCardStatus checked={status === "approved"}>
          {status === "approved" ? (
            <Trans>Approved</Trans>
          ) : status === "discarded" ? (
            <Trans>Discarded</Trans>
          ) : (
            <Trans>Awaiting approval</Trans>
          )}
        </ChatCardStatus>
      )}
      {answer.error ? (
        <Notice tone="error" className="mt-3">
          {errorText(answer.error, t`Couldn’t submit the draft`)}
        </Notice>
      ) : null}
    </ChatCard>
  );
}
