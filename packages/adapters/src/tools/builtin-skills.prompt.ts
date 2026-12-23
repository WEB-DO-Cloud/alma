import { buildSkillMd, parseSkillMd } from "@rakazo/core";
import { DOMINICAN_AGENT_SKILLS } from "../dominican/dominican-skills.prompt.js";
import { SEO_AEO_GEO_AUDIT_SKILL_MD } from "./seo-aeo-geo-audit.prompt.js";

const RAKAZO_DOCS: ReadonlyArray<readonly [topics: string, url: string]> = [
  ["Getting started, first bot, what ALMA does", "https://alma.invalid/docs.md"],
  [
    "Creating bots, chatting, bot settings, sidebar, search",
    "https://alma.invalid/docs/bots-and-chats.md",
  ],
  [
    "Importing an OpenClaw, Hermes, Grok Bot or ChatGPT agent",
    "https://alma.invalid/docs/import-an-agent.md",
  ],
  [
    "Connecting apps and integrations (Gmail, GitHub, MCP tools)",
    "https://alma.invalid/docs/integrations.md",
  ],
  ["Slack, Telegram, WhatsApp and other chat apps", "https://alma.invalid/docs/messaging-apps.md"],
  ["Routines, schedules and triggers", "https://alma.invalid/docs/routines.md"],
  ["The bot's computer, files, using your own computer", "https://alma.invalid/docs/computer.md"],
  ["Memory", "https://alma.invalid/docs/memory.md"],
  ["Skills", "https://alma.invalid/docs/skills.md"],
  ["Approvals, Allow and Block lists", "https://alma.invalid/docs/approvals.md"],
  ["Group chats, bots working together, subagents", "https://alma.invalid/docs/groups.md"],
  ["Voice, calls, spoken replies", "https://alma.invalid/docs/voice-and-calls.md"],
  ["Models, providers, API keys, fallbacks, usage", "https://alma.invalid/docs/models.md"],
  ["Spaces", "https://alma.invalid/docs/spaces.md"],
  ["Saved credentials and website logins", "https://alma.invalid/docs/bot-secrets.md"],
  [
    "Account, preferences, data export, credits, plans, billing",
    "https://alma.invalid/docs/account.md",
  ],
  ["Desktop app", "https://alma.invalid/docs/desktop-app.md"],
  ["Mobile app", "https://alma.invalid/docs/mobile-app.md"],
  ["Bots that create and manage bots", "https://alma.invalid/docs/fleet-management.md"],
  ["Building a plugin", "https://alma.invalid/docs/build-a-plugin.md"],
  [
    "Self-hosted computer providers and dev sandboxes",
    "https://alma.invalid/docs/self-host-sandbox-providers.md",
  ],
  ["Self-hosting", "https://alma.invalid/docs/self-host.md"],
  ["Self-hosted server configuration", "https://alma.invalid/docs/self-host-configuration.md"],
  ["Release notes, what changed in each version", "https://alma.invalid/changelog.md"],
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
    description: "What ALMA is and how to use it: chat apps, computers, billing, hosting",
    body: `Answer questions about ALMA itself from its docs. Fetch the matching page with web_fetch before answering, then answer briefly in your own words and link the page. If fetching fails or is unavailable, use only this index and currentRun and link the page. Never invent menus, buttons, or steps the page doesn't show. Account-specific facts (credit balance, plan, usage) aren't in the docs: point to the screen that shows them.

${RAKAZO_DOCS.map(([topics, url]) => `- ${topics}: ${url}`).join("\n")}

Check currentRun and find_tool. Verify menus before suggesting them. Supported providers may be unconfigured. A working computer can lack dev sandboxes.

In the release notes, entries under Unreleased are not in a release yet, and a self-hosted server may run an older release than the newest one listed.

ALMA is open source; its code is at github.com/WEB-DO-Cloud/alma.`,
  },
];

const seoAeoGeoAudit = parseSkillMd(SEO_AEO_GEO_AUDIT_SKILL_MD);
if ("error" in seoAeoGeoAudit) {
  throw new Error(`seo-aeo-geo-audit SKILL.md is invalid: ${seoAeoGeoAudit.error}`);
}

export const BUILTIN_AGENT_SKILLS: Array<{
  name: string;
  description: string;
  content: string;
}> = [
  ...SKILLS.map(({ name, description, body }) => ({
    name,
    description,
    content: buildSkillMd({ name, description, body }),
  })),
  {
    name: seoAeoGeoAudit.name,
    description: seoAeoGeoAudit.description,
    content: SEO_AEO_GEO_AUDIT_SKILL_MD,
  },
  ...DOMINICAN_AGENT_SKILLS,
];
