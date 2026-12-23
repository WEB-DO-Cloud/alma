import { existsSync, readFileSync } from "node:fs";
import { formatSkillsCatalogInstruction, parseSkillMd } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { userTurnInstructions } from "../runs/assembly/run-instructions.prompt.js";
import { BUILTIN_AGENT_SKILLS, RAKAZO_DOCS_URLS } from "./builtin-skills.prompt.js";
import { builtinAgentSkillRecords } from "./skill-tools.js";

const repoFile = (path: string) => new URL(`../../../../${path}`, import.meta.url);
const publishedSlugs = [
  ...readFileSync(repoFile("apps/www/src/docs.ts"), "utf8").matchAll(/slug: "([\w-]+)"/g),
].map((match) => match[1]);
const CHANGELOG_URL = "https://alma.invalid/changelog.md";

describe("ALMA skill", () => {
  it("links only to published docs pages", () => {
    const skill = BUILTIN_AGENT_SKILLS.find((s) => s.name === "ALMA")!;
    const urls = [...skill.content.matchAll(/https?:\/\/\S+/g)].map((match) => match[0]);
    expect(urls).toEqual(RAKAZO_DOCS_URLS);
    for (const url of urls.filter((url) => url !== CHANGELOG_URL)) {
      const slug =
        url === "https://alma.invalid/docs.md"
          ? publishedSlugs[0]
          : /^https:\/\/alma\.invalid\/docs\/([\w-]+)\.md$/.exec(url)?.[1];
      expect(publishedSlugs, url).toContain(slug);
      expect(existsSync(repoFile(`docs/${slug}.md`)), url).toBe(true);
    }
  });

  it("links the release notes the site serves from the repository's changelog", () => {
    expect(RAKAZO_DOCS_URLS).toContain(CHANGELOG_URL);
    // The route must serve the repository's own changelog, not a copy of it.
    expect(readFileSync(repoFile("apps/www/src/pages/changelog.md.ts"), "utf8")).toContain(
      'getCollection("changelog")',
    );
    // The collection reads the repository's own changelog, so there is no second copy.
    expect(readFileSync(repoFile("apps/www/src/content.config.ts"), "utf8")).toContain(
      'new URL("../../../CHANGELOG.md", import.meta.url)',
    );
  });
});

describe("seo-aeo-geo-audit skill", () => {
  const skillMd = readFileSync(new URL("./seo-aeo-geo-audit.SKILL.md", import.meta.url), "utf8");
  const skill = BUILTIN_AGENT_SKILLS.find((entry) => entry.name === "seo-aeo-geo-audit");

  it("registers the verbatim SKILL.md as a built-in skill", () => {
    expect(skill).toBeDefined();
    expect(skill!.content).toBe(skillMd);
    expect(parseSkillMd(skill!.content)).toMatchObject({
      name: "seo-aeo-geo-audit",
      description: skill!.description,
    });
    expect(skill!.content).toContain("## 5. Scoring model");
    expect(skill!.content).toContain("**Overall** = 50% SEO + 25% AEO + 25% GEO");
    expect(skill!.content).toContain("## 9. Final checklist before delivery");
    expect(skill!.content).not.toMatch(/rakazo/i);
    expect(skill!.description).not.toMatch(/rakazo/i);
  });

  it("lists the skill in the catalog with SEO, AEO and GEO audit matching text", () => {
    const records = builtinAgentSkillRecords();
    const catalog = formatSkillsCatalogInstruction(records);
    expect(catalog).toContain("- seo-aeo-geo-audit:");
    expect(catalog).toContain("search (SEO)");
    expect(catalog).toContain("(AEO)");
    expect(catalog).toContain("(GEO)");
    expect(catalog).toContain("audit, re-audit or compare");
    expect(skill!.description).toMatch(/SEO/);
    expect(skill!.description).toMatch(/AEO/);
    expect(skill!.description).toMatch(/GEO/);
  });

  it("tells the bot to read the skill for SEO, AEO and GEO audit requests", () => {
    const catalog = formatSkillsCatalogInstruction(builtinAgentSkillRecords());
    const instructions = userTurnInstructions({
      botInstructions: "Bot instructions",
      groupContext: undefined,
      messagingContext: undefined,
      hasHistoricalContext: false,
      computerInstruction: "You have a persistent computer.",
      pageBrowserAllowed: false,
      workspaceInstruction: "Workspace",
      agentEnvironmentInstruction: undefined,
      botDirectory: undefined,
      pluginLine: undefined,
      agentSkillsLine: catalog,
      taughtSkillsLine: undefined,
      replyGuidance: "Reply guidance",
    });
    const text = instructions.filter(Boolean).join("\n");
    expect(text).toContain("seo-aeo-geo-audit");
    expect(text).toContain("SEO, AEO or GEO audit report");
    expect(text).toContain("website search visibility or AI search visibility audit");
    expect(text).not.toMatch(/rakazo/i);
  });
});
