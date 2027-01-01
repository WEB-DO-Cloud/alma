import { describe, expect, it } from "vitest";
import { whatsappBusinessSenderThreadId } from "./direct-intake.js";

describe("WhatsApp Business sender threads", () => {
  it("gives each sender identity its own stable thread id", () => {
    const a = whatsappBusinessSenderThreadId("cmycj75pe000z02qdc1adtxl1");
    const b = whatsappBusinessSenderThreadId("cmyczanwx001u02qdgppb88hg");
    expect(a).toBe("wabusiness-cmycj75pe000z02qdc1adtxl1");
    expect(a).not.toBe(b);
    expect(whatsappBusinessSenderThreadId("cmycj75pe000z02qdc1adtxl1")).toBe(a);
  });

  it("never reuses the bot owner's chat thread id", () => {
    expect(whatsappBusinessSenderThreadId("identity1")).not.toBe("cmy1hlq3003pv02rxdik3x628");
  });
});
