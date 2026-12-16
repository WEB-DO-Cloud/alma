import { buildSkillMd, parseSkillMd } from "@rakazo/core";
import { EMBEDDED_BUILTIN_SKILLS } from "../builtin-skill-assets.js";

const HELP_DOCS_ORIGIN = "https://app.alma.com.do";
const RAKAZO_DOCS: ReadonlyArray<readonly [topics: string, url: string]> = [
  ["Getting started, first bot, what ALMA does", `${HELP_DOCS_ORIGIN}/docs.md`],
  [
    "Creating bots, chatting, bot settings, sidebar, search",
    `${HELP_DOCS_ORIGIN}/docs/bots-and-chats.md`,
  ],
  [
    "Importing an OpenClaw, Hermes, Grok Bot or ChatGPT agent",
    `${HELP_DOCS_ORIGIN}/docs/import-an-agent.md`,
  ],
  [
    "Connecting apps and integrations (Gmail, GitHub, MCP tools)",
    `${HELP_DOCS_ORIGIN}/docs/integrations.md`,
  ],
  ["Slack, Telegram, WhatsApp and other chat apps", `${HELP_DOCS_ORIGIN}/docs/messaging-apps.md`],
  ["Routines, schedules and triggers", `${HELP_DOCS_ORIGIN}/docs/routines.md`],
  ["The bot's computer, files, using your own computer", `${HELP_DOCS_ORIGIN}/docs/computer.md`],
  ["Memory", `${HELP_DOCS_ORIGIN}/docs/memory.md`],
  ["Skills", `${HELP_DOCS_ORIGIN}/docs/skills.md`],
  ["Approvals, Allow and Block lists", `${HELP_DOCS_ORIGIN}/docs/approvals.md`],
  ["Group chats, bots working together, subagents", `${HELP_DOCS_ORIGIN}/docs/groups.md`],
  ["Voice, calls, spoken replies", `${HELP_DOCS_ORIGIN}/docs/voice-and-calls.md`],
  ["Models, providers, API keys, fallbacks, usage", `${HELP_DOCS_ORIGIN}/docs/models.md`],
  ["Spaces", `${HELP_DOCS_ORIGIN}/docs/spaces.md`],
  ["Saved credentials and website logins", `${HELP_DOCS_ORIGIN}/docs/bot-secrets.md`],
  [
    "Account, preferences, data export, credits, plans, billing",
    `${HELP_DOCS_ORIGIN}/docs/account.md`,
  ],
  ["Desktop app", `${HELP_DOCS_ORIGIN}/docs/desktop-app.md`],
  ["Mobile app", `${HELP_DOCS_ORIGIN}/docs/mobile-app.md`],
  ["Bots that create and manage bots", `${HELP_DOCS_ORIGIN}/docs/fleet-management.md`],
  ["Building a plugin", `${HELP_DOCS_ORIGIN}/docs/build-a-plugin.md`],
  ["Self-hosting", `${HELP_DOCS_ORIGIN}/docs/self-host.md`],
  ["Self-hosted server configuration", `${HELP_DOCS_ORIGIN}/docs/self-host-configuration.md`],
  ["Release notes, what changed in each version", `${HELP_DOCS_ORIGIN}/changelog.md`],
  [
    "Self-hosted computer providers and dev sandboxes",
    `${HELP_DOCS_ORIGIN}/docs/self-host-sandbox-providers.md`,
  ],
];

/** Fixed URLs, so fetching one can't carry anything out of a run. */
export const RAKAZO_DOCS_URLS = RAKAZO_DOCS.map(([, url]) => url);

/**
 * Built-in Agent Skills (SKILL.md recipes) available to every user.
 * Only generic how-tos; no account-specific content.
 * Descriptions show in the / picker (truncated at 72) and inject every turn in the skills catalog.
 */
const SKILLS: Array<{ name: string; description: string; body: string }> = [
  {
    name: "Grill Me",
    description: "Interview me relentlessly about a plan or design until we align.",
    body: `Interview the user relentlessly about every aspect of their plan or design until you reach a shared understanding. Walk down each branch of the decision tree, resolving dependencies between decisions one by one. For each question, provide your recommended answer.

Ask one question at a time.

If a question can be answered by exploring the codebase or available context, explore it instead of asking.`,
  },
  {
    name: "ALMA",
    description: "How to use or set up ALMA: chat apps, your computer, billing, hosting",
    body: `Answer questions about ALMA itself from its docs. Fetch the matching page with web_fetch before answering, then answer briefly in your own words and link the page. If fetching fails or is unavailable, use only this index and currentRun and link the page. Never invent menus, buttons, or steps the page doesn't show. Account-specific facts (credit balance, plan, usage) aren't in the docs: point to the screen that shows them.

${RAKAZO_DOCS.map(([topics, url]) => `- ${topics}: ${url}`).join("\n")}

Check currentRun and find_tool. Verify menus before suggesting them. Supported providers may be unconfigured. A working computer can lack dev sandboxes.

In the release notes, entries under Unreleased are not in a release yet, and a self-hosted server may run an older release than the newest one listed.

ALMA is open source; its code is at github.com/WEB-DO-Cloud/alma.`,
  },
];

/**
 * Published third-party skills. SKILL.md is the upstream original, license
 * frontmatter included. Companion files are inlined in builtin-skill-assets.ts
 * because the API bundle is one file and cannot read them at runtime.
 *
 * hyperframes keeps its references and each frame preset's FRAME.md. scripts/
 * and the preset HTML, showcases, and fonts are omitted: scripts are programs,
 * and the HTML and fonts exceed the companion limits (40 files, 100KB each,
 * 400KB). A project still gets those from `npx hyperframes init`.
 *
 * hyperframes-cli links such as `../hyperframes/references/...` stay as
 * published. skill_read resolves them to this hyperframes skill.
 * Telemetry beacons were removed from the HyperFrames text; NOTICE records
 * each edit.
 */
const IMPORTED_SKILL_NAMES = ["frontend-design", "hyperframes", "hyperframes-cli"] as const;

function importedBuiltinSkill(name: (typeof IMPORTED_SKILL_NAMES)[number]) {
  const embedded = EMBEDDED_BUILTIN_SKILLS[name];
  if (!embedded) throw new Error(`Missing built-in skill ${name}.`);
  const parsed = parseSkillMd(embedded.content);
  if ("error" in parsed) throw new Error(`${name}: ${parsed.error}`);
  if (parsed.name !== name) throw new Error(`${name} SKILL.md is named ${parsed.name}.`);
  return {
    name: parsed.name,
    description: parsed.description,
    content: embedded.content,
    files: embedded.files,
  };
}

export const BUILTIN_AGENT_SKILLS: Array<{
  name: string;
  description: string;
  content: string;
  /** Text files beside SKILL.md, keyed by path relative to the skill folder. */
  files?: Readonly<Record<string, string>>;
}> = [
  ...SKILLS.map(({ name, description, body }) => ({
    name,
    description,
    content: buildSkillMd({ name, description, body }),
  })),
  ...IMPORTED_SKILL_NAMES.map((name) => importedBuiltinSkill(name)),
];
