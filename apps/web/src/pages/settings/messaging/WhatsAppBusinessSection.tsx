import { Trans, useLingui } from "@lingui/react/macro";
import type {
  WhatsAppBusinessAssignableTarget,
  WhatsAppBusinessConnection,
} from "@rakazo/contracts";
import { Button, Field, FieldLabel, Input, OptionSelect, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useMemo, useState } from "react";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitchRow,
} from "../../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../../lib/query/query";
import { useSpaceRpc } from "../../../lib/query/space-rpc";

type BotChoice = { id: string; name: string };

type TargetOption = {
  key: string;
  label: string;
  organizationId: string;
  spaceId: string;
  botId: string;
};

function flattenTargets(targets: readonly WhatsAppBusinessAssignableTarget[]): TargetOption[] {
  const options: TargetOption[] = [];
  for (const org of targets) {
    for (const space of org.spaces) {
      for (const bot of space.bots) {
        const key = `${org.organizationId}::${space.spaceId}::${bot.botId}`;
        const label =
          org.spaces.length > 1
            ? `${org.organizationName} / ${space.spaceName} / ${bot.botName}`
            : `${org.organizationName} / ${bot.botName}`;
        options.push({
          key,
          label,
          organizationId: org.organizationId,
          spaceId: space.spaceId,
          botId: bot.botId,
        });
      }
    }
  }
  return options;
}

function WhatsAppBusinessRoutesPanel({ installationId }: { installationId: string }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const routesQuery = useQuery(
    queries.messaging.whatsappBusiness.listRoutes.queryOptions({
      input: { installationId },
    }),
  );
  const routes = routesQuery.data?.routes ?? [];
  const targetOptions = useMemo(
    () => flattenTargets(routesQuery.data?.targets ?? []),
    [routesQuery.data?.targets],
  );
  const [senderPhone, setSenderPhone] = useState("");
  const [label, setLabel] = useState("");
  const [selectedTargetKey, setSelectedTargetKey] = useState("");
  const [saving, setSaving] = useState(false);

  const effectiveTargetKey = selectedTargetKey || targetOptions[0]?.key || "";
  const selectedTarget = targetOptions.find((option) => option.key === effectiveTargetKey);

  async function addRoute() {
    if (!selectedTarget) return;
    setSaving(true);
    try {
      await rpc.messaging.whatsappBusiness.upsertRoute({
        installationId,
        senderPhone,
        label: label.trim() || null,
        targetOrgId: selectedTarget.organizationId,
        targetSpaceId: selectedTarget.spaceId,
        targetBotId: selectedTarget.botId,
        enabled: true,
      });
      setSenderPhone("");
      setLabel("");
      await routesQuery.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t`Could not save route`);
    } finally {
      setSaving(false);
    }
  }

  async function toggleRoute(route: (typeof routes)[number], nextEnabled: boolean) {
    try {
      await rpc.messaging.whatsappBusiness.upsertRoute({
        installationId,
        senderPhone: route.senderPhone,
        label: route.label,
        targetOrgId: route.targetOrgId,
        targetSpaceId: route.targetSpaceId,
        targetBotId: route.targetBotId,
        enabled: nextEnabled,
      });
      await routesQuery.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t`Could not update route`);
    }
  }

  async function removeRoute(routeId: string) {
    try {
      await rpc.messaging.whatsappBusiness.removeRoute({ installationId, routeId });
      await routesQuery.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t`Could not remove route`);
    }
  }

  return (
    <div className="grid gap-3 border-t border-border/60 px-1 py-3">
      <div className="text-xs font-medium text-muted-foreground">
        <Trans>Sender routing (senders not listed here go to this number&apos;s default bot)</Trans>
      </div>
      {routes.length === 0 ? (
        <div className="text-xs text-muted-foreground">
          <Trans>No custom sender routes yet.</Trans>
        </div>
      ) : (
        <div className="grid gap-2">
          {routes.map((route) => (
            <SettingsRow
              key={route.id}
              label={route.label ? `${route.senderPhone} — ${route.label}` : route.senderPhone}
              description={`${route.targetOrgName} / ${route.targetSpaceName} / ${route.targetBotName}`}
              control={
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void toggleRoute(route, !route.enabled)}
                  >
                    {route.enabled ? <Trans>Pause</Trans> : <Trans>Enable</Trans>}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => void removeRoute(route.id)}>
                    <Trans>Remove</Trans>
                  </Button>
                </span>
              }
            />
          ))}
        </div>
      )}
      <div className="grid gap-2 pt-1">
        <Field>
          <FieldLabel>{t`Sender phone (E.164)`}</FieldLabel>
          <Input
            placeholder="+18099198808"
            value={senderPhone}
            onChange={(event) => setSenderPhone(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel>{t`Label (optional)`}</FieldLabel>
          <Input
            placeholder={t`Client name or organization`}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel>{t`Target organization & bot`}</FieldLabel>
          <OptionSelect
            value={effectiveTargetKey}
            onValueChange={setSelectedTargetKey}
            options={targetOptions.map((option) => ({
              value: option.key,
              label: option.label,
            }))}
          />
        </Field>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={saving || !senderPhone.trim() || !selectedTarget}
            onClick={() => void addRoute()}
          >
            <Trans>Add route</Trans>
          </Button>
        </div>
      </div>
    </div>
  );
}

export function WhatsAppBusinessSection({ bots }: { bots: readonly BotChoice[] }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const list = useQuery(queries.messaging.whatsappBusiness.list.queryOptions());
  const connections = list.data?.connections ?? [];
  const sharedRouting = list.data?.sharedRouting;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WhatsAppBusinessConnection | null>(null);
  const [routesOpenId, setRoutesOpenId] = useState<string | null>(null);
  const [botId, setBotId] = useState(bots[0]?.id ?? "");
  const [displayPhone, setDisplayPhone] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [debounceSeconds, setDebounceSeconds] = useState("5");
  const [togglingShared, setTogglingShared] = useState(false);

  function start(connection?: WhatsAppBusinessConnection) {
    setEditing(connection ?? null);
    setBotId(connection?.botId ?? bots[0]?.id ?? "");
    setDisplayPhone(connection?.displayPhone ?? "");
    setPhoneNumberId(connection?.phoneNumberId ?? "");
    setDebounceSeconds(String(Math.round((connection?.debounceMs ?? 5000) / 1000)));
    setAccessToken("");
    setAppSecret("");
    setVerifyToken("");
    setOpen(true);
  }

  async function save() {
    const parsedSeconds = Number(debounceSeconds);
    const debounceMs = Number.isFinite(parsedSeconds)
      ? Math.max(0, Math.min(30_000, Math.round(parsedSeconds * 1000)))
      : 5000;
    try {
      await rpc.messaging.whatsappBusiness.save({
        ...(editing ? { id: editing.id } : {}),
        botId,
        displayPhone,
        phoneNumberId,
        accessToken,
        appSecret,
        verifyToken,
        debounceMs,
      });
      setOpen(false);
      await list.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t`Could not save WhatsApp`);
    }
  }

  async function toggleSharedRouting(next: boolean) {
    setTogglingShared(true);
    try {
      await rpc.messaging.whatsappBusiness.setSharedRoutingEnabled({ enabled: next });
      await list.refetch();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t`Could not update shared WhatsApp routing`,
      );
    } finally {
      setTogglingShared(false);
    }
  }

  if (!list.data?.available && connections.length === 0 && !open && !sharedRouting?.canManage) {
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
      {sharedRouting?.canManage ? (
        <SettingsSwitchRow
          label={<Trans>Allow shared WhatsApp Business routing</Trans>}
          description={
            sharedRouting.enabled ? (
              <Trans>
                This organization accepts routed messages from a shared WhatsApp Business number.
              </Trans>
            ) : (
              <Trans>
                Enable this to let a shared WhatsApp Business number route senders to bots in this
                organization.
              </Trans>
            )
          }
          checked={sharedRouting.enabled}
          disabled={togglingShared}
          onCheckedChange={(next) => void toggleSharedRouting(next)}
        />
      ) : null}
      {connections.map((connection) => (
        <Fragment key={connection.id}>
          <SettingsRow
            label={
              connection.botName
                ? `${connection.displayPhone} ${connection.botName}`
                : connection.displayPhone
            }
            description={connection.webhookUrl}
            control={
              <span className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setRoutesOpenId((current) => (current === connection.id ? null : connection.id))
                  }
                >
                  <Trans>Routing</Trans>
                </Button>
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
          {routesOpenId === connection.id ? (
            <WhatsAppBusinessRoutesPanel installationId={connection.id} />
          ) : null}
        </Fragment>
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
            <FieldLabel>{t`Default bot (unmatched senders)`}</FieldLabel>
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
            <FieldLabel>{t`Batch delay (seconds)`}</FieldLabel>
            <Input
              type="number"
              min={0}
              max={30}
              value={debounceSeconds}
              onChange={(event) => setDebounceSeconds(event.target.value)}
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
