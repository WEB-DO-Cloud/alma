import { useLingui } from "@lingui/react/macro";
import type { MessageBlock } from "@rakazo/contracts";
import { typeScale } from "@rakazo/ui-tokens";
import { useState } from "react";
import { Text, TextInput } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useMobileTokens } from "../../lib/native/native";
import { useSave } from "../../lib/query/query";
import { useThreadReadOnly } from "../../lib/thread/thread-read-only";
import { NativeActionButton } from "../native/native-action-button";
import { ErrorText } from "../ui/error-text";
import { ThreadCard, ThreadCardActions } from "./ThreadCard";

export function WhatsAppBusinessDraftCard({
  draft,
  messageId,
  canAnswer,
}: {
  draft: NonNullable<Extract<MessageBlock, { kind: "card" }>["whatsappBusinessDraft"]>;
  messageId: string;
  canAnswer: boolean;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const readOnly = useThreadReadOnly();
  const [body, setBody] = useState(draft.body);
  const [done, setDone] = useState<"approved" | "discarded" | null>(null);
  const answer = useSave({
    save: async (action: "send" | "discard", send) => {
      await send("messaging/whatsappBusiness/decideDraft", {
        messageId,
        action,
        ...(action === "send" && !draft.attachment ? { body } : {}),
      });
      setDone(action === "send" ? "approved" : "discarded");
    },
  });
  const status = draft.status !== "pending" ? draft.status : (done ?? "pending");
  const open = status === "pending";
  const editable = open && canAnswer && !readOnly;
  const caption = [typeScale.caption, { color: tokens.mutedForeground }];
  const text = [typeScale.body, { color: tokens.foreground }];
  return (
    <ThreadCard surface="fill" gap={10}>
      <Text style={caption}>{t`WhatsApp draft`}</Text>
      <Text style={caption}>{draft.recipient}</Text>
      {draft.incoming ? <Text style={caption}>{draft.incoming}</Text> : null}
      {draft.windowClosed ? (
        <ErrorText>
          {t`The 24-hour WhatsApp window is closed. WhatsApp will reject this message unless the contact writes again.`}
        </ErrorText>
      ) : null}
      {draft.attachment ? <Text style={text}>{draft.attachment}</Text> : null}
      {editable && !draft.attachment ? (
        <TextInput
          accessibilityLabel={t`Message`}
          value={body}
          onChangeText={setBody}
          maxLength={4096}
          editable={!answer.pending}
          multiline
          style={[text, { minHeight: 72, textAlignVertical: "top", padding: 0 }]}
        />
      ) : (
        <Text style={text}>{open ? body : draft.body}</Text>
      )}
      {editable ? (
        <ThreadCardActions>
          <NativeActionButton
            label={t`Send`}
            fill={false}
            busy={answer.pending && answer.input === "send"}
            disabled={answer.pending || (!draft.attachment && !body.trim())}
            onPress={() => answer.run("send")}
          />
          <NativeActionButton
            label={t`Discard`}
            prominence="secondary"
            disabled={answer.pending}
            onPress={() => answer.run("discard")}
          />
        </ThreadCardActions>
      ) : (
        <Text style={caption}>
          {status === "approved"
            ? t`Approved`
            : status === "discarded"
              ? t`Discarded`
              : t`Awaiting approval`}
        </Text>
      )}
      {answer.error ? (
        <ErrorText>{errorText(answer.error, t`Couldn’t submit the draft`)}</ErrorText>
      ) : null}
    </ThreadCard>
  );
}
