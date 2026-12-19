import type { SignupSurvey as SignupSurveyAnswers } from "@rakazo/contracts";
import { ALMA_WORK_SECTORS, almaLanguage, almaText } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { RpcClient } from "../../lib/query/rpc";

export function almaSectorOptions(locale: string) {
  const language = almaLanguage(locale);
  return ALMA_WORK_SECTORS.map((sector) => ({
    value: sector.id as string,
    label: almaText(sector.label, language),
  }));
}

function sectorChoice(use: SignupSurveyAnswers["use"], sector: string | null) {
  if (use === "personal") return { use: "personal" as const };
  if ((use === "work" || use === "both") && sector) return { use: "work" as const, sector };
  return { use: "skip" as const };
}

export async function saveAlmaSignupSurvey(
  rpc: RpcClient,
  answers: SignupSurveyAnswers,
  sector: string | null,
) {
  const saved = await bestEffort("save signup survey", rpc.onboarding.signupSurvey(answers));
  if (saved) {
    await bestEffort(
      "save sector choice",
      rpc.onboarding.sector(sectorChoice(answers.use, sector)),
    );
  }
  return saved;
}
