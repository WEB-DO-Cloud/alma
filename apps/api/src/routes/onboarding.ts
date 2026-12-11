import { ORPCError } from "@orpc/server";
import { loadSupportChatwootConfig, supportBotActive } from "@rakazo/adapters";
import type { Actor, Bot } from "@rakazo/contracts";
import {
  signupSurveyAnalyticsText,
  signupSurveyAsksTeamSize,
  signupSurveyPersonProperties,
} from "@rakazo/contracts";
import { assertThreadVisible, ensureSupportBot } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { ensureFirstBot } from "../account/first-bot.js";
import {
  chooseFocus,
  dismissFocus,
  markAppConnected,
  promptFocus,
  startOnboarding,
} from "../account/onboarding.js";
import { getOnboardingChecklist } from "../account/onboarding-checklist.js";
import { almaOnboarding } from "../alma-onboarding.js";
import { enqueueBotIntroRun } from "./bots.js";
import type { RouterContext } from "./context.js";

export function onboardingRoutes(ctx: RouterContext) {
  const { deps, onboardingDeps, repos, authed } = ctx;
  const alma = almaOnboarding({ prisma: deps.prisma });
  const firstBotDeps = {
    prisma: deps.prisma,
    createBot: repos.createBot,
    introduce: (actor: Actor, bot: Bot) => enqueueBotIntroRun(deps, actor, bot),
    promptFocus: (actor: Actor, botId: string) => promptFocus(onboardingDeps, actor, botId),
  };
  return {
    onboarding: {
      signupSurvey: authed.onboarding.signupSurvey.handler(async ({ context, input }) => {
        const answers = {
          reason: input.reason || null,
          use: input.use ?? null,
          teamSize: signupSurveyAsksTeamSize(input.use) ? (input.teamSize ?? null) : null,
          source: input.source || null,
        };
        const saved = await deps.prisma.signupSurvey.upsert({
          where: { userId: context.actor.userId },
          create: { userId: context.actor.userId, ...answers },
          update: answers,
        });
        if (deps.billing) {
          const text = signupSurveyAnalyticsText(answers);
          deps.analytics?.capture(
            context.actor.userId,
            {
              name: "signup_survey_answered",
              skipped: Object.values(answers).every((answer) => answer === null),
              ...(answers.use ? { use: answers.use } : {}),
              ...(answers.teamSize ? { teamSize: answers.teamSize } : {}),
              ...text,
            },
            // The first save's time keeps a resubmission a duplicate of the same event.
            { id: context.actor.userId, at: saved.createdAt },
          );
          const personProperties = signupSurveyPersonProperties(answers);
          if (personProperties) {
            deps.analytics?.setPersonProperties(context.actor.userId, personProperties);
          }
        }
        return { ok: true as const };
      }),
      firstBot: authed.onboarding.firstBot.handler(async ({ context }) => {
        const created = await ensureFirstBot(firstBotDeps, context.actor);
        // Chief is created here, not through bots.create, which is the other place the
        // support bot is ensured. A later open of an existing Chief fills one that is missing.
        if (supportBotActive(loadSupportChatwootConfig(), context.actor.userId)) {
          await ensureSupportBot(deps.prisma, {
            userId: context.actor.userId,
            spaceId: context.actor.spaceId,
          }).catch((error) => {
            getLogger().error("support bot ensure", error);
          });
        }
        return created;
      }),
      start: authed.onboarding.start.handler(async ({ context, input }) => ({
        ok: true as const,
        ...(await startOnboarding(onboardingDeps, context.actor, input.botId)),
      })),
      promptFocus: authed.onboarding.promptFocus.handler(async ({ context, input }) => {
        await promptFocus(onboardingDeps, context.actor, input.botId);
        return { ok: true as const };
      }),
      choose: authed.onboarding.choose.handler(async ({ context, input }) => {
        const claimed = await chooseFocus(
          onboardingDeps,
          context.actor,
          input.botId,
          input.optionId,
        );
        if (claimed) {
          deps.analytics?.capture(context.actor.userId, {
            name: "onboarding_opener_answered",
            opener: "focus_choice",
            method: "option",
            optionId: input.optionId,
          });
        }
        return { ok: true as const };
      }),
      dismissFocus: authed.onboarding.dismissFocus.handler(async ({ context, input }) => {
        const claimed = await dismissFocus(onboardingDeps, context.actor, input.botId);
        if (claimed) {
          deps.analytics?.capture(context.actor.userId, {
            name: "onboarding_opener_answered",
            opener: "focus_choice",
            method: "dismissed",
          });
        }
        return { ok: true as const };
      }),
      sector: authed.onboarding.sector.handler(async ({ context, input }) =>
        alma.sector(context.actor, input),
      ),
      checklist: authed.onboarding.checklist.handler(({ context }) =>
        getOnboardingChecklist(
          {
            prisma: deps.prisma,
            billingEnabled: Boolean(deps.billing),
            analytics: deps.analytics,
          },
          context.actor,
        ),
      ),
      almaChecklist: authed.onboarding.almaChecklist.handler(async ({ context }) =>
        alma.checklist(context.actor),
      ),
      checklistDismiss: authed.onboarding.checklistDismiss.handler(async ({ context }) =>
        alma.checklistDismiss(context.actor),
      ),
      checklistReopen: authed.onboarding.checklistReopen.handler(async ({ context }) =>
        alma.checklistReopen(context.actor),
      ),
      event: authed.onboarding.event.handler(async ({ context }) => alma.event(context.actor)),
      appConnected: authed.onboarding.appConnected.handler(async ({ context, input }) => {
        if (input.threadId) await assertThreadVisible(deps.prisma, context.actor, input.threadId);
        await markAppConnected(
          onboardingDeps,
          context.actor,
          input.botId,
          input.provider,
          input.connectorId,
          input.threadId,
          input.messageId,
          input.organizationConnectionId,
        );
        return { ok: true as const };
      }),
    },
    integrationSetup: {
      get: authed.integrationSetup.get.handler(() => ({
        canConfigure: false,
        needsSetup: false,
        webUrl: new URL("/integrations/setup", deps.env.webOrigin).toString(),
        providers: [],
      })),
      save: authed.integrationSetup.save.handler(() => {
        throw new ORPCError("FORBIDDEN");
      }),
    },
  };
}
