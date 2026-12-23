import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { WhatsAppLinkedStatus } from "@rakazo/contracts";
import { Button, Field, FieldLabel, Input, OptionSelect, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { QrCode } from "../../../components/QrCode";
import { SettingsGroup, SettingsRow } from "../../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import type { RpcClient } from "../../../lib/query/rpc";

export function WhatsAppLinkedSection({
  bots,
  spaceId,
}: {
  bots: readonly { id: string; name: string }[];
  spaceId: string;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries(spaceId);
  const list = useQuery(queries.messaging.whatsappLinked.list.queryOptions());
  const [open, setOpen] = useState(false);
  const [botId, setBotId] = useState("");
  const [business, setBusiness] = useState("");
  const [recipient, setRecipient] = useState("");
  const [pairing, setPairing] = useState<{ id: string; status: WhatsAppLinkedStatus } | null>(null);
  const expiry = pairing?.status.expiresAt;
  const expireIn = useMemo(
    () => (expiry ? Math.max(0, Date.parse(expiry) - Date.now()) : null),
    [expiry],
  );
  useTimeout(
    () =>
      setPairing((current) =>
        current && current.status.expiresAt === expiry
          ? { id: current.id, status: { state: "expired" } }
          : current,
      ),
    expireIn,
    expiry,
  );
  const save = useSave({
    spaceId,
    save: (action: (rpc: RpcClient) => Promise<void>, rpc) => action(rpc),
    failed: t`WhatsApp linked-device operation unavailable. Refresh the connection list and try again.`,
    stale: [queries.messaging.whatsappLinked.list.key()],
  });
  const busy = save.pending;
  function act(action: (rpc: RpcClient) => Promise<void>) {
    save.run(action);
  }

  if (list.isPending || list.isError) return null;
  return (
    <SettingsGroup title={<Trans>WhatsApp linked devices</Trans>}>
      {!list.data?.available && !list.data?.connections.length ? (
        <SettingsRow
          label={<Trans>Private QR pairing</Trans>}
          description={
            <Trans>Requires an authorized WhatsApp provider and administrator configuration.</Trans>
          }
        />
      ) : (
        <>
          {list.data.connections.map((connection) => (
            <SettingsRow
              key={connection.id}
              label={connection.business}
              description={connection.botName}
              control={
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      act(async (rpc) =>
                        setPairing({
                          id: connection.id,
                          status: await rpc.messaging.whatsappLinked.status({ id: connection.id }),
                        }),
                      )
                    }
                  >
                    <Trans>Status</Trans>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      act(async (rpc) =>
                        setPairing({
                          id: connection.id,
                          status: await rpc.messaging.whatsappLinked.reconnect({
                            id: connection.id,
                          }),
                        }),
                      )
                    }
                  >
                    <Trans>Reconnect</Trans>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      act(async (rpc) => {
                        const result = await rpc.messaging.whatsappLinked.remove({
                          id: connection.id,
                        });
                        setPairing(null);
                        if (!result.remoteRevoked)
                          toast.error(t`ALMA disconnected. Unlink the device from WhatsApp too.`);
                      })
                    }
                  >
                    <Trans>Revoke</Trans>
                  </Button>
                </span>
              }
            />
          ))}
          <SettingsRow
            label={<Trans>Add a WhatsApp Business linked device</Trans>}
            description={
              <Trans>
                One private bot per authorized business number. Replies only to the approved
                personal number.
              </Trans>
            }
            control={
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !bots.length || !list.data?.available}
                onClick={() => {
                  setOpen(!open);
                  setBotId(bots[0]?.id ?? "");
                  setPairing(null);
                }}
              >
                <Trans>Connect</Trans>
              </Button>
            }
          />
          {open && (
            <div className="grid gap-3 px-1 py-2">
              <Field>
                <FieldLabel>{t`Private bot`}</FieldLabel>
                <OptionSelect
                  value={botId}
                  onValueChange={setBotId}
                  options={bots.map((bot) => ({ value: bot.id, label: bot.name }))}
                />
              </Field>
              <Field>
                <FieldLabel>{t`Approved business number (international format)`}</FieldLabel>
                <Input value={business} onChange={(event) => setBusiness(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel>{t`Approved personal number (international format)`}</FieldLabel>
                <Input value={recipient} onChange={(event) => setRecipient(event.target.value)} />
              </Field>
              <Button
                size="sm"
                disabled={busy || !botId || !business || !recipient}
                onClick={() =>
                  act(async (rpc) => {
                    setPairing(
                      await rpc.messaging.whatsappLinked.start({
                        botId,
                        business: business.trim(),
                        recipient: recipient.trim(),
                      }),
                    );
                    setOpen(false);
                    setRecipient("");
                    setBusiness("");
                  })
                }
              >
                <Trans>Generate QR code</Trans>
              </Button>
            </div>
          )}
          {pairing && (
            <div className="grid gap-2 px-1 py-2">
              {pairing.status.state === "pairing" ? (
                <>
                  <p>
                    <Trans>In WhatsApp Business, open Linked devices and scan this code.</Trans>
                  </p>
                  {pairing.status.qr ? (
                    <QrCode
                      value={pairing.status.qr}
                      label={t`WhatsApp pairing QR code`}
                      size={220}
                    />
                  ) : null}
                </>
              ) : pairing.status.state === "connected" ? (
                <Trans>Connected</Trans>
              ) : pairing.status.state === "expired" ? (
                <Trans>QR code expired. Reconnect to try again.</Trans>
              ) : (
                <Trans>Disconnected</Trans>
              )}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    act(async (rpc) =>
                      setPairing({
                        id: pairing.id,
                        status: await rpc.messaging.whatsappLinked.status({ id: pairing.id }),
                      }),
                    )
                  }
                >
                  <Trans>Refresh status</Trans>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setPairing(null)}
                >
                  <Trans>Close</Trans>
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </SettingsGroup>
  );
}
