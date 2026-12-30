import { Trans, useLingui } from "@lingui/react/macro";
import type { WhatsAppBusinessConnection } from "@rakazo/contracts";
import { Button, Field, FieldLabel, Input, OptionSelect, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { SettingsGroup, SettingsRow } from "../../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../../lib/query/query";
import { useSpaceRpc } from "../../../lib/query/space-rpc";

type BotChoice = { id: string; name: string };

export function WhatsAppBusinessSection({ bots }: { bots: readonly BotChoice[] }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const list = useQuery(queries.messaging.whatsappBusiness.list.queryOptions());
  const connections = list.data?.connections ?? [];
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WhatsAppBusinessConnection | null>(null);
  const [botId, setBotId] = useState(bots[0]?.id ?? "");
  const [displayPhone, setDisplayPhone] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [verifyToken, setVerifyToken] = useState("");

  function start(connection?: WhatsAppBusinessConnection) {
    setEditing(connection ?? null);
    setBotId(connection?.botId ?? bots[0]?.id ?? "");
    setDisplayPhone(connection?.displayPhone ?? "");
    setPhoneNumberId(connection?.phoneNumberId ?? "");
    setAccessToken("");
    setAppSecret("");
    setVerifyToken("");
    setOpen(true);
  }

  async function save() {
    try {
      await rpc.messaging.whatsappBusiness.save({
        ...(editing ? { id: editing.id } : {}),
        botId,
        displayPhone,
        phoneNumberId,
        accessToken,
        appSecret,
        verifyToken,
      });
      setOpen(false);
      await list.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t`Could not save WhatsApp`);
    }
  }

  if (!list.data?.available && connections.length === 0 && !open) {
    return (
      <SettingsGroup title={<Trans>WhatsApp Business</Trans>}>
        <SettingsRow
          label={<Trans>WhatsApp Business</Trans>}
          control={
            <Button
              size="sm"
              variant="secondary"
              disabled={bots.length === 0}
              onClick={() => start()}
            >
              <Trans>Connect</Trans>
            </Button>
          }
        />
      </SettingsGroup>
    );
  }

  return (
    <SettingsGroup title={<Trans>WhatsApp Business</Trans>}>
      {connections.map((connection) => (
        <SettingsRow
          key={connection.id}
          label={
            connection.botName
              ? `${connection.displayPhone} ${connection.botName}`
              : connection.displayPhone
          }
          description={connection.webhookUrl}
          control={
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => start(connection)}>
                <Trans>Configure</Trans>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void rpc.messaging.whatsappBusiness
                    .remove({ id: connection.id })
                    .then(() => list.refetch())
                }
              >
                <Trans>Revoke</Trans>
              </Button>
            </span>
          }
        />
      ))}
      <SettingsRow
        label={<Trans>Add WhatsApp Business account</Trans>}
        control={
          <Button
            size="sm"
            variant="secondary"
            disabled={bots.length === 0}
            onClick={() => start()}
          >
            <Trans>Connect</Trans>
          </Button>
        }
      />
      {open ? (
        <div className="grid gap-3 px-1 py-2">
          <Field>
            <FieldLabel>{t`Bot`}</FieldLabel>
            <OptionSelect
              value={botId}
              onValueChange={setBotId}
              options={bots.map((bot) => ({ value: bot.id, label: bot.name }))}
            />
          </Field>
          <Field>
            <FieldLabel>{t`Phone number`}</FieldLabel>
            <Input value={displayPhone} onChange={(event) => setDisplayPhone(event.target.value)} />
          </Field>
          <Field>
            <FieldLabel>{t`Phone number ID`}</FieldLabel>
            <Input
              value={phoneNumberId}
              onChange={(event) => setPhoneNumberId(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel>{t`Access token`}</FieldLabel>
            <Input
              type="password"
              value={accessToken}
              onChange={(event) => setAccessToken(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel>{t`App secret`}</FieldLabel>
            <Input
              type="password"
              value={appSecret}
              onChange={(event) => setAppSecret(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel>{t`Verify token`}</FieldLabel>
            <Input
              type="password"
              value={verifyToken}
              onChange={(event) => setVerifyToken(event.target.value)}
            />
          </Field>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void save()}>
              <Trans>Save</Trans>
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
              <Trans>Cancel</Trans>
            </Button>
          </div>
        </div>
      ) : null}
    </SettingsGroup>
  );
}
