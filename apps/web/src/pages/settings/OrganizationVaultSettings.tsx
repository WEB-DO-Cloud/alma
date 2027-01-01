import { Trans, useLingui } from "@lingui/react/macro";
import { commandVariableName } from "@rakazo/contracts";
import {
  Button,
  Checkbox,
  Field,
  FieldGroup,
  FieldLabel,
  FormActions,
  Input,
  OptionSelect,
  Spinner,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useId, useRef, useState } from "react";
import { Notice } from "../../components/Notice";
import { SettingsPageHeader } from "../../components/settings/SettingsPageHeader";
import { SettingsGroup } from "../../components/settings/SettingsRows";
import { passwordManagerIgnore } from "../../components/vault/password-manager-ignore";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";

export function OrganizationVaultSettings({ onBack }: { onBack: () => void }) {
  const { t } = useLingui();
  const options = useSpaceQueries().organizations.vault.settings.queryOptions();
  const settings = useQuery({ ...options, refetchOnWindowFocus: true });
  const [adding, setAdding] = useState(false);
  const [addingKind, setAddingKind] = useState<"api_key" | "variable" | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedCredential, setSelectedCredential] = useState<string | null>(null);
  const create = useSave({
    save: (input: { name: string; origin: string }, rpc) =>
      rpc.organizations.vault.create({ ...input, botIds: [] }),
    stale: [options.queryKey],
    onSaved: (login) => {
      setAdding(false);
      setSelected(login.id);
    },
    failed: t`Something went wrong. Try again.`,
  });
  const id = useId();

  return (
    <div className="space-y-4">
      <SettingsPageHeader title={t`Shared vault`} onBack={onBack} />
      {settings.isError && <Notice tone="error">{errorText(settings.error)}</Notice>}
      {settings.isPending && <Spinner aria-label={t`Loading…`} />}
      {settings.data?.logins.length ? (
        <SettingsGroup title={<Trans>Logins</Trans>} as="ul">
          {settings.data.logins.map((login) => (
            <li key={login.id} className="px-4 py-3">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-4 text-start"
                aria-expanded={selected === login.id}
                onClick={() => setSelected(selected === login.id ? null : login.id)}
              >
                <span>{login.name}</span>
                <span className="text-body-sm text-muted-foreground">
                  {login.hasSession ? <Trans>Session saved</Trans> : <Trans>No session</Trans>}
                </span>
              </button>
              {selected === login.id && (
                <LoginActions
                  key={JSON.stringify(login.botIds)}
                  login={login}
                  agents={settings.data.agents}
                  signInAvailable={settings.data.signInAvailable}
                  stale={options.queryKey}
                />
              )}
            </li>
          ))}
        </SettingsGroup>
      ) : null}
      {adding ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            create.run({ name: String(data.get("name")), origin: String(data.get("origin")) });
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>
                <Trans>Name</Trans>
              </FieldLabel>
              <Input id={`${id}-name`} name="name" maxLength={100} required />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-site`}>
                <Trans>Website</Trans>
              </FieldLabel>
              <Input id={`${id}-site`} name="origin" type="url" maxLength={2048} required />
            </Field>
            <FormActions>
              <Button variant="ghost" disabled={create.pending} onClick={() => setAdding(false)}>
                <Trans>Cancel</Trans>
              </Button>
              <Button type="submit" disabled={create.pending}>
                <Trans>Add login</Trans>
              </Button>
            </FormActions>
          </FieldGroup>
        </form>
      ) : settings.data?.signInAvailable ? (
        <Button
          variant="secondary"
          onClick={() => {
            create.reset();
            setAdding(true);
          }}
        >
          <Trans>Add login</Trans>
        </Button>
      ) : (
        settings.data && (
          <p className="text-body-sm text-muted-foreground">
            <Trans>Protected sign-in is unavailable.</Trans>
          </p>
        )
      )}
      <SharedCredentials
        credentials={settings.data?.credentials ?? []}
        agents={settings.data?.agents ?? []}
        adding={addingKind}
        selected={selectedCredential}
        stale={options.queryKey}
        onAdding={setAddingKind}
        onSelected={setSelectedCredential}
      />
    </div>
  );
}

function LoginActions({
  login,
  agents,
  signInAvailable,
  stale,
}: {
  login: { id: string; origin: string; botIds: string[]; hasSession: boolean };
  agents: { id: string; name: string }[];
  signInAvailable: boolean;
  stale: readonly unknown[];
}) {
  const { t } = useLingui();
  const [editing, setEditing] = useState<"signIn" | "agents" | "revoke" | "remove" | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const save = useSave({
    save: async (action: NonNullable<typeof editing>, rpc) => {
      const loginId = login.id;
      if (action === "revoke") return rpc.organizations.vault.revokeSession({ loginId });
      if (action === "remove") return rpc.organizations.vault.remove({ loginId });
      const data = new FormData(form.current ?? undefined);
      if (action === "agents")
        return rpc.organizations.vault.setAgents({
          loginId,
          botIds: data.getAll("agent").map(String),
        });
      for (const name of ["username", "password"]) {
        const credential = form.current?.elements.namedItem(name);
        if (credential instanceof HTMLInputElement) credential.value = "";
      }
      return rpc.organizations.vault.signIn({
        loginId,
        url: String(data.get("url") ?? ""),
        usernameLabel: String(data.get("usernameLabel") ?? ""),
        username: String(data.get("username") ?? ""),
        passwordLabel: String(data.get("passwordLabel") ?? ""),
        password: String(data.get("password") ?? ""),
        submitLabel: String(data.get("submitLabel") ?? ""),
        successHeading: String(data.get("successHeading") ?? ""),
      });
    },
    stale: [stale],
    onSaved: () => setEditing(null),
    failed: t`Something went wrong. Try again.`,
  });
  const fields = [
    { name: "url", label: t`Sign-in page`, type: "url", defaultValue: login.origin },
    { name: "usernameLabel", label: t`Username field label`, type: "text" },
    { name: "username", label: t`Username`, type: "text" },
    { name: "passwordLabel", label: t`Password field label`, type: "text" },
    { name: "password", label: t`Password`, type: "password" },
    { name: "submitLabel", label: t`Sign-in button label`, type: "text" },
    { name: "successHeading", label: t`Heading after sign-in`, type: "text" },
  ];
  function edit(action: typeof editing) {
    save.reset();
    setEditing(action);
  }
  return (
    <div className="mt-3 space-y-3">
      <p className="break-all text-body-sm text-muted-foreground">{login.origin}</p>
      {editing ? (
        <form
          ref={form}
          onSubmit={(event) => {
            event.preventDefault();
            save.run(editing);
          }}
        >
          <FieldGroup>
            {editing === "signIn" &&
              fields.map((field) => (
                <Field key={field.name}>
                  <FieldLabel htmlFor={`${id}-${field.name}`}>{field.label}</FieldLabel>
                  <Input
                    id={`${id}-${field.name}`}
                    name={field.name}
                    type={field.type}
                    defaultValue={field.defaultValue}
                    autoComplete="new-password"
                    {...passwordManagerIgnore}
                    spellCheck={false}
                    disabled={save.pending}
                    required
                  />
                </Field>
              ))}
            {editing === "agents" && (
              <fieldset className="space-y-2" disabled={save.pending}>
                <legend>
                  <Trans>Allowed agents</Trans>
                </legend>
                {agents.map((agent) => (
                  <Field key={agent.id} orientation="horizontal">
                    <Checkbox
                      id={`${id}-agent-${agent.id}`}
                      disabled={save.pending}
                      name="agent"
                      value={agent.id}
                      defaultChecked={login.botIds.includes(agent.id)}
                    />
                    <FieldLabel htmlFor={`${id}-agent-${agent.id}`}>{agent.name}</FieldLabel>
                  </Field>
                ))}
              </fieldset>
            )}
            {editing === "revoke" && (
              <p>
                <Trans>Remove this saved session?</Trans>
              </p>
            )}
            {editing === "remove" && (
              <p>
                <Trans>Delete this shared login and its session?</Trans>
              </p>
            )}
            <FormActions>
              <Button variant="ghost" disabled={save.pending} onClick={() => edit(null)}>
                <Trans>Cancel</Trans>
              </Button>
              <Button
                type="submit"
                disabled={save.pending}
                variant={editing === "remove" || editing === "revoke" ? "destructive" : "default"}
              >
                {editing === "signIn" ? (
                  <Trans>Save session</Trans>
                ) : editing === "agents" ? (
                  <Trans>Save access</Trans>
                ) : editing === "revoke" ? (
                  <Trans>Revoke session</Trans>
                ) : (
                  <Trans>Delete login</Trans>
                )}
              </Button>
            </FormActions>
          </FieldGroup>
        </form>
      ) : (
        <FormActions
          destructive={
            <>
              {login.hasSession && (
                <Button variant="ghost" onClick={() => edit("revoke")}>
                  <Trans>Revoke session</Trans>
                </Button>
              )}
              <Button variant="ghost" onClick={() => edit("remove")}>
                <Trans>Delete login</Trans>
              </Button>
            </>
          }
        >
          <Button variant="ghost" onClick={() => edit("agents")}>
            <Trans>Manage access</Trans>
          </Button>
          {signInAvailable && (
            <Button variant="secondary" onClick={() => edit("signIn")}>
              <Trans>Sign in</Trans>
            </Button>
          )}
        </FormActions>
      )}
    </div>
  );
}

type SharedCredential = {
  id: string;
  name: string;
  title: string;
  origin: string;
  auth:
    | { type: "bearer" }
    | { type: "header"; name: string }
    | { type: "basic"; username: string }
    | { type: "command" };
  policy: "allow" | "off";
  allBots: boolean;
  botIds: string[];
};

function SharedCredentials({
  credentials,
  agents,
  adding,
  selected,
  stale,
  onAdding,
  onSelected,
}: {
  credentials: SharedCredential[];
  agents: { id: string; name: string }[];
  adding: "api_key" | "variable" | null;
  selected: string | null;
  stale: readonly unknown[];
  onAdding: (kind: "api_key" | "variable" | null) => void;
  onSelected: (id: string | null) => void;
}) {
  const keys = credentials.filter((item) => item.auth.type !== "command");
  const variables = credentials.filter((item) => item.auth.type === "command");
  return (
    <>
      <CredentialGroup
        title={<Trans>API keys</Trans>}
        addLabel={<Trans>Add API key</Trans>}
        items={keys}
        agents={agents}
        selected={selected}
        stale={stale}
        adding={adding === "api_key"}
        onAdd={() => onAdding("api_key")}
        onCancel={() => onAdding(null)}
        onSelected={onSelected}
        kind="api_key"
      />
      <CredentialGroup
        title={<Trans>Variables</Trans>}
        addLabel={<Trans>Add variable</Trans>}
        items={variables}
        agents={agents}
        selected={selected}
        stale={stale}
        adding={adding === "variable"}
        onAdd={() => onAdding("variable")}
        onCancel={() => onAdding(null)}
        onSelected={onSelected}
        kind="variable"
      />
    </>
  );
}

function CredentialGroup({
  title,
  addLabel,
  items,
  agents,
  selected,
  stale,
  adding,
  onAdd,
  onCancel,
  onSelected,
  kind,
}: {
  title: ReactNode;
  addLabel: ReactNode;
  items: SharedCredential[];
  agents: { id: string; name: string }[];
  selected: string | null;
  stale: readonly unknown[];
  adding: boolean;
  onAdd: () => void;
  onCancel: () => void;
  onSelected: (id: string | null) => void;
  kind: "api_key" | "variable";
}) {
  return (
    <div className="space-y-3">
      {items.length ? (
        <SettingsGroup title={title} as="ul">
          {items.map((item) => (
            <li key={item.id} className="px-4 py-3">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-4 text-start"
                aria-expanded={selected === item.id}
                onClick={() => onSelected(selected === item.id ? null : item.id)}
              >
                <span>{item.title || item.name}</span>
                <span className="text-body-sm text-muted-foreground">
                  {item.auth.type === "command"
                    ? `$${commandVariableName(item.name)}`
                    : item.origin.replace(/^https:\/\//, "")}
                </span>
              </button>
              {selected === item.id && (
                <CredentialActions item={item} agents={agents} stale={stale} />
              )}
            </li>
          ))}
        </SettingsGroup>
      ) : null}
      {adding ? (
        <CredentialForm kind={kind} stale={stale} onDone={onCancel} />
      ) : (
        <Button variant="secondary" onClick={onAdd}>
          {addLabel}
        </Button>
      )}
    </div>
  );
}

function CredentialForm({
  kind,
  item,
  stale,
  onDone,
}: {
  kind: "api_key" | "variable";
  item?: SharedCredential;
  stale: readonly unknown[];
  onDone: () => void;
}) {
  const { t } = useLingui();
  const id = useId();
  const [authType, setAuthType] = useState<"bearer" | "header" | "basic">(
    item?.auth.type === "header" || item?.auth.type === "basic" ? item.auth.type : "bearer",
  );
  const save = useSave({
    save: (form: FormData, rpc) => {
      const name = item?.name ?? String(form.get("name") ?? "");
      const value = String(form.get("value") ?? "");
      if (kind === "variable") {
        return rpc.organizations.vault.putCredential({
          credentialId: item?.id,
          destination: { name, origin: "", auth: { type: "command" } },
          ...(value ? { value } : {}),
        });
      }
      const origin = String(form.get("origin") ?? "");
      const auth =
        authType === "header"
          ? { type: "header" as const, name: String(form.get("header") ?? "") }
          : authType === "basic"
            ? { type: "basic" as const, username: String(form.get("username") ?? "") }
            : { type: "bearer" as const };
      return rpc.organizations.vault.putCredential({
        credentialId: item?.id,
        destination: { name, origin, auth },
        ...(value ? { value } : {}),
      });
    },
    stale: [stale],
    onSaved: onDone,
    failed: t`Something went wrong. Try again.`,
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.run(new FormData(event.currentTarget));
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>
            {kind === "variable" ? <Trans>Variable name</Trans> : <Trans>Name</Trans>}
          </FieldLabel>
          <Input
            id={`${id}-name`}
            name="name"
            defaultValue={item?.name}
            maxLength={64}
            required
            readOnly={Boolean(item)}
          />
        </Field>
        {kind === "api_key" && (
          <>
            <Field>
              <FieldLabel htmlFor={`${id}-site`}>
                <Trans>Site</Trans>
              </FieldLabel>
              <Input
                id={`${id}-site`}
                name="origin"
                type="url"
                defaultValue={item?.origin}
                maxLength={2048}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-auth`}>
                <Trans>How it's sent</Trans>
              </FieldLabel>
              <OptionSelect
                id={`${id}-auth`}
                value={authType}
                onValueChange={setAuthType}
                options={[
                  { value: "bearer", label: t`Bearer token` },
                  { value: "header", label: t`Header` },
                  { value: "basic", label: t`Username and password` },
                ]}
              />
            </Field>
            {authType === "header" && (
              <Field>
                <FieldLabel htmlFor={`${id}-header`}>
                  <Trans>Header name</Trans>
                </FieldLabel>
                <Input
                  id={`${id}-header`}
                  name="header"
                  defaultValue={item?.auth.type === "header" ? item.auth.name : undefined}
                  required
                />
              </Field>
            )}
            {authType === "basic" && (
              <Field>
                <FieldLabel htmlFor={`${id}-username`}>
                  <Trans>Username</Trans>
                </FieldLabel>
                <Input
                  id={`${id}-username`}
                  name="username"
                  defaultValue={item?.auth.type === "basic" ? item.auth.username : undefined}
                  required
                />
              </Field>
            )}
          </>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-value`}>
            <Trans>Value</Trans>
          </FieldLabel>
          <Input
            id={`${id}-value`}
            name="value"
            type="password"
            autoComplete="new-password"
            {...passwordManagerIgnore}
            spellCheck={false}
            required={!item}
            placeholder={item ? t`Leave empty to keep the saved value` : undefined}
          />
        </Field>
        <FormActions>
          <Button variant="ghost" disabled={save.pending} onClick={onDone}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type="submit" disabled={save.pending}>
            <Trans>Save</Trans>
          </Button>
        </FormActions>
      </FieldGroup>
    </form>
  );
}

function CredentialActions({
  item,
  agents,
  stale,
}: {
  item: SharedCredential;
  agents: { id: string; name: string }[];
  stale: readonly unknown[];
}) {
  const { t } = useLingui();
  const [editing, setEditing] = useState<"edit" | "access" | "remove" | null>(null);
  const [policy, setPolicy] = useState(item.policy);
  const [allBots, setAllBots] = useState(item.allBots);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const save = useSave({
    save: async (action: NonNullable<typeof editing>, rpc) => {
      if (action === "remove")
        return rpc.organizations.vault.removeCredential({ credentialId: item.id });
      const data = new FormData(form.current ?? undefined);
      return rpc.organizations.vault.putCredential({
        credentialId: item.id,
        destination: {
          name: item.name,
          origin: item.origin,
          auth: item.auth,
        },
        policy,
        allBots,
        botIds: allBots ? [] : data.getAll("agent").map(String),
      });
    },
    stale: [stale],
    onSaved: () => setEditing(null),
    failed: t`Something went wrong. Try again.`,
  });
  if (editing === "edit") {
    return (
      <div className="mt-3">
        <CredentialForm
          kind={item.auth.type === "command" ? "variable" : "api_key"}
          item={item}
          stale={stale}
          onDone={() => setEditing(null)}
        />
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-3">
      {editing ? (
        <form
          ref={form}
          onSubmit={(event) => {
            event.preventDefault();
            save.run(editing);
          }}
        >
          <FieldGroup>
            {editing === "access" && (
              <>
                <Field>
                  <FieldLabel htmlFor={`${id}-policy`}>
                    <Trans>Access</Trans>
                  </FieldLabel>
                  <OptionSelect
                    id={`${id}-policy`}
                    value={policy}
                    onValueChange={setPolicy}
                    options={[
                      { value: "allow", label: t`Allow` },
                      { value: "off", label: t`Block` },
                    ]}
                  />
                </Field>
                <Field orientation="horizontal">
                  <Checkbox
                    id={`${id}-all`}
                    checked={allBots}
                    onCheckedChange={(checked) => setAllBots(checked === true)}
                  />
                  <FieldLabel htmlFor={`${id}-all`}>
                    <Trans>Every agent</Trans>
                  </FieldLabel>
                </Field>
                {!allBots &&
                  agents.map((agent) => (
                    <Field key={agent.id} orientation="horizontal">
                      <Checkbox
                        id={`${id}-agent-${agent.id}`}
                        name="agent"
                        value={agent.id}
                        defaultChecked={item.botIds.includes(agent.id)}
                      />
                      <FieldLabel htmlFor={`${id}-agent-${agent.id}`}>{agent.name}</FieldLabel>
                    </Field>
                  ))}
              </>
            )}
            {editing === "remove" && (
              <p>
                <Trans>Delete this shared credential?</Trans>
              </p>
            )}
            <FormActions>
              <Button variant="ghost" disabled={save.pending} onClick={() => setEditing(null)}>
                <Trans>Cancel</Trans>
              </Button>
              <Button
                type="submit"
                disabled={save.pending}
                variant={editing === "remove" ? "destructive" : "default"}
              >
                {editing === "remove" ? <Trans>Delete</Trans> : <Trans>Save access</Trans>}
              </Button>
            </FormActions>
          </FieldGroup>
        </form>
      ) : (
        <FormActions
          destructive={
            <Button variant="ghost" onClick={() => setEditing("remove")}>
              <Trans>Delete</Trans>
            </Button>
          }
        >
          <Button variant="ghost" onClick={() => setEditing("access")}>
            <Trans>Manage access</Trans>
          </Button>
          <Button variant="secondary" onClick={() => setEditing("edit")}>
            <Trans>Edit</Trans>
          </Button>
        </FormActions>
      )}
    </div>
  );
}
