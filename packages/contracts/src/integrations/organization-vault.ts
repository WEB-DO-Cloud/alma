import { oc } from "@orpc/contract";
import * as z from "zod";
import {
  BOT_SECRET_VALUE_MAX_LENGTH,
  BotSecretAuth,
  BotSecretName,
  VaultItemNote,
  VaultItemTitle,
} from "../bots/bot-secrets.js";
import { Id } from "../ids.js";
import { tryParseUrl } from "../text/try-parse-url.js";
import { otherSiteOrigin } from "./vault-items.js";

const signInPage = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (site) => {
      const url = tryParseUrl(site);
      return Boolean(url && url.protocol === "https:" && !url.port);
    },
    { message: "Protected sign-in requires an HTTPS site on port 443" },
  );

export const OrganizationLoginOrigin = signInPage.transform((site, ctx) => {
  const origin = otherSiteOrigin(site);
  if (origin) return origin;
  ctx.addIssue({ code: "custom", message: "Enter an HTTPS site without credentials" });
  return z.NEVER;
});

const loginName = z.string().trim().min(1).max(100);
const botIds = z.array(Id).max(100);
const loginId = z.object({ loginId: Id });
const login = z.object({
  id: Id,
  origin: z.string(),
  name: loginName,
  botIds,
  hasSession: z.boolean(),
});
const controlName = z.string().trim().min(1).max(300);
const sharedAuth = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bearer") }),
  BotSecretAuth.options[1],
  BotSecretAuth.options[2],
  z.object({ type: z.literal("command") }),
]);
const credentialSchema = z.object({
  id: Id,
  name: BotSecretName,
  title: z.string(),
  note: z.string(),
  origin: z.string(),
  auth: sharedAuth,
  policy: z.enum(["allow", "off"]),
  allBots: z.boolean(),
  botIds,
});
export type OrganizationVaultCredential = z.infer<typeof credentialSchema>;
const credentialId = z.object({ credentialId: Id });
export const OrganizationVaultCredentialPut = z
  .object({
    credentialId: Id.optional(),
    destination: z
      .object({
        name: BotSecretName,
        origin: z.string().max(2048).default(""),
        auth: sharedAuth,
      })
      .superRefine((destination, ctx) => {
        if (destination.auth.type === "command") {
          if (destination.origin !== "") {
            ctx.addIssue({
              code: "custom",
              path: ["origin"],
              message: "A command variable has no site; leave origin empty",
            });
          }
          return;
        }
        if (destination.origin.length === 0) {
          ctx.addIssue({ code: "custom", path: ["origin"], message: "A site is required" });
        }
      }),
    value: z.string().min(1).max(BOT_SECRET_VALUE_MAX_LENGTH).optional(),
    title: VaultItemTitle.optional(),
    note: VaultItemNote.optional(),
    policy: z.enum(["allow", "off"]).optional(),
    allBots: z.boolean().optional(),
    botIds: botIds.optional(),
  })
  .strict();
export type OrganizationVaultCredentialPut = z.infer<typeof OrganizationVaultCredentialPut>;
/** Validates without expanding the Zod AST into AppContract. */
const credential = z.custom<OrganizationVaultCredential>(
  (value) => credentialSchema.safeParse(value).success,
);
const credentialPut = z.custom<OrganizationVaultCredentialPut>(
  (value) => OrganizationVaultCredentialPut.safeParse(value).success,
);
export const organizationVaultRpc = {
  settings: oc.output(
    z.object({
      signInAvailable: z.boolean(),
      agents: z.array(z.object({ id: Id, name: z.string() })),
      logins: z.array(login),
      credentials: z.array(credential),
    }),
  ),
  signIn: oc
    .input(
      loginId
        .extend({
          url: signInPage,
          usernameLabel: controlName,
          username: z.string().min(1).max(4096),
          passwordLabel: controlName,
          password: z.string().min(1).max(4096),
          submitLabel: controlName,
          successHeading: controlName,
        })
        .strict(),
    )
    .output(login),
  revokeSession: oc.input(loginId).output(login),
  list: oc.output(z.array(login)),
  create: oc
    .input(z.object({ origin: OrganizationLoginOrigin, name: loginName, botIds }))
    .output(login),
  setAgents: oc.input(loginId.extend({ botIds, expectedBotIds: botIds.optional() })).output(login),
  remove: oc.input(loginId).output(z.object({ ok: z.literal(true) })),
  putCredential: oc.input(credentialPut).output(credential),
  removeCredential: oc.input(credentialId).output(z.object({ ok: z.literal(true) })),
};
