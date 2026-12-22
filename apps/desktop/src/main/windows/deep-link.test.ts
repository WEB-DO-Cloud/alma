import { flush } from "@rakazo/core/test-async";
import { getLogger } from "@rakazo/logging";
import type { BrowserWindow } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractDeepLinkFromArgv,
  extractMcpOAuthLinkFromArgv,
  extractSsoLinkFromArgv,
  navigateWindowToDeepLink,
  parseDeepLink,
  parseMcpOAuthLink,
  parseSsoLink,
  resolveDeepLinkTarget,
} from "./deep-link.js";

describe("parseDeepLink", () => {
  it("opens legacy app links with the same validation", () => {
    expect(parseDeepLink("rakazo://app/bot_1?m=id")).toEqual(
      parseDeepLink("alma://app/bot_1?m=id"),
    );
    expect(parseDeepLink("rakazo://app/extra/path")).toBeNull();
  });
  it("parses valid alma://app/<botId> links with optional query and hash", () => {
    expect(parseDeepLink("alma://app/c000000000000000000000001")).toEqual({
      botId: "c000000000000000000000001",
      search: "",
      hash: "",
    });
    expect(parseDeepLink("alma://app/bot_1-Alpha?m=msg_42&routine=r1#bottom")).toEqual({
      botId: "bot_1-Alpha",
      search: "?m=msg_42&routine=r1",
      hash: "#bottom",
    });
    expect(parseDeepLink("ALMA://APP/BotCase123")).toEqual({
      botId: "BotCase123",
      search: "",
      hash: "",
    });
  });

  it.each([
    ["empty string", ""],
    ["non-rakazo scheme", "https://example.com/app/bot-1"],
    ["javascript scheme", "javascript:alert(1)"],
    ["opaque alma without slashes", "alma:app/bot-1"],
    ["unknown host billing", "alma://billing"],
    ["unknown host sign-in", "alma://sign-in"],
    ["unknown host mcp-oauth", "alma://mcp-oauth?code=123"],
    ["arbitrary origin host", "alma://evil.example/app/bot-1"],
    ["missing bot id", "alma://app"],
    ["empty bot id", "alma://app/"],
    ["trailing slash", "alma://app/bot-1/"],
    ["extra path segments", "alma://app/bot-1/settings"],
    ["protocol-relative path", "alma://app//evil.example"],
    ["dot traversal", "alma://app/.."],
    ["nested dot traversal", "alma://app/bot-1/../billing"],
    ["encoded traversal", "alma://app/..%2Fbilling"],
    ["encoded slash", "alma://app/bot%2Fother"],
    ["backslash in path", "alma://app/bot\\other"],
    ["embedded credentials", "alma://user:pass@app/bot-1"],
    ["embedded user only", "alma://user@app/bot-1"],
    ["explicit port", "alma://app:8443/bot-1"],
    ["reserved route board", "alma://app/board"],
    ["reserved route artifacts", "alma://app/artifacts"],
    ["reserved route group prefix", "alma://app/g"],
    ["reserved route nav link prefix", "alma://app/x"],
    ["reserved route case-insensitive", "alma://app/BOARD"],
    ["control char newline", "alma://app/bot-1\n"],
    ["control char null", "alma://app/bot-1\u0000"],
    ["leading whitespace", " alma://app/bot-1"],
    ["embedded space", "alma://app/bot 1"],
    ["overlong bot id", `alma://app/${"a".repeat(201)}`],
  ])("rejects %s", (_label, input) => {
    expect(parseDeepLink(input)).toBeNull();
  });
});

describe("extractDeepLinkFromArgv", () => {
  it("picks the last valid deep link and ignores invalid rakazo links or flags", () => {
    expect(
      extractDeepLinkFromArgv([
        "/usr/bin/rakazo",
        "alma://app/bot-first",
        "alma://billing",
        "--flag=alma://app/ignored",
        "alma://app/bot-second",
      ]),
    ).toEqual({
      botId: "bot-second",
      search: "",
      hash: "",
    });
  });

  it("returns null when no valid deep link is present", () => {
    expect(
      extractDeepLinkFromArgv(["ALMA.exe", "--headless", "alma://billing", "https://x.test"]),
    ).toBeNull();
  });
});

describe("parseSsoLink", () => {
  it("reads the attempt, the page to open, the provider's refusal and the one-time code", () => {
    expect(
      parseSsoLink(
        "alma://sso?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example%2Fapp&code=code_1",
      ),
    ).toEqual({
      nonce: "6f1c",
      returnTo: "https://rakazo.example/app",
      error: null,
      code: "code_1",
    });
    expect(
      parseSsoLink(
        "ALMA://SSO?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example%2Fsign-in&error=access_denied",
      ),
    ).toEqual({
      nonce: "6f1c",
      returnTo: "https://rakazo.example/sign-in",
      error: "access_denied",
      code: null,
    });
    // A code the server would not have issued is dropped, so the page lands without a session.
    expect(
      parseSsoLink(
        "alma://sso?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example&code=has%20spaces",
      ),
    ).toMatchObject({ code: null });
  });

  it.each([
    ["empty string", ""],
    ["a bot deep link", "alma://app/bot-1"],
    ["no nonce", "alma://sso?returnTo=https%3A%2F%2Frakazo.example"],
    ["no page to open", "alma://sso?nonce=6f1c"],
    [
      "a nonce with other characters",
      "alma://sso?nonce=6f%2Fc&returnTo=https%3A%2F%2Frakazo.example",
    ],
    ["two slashes", "alma://sso//?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example"],
    ["a path under sso", "alma://sso/done?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example"],
    ["a port", "alma://sso:8443?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example"],
    ["credentials", "alma://u:p@sso?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example"],
    ["leading whitespace", " alma://sso?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example"],
  ])("rejects %s", (_label, input) => {
    expect(parseSsoLink(input)).toBeNull();
  });

  it("is not a bot deep link", () => {
    expect(
      parseDeepLink("alma://sso?nonce=6f1c&returnTo=https%3A%2F%2Frakazo.example"),
    ).toBeNull();
  });
});

describe("extractSsoLinkFromArgv", () => {
  it("picks the last valid sign-in return and ignores flags and bot links", () => {
    expect(
      extractSsoLinkFromArgv([
        "ALMA.exe",
        "--flag=alma://sso?nonce=ignored&returnTo=https%3A%2F%2Frakazo.example",
        "alma://app/bot-1",
        "alma://sso?nonce=first&returnTo=https%3A%2F%2Frakazo.example",
        "alma://sso?nonce=&returnTo=https%3A%2F%2Frakazo.example",
      ]),
    ).toEqual({
      nonce: "first",
      returnTo: "https://rakazo.example",
      error: null,
      code: null,
    });
    expect(extractSsoLinkFromArgv(["ALMA.exe", "alma://app/bot-1"])).toBeNull();
  });
});

describe("resolveDeepLinkTarget", () => {
  it("resolves against the configured server origin and never lets the link pick an origin", () => {
    const link = parseDeepLink("alma://app/bot-123?m=msg-9#top");
    expect(link).not.toBeNull();
    expect(resolveDeepLinkTarget(link!, "https://rakazo.example:8443/some/old/path")).toBe(
      "https://rakazo.example:8443/app/bot-123?m=msg-9#top",
    );
    expect(resolveDeepLinkTarget(link!, "http://127.0.0.1:45173")).toBe(
      "http://127.0.0.1:45173/app/bot-123?m=msg-9#top",
    );
  });

  it("returns null when no valid http(s) target server is configured", () => {
    const link = parseDeepLink("alma://app/bot-123")!;
    expect(resolveDeepLinkTarget(link, null)).toBeNull();
    expect(resolveDeepLinkTarget(link, "")).toBeNull();
    expect(resolveDeepLinkTarget(link, "not-a-url")).toBeNull();
    expect(resolveDeepLinkTarget(link, "file:///tmp/index.html")).toBeNull();
    expect(resolveDeepLinkTarget(link, "data:text/html,hi")).toBeNull();
  });
});

describe("navigateWindowToDeepLink", () => {
  function fakeWindow(currentUrl = "https://rakazo.example/app/other") {
    const loadURL = vi.fn(() => Promise.resolve());
    return {
      isDestroyed: vi.fn(() => false),
      webContents: {
        getURL: vi.fn(() => currentUrl),
        isLoadingMainFrame: vi.fn(() => false),
        loadURL,
      },
    } as unknown as BrowserWindow & {
      webContents: {
        isLoadingMainFrame: ReturnType<typeof vi.fn>;
        loadURL: ReturnType<typeof vi.fn>;
      };
    };
  }

  it("loads the resolved in-app URL on the existing window", () => {
    const win = fakeWindow("https://rakazo.example/app/other");
    const link = parseDeepLink("alma://app/bot-42")!;
    expect(navigateWindowToDeepLink(win, link, "https://rakazo.example")).toBe(true);
    expect(win.webContents.loadURL).toHaveBeenCalledWith("https://rakazo.example/app/bot-42");
  });

  it("skips reloading when the window is already on the exact target URL", () => {
    const win = fakeWindow("https://rakazo.example/app/bot-42");
    const link = parseDeepLink("alma://app/bot-42")!;
    expect(navigateWindowToDeepLink(win, link, "https://rakazo.example")).toBe(true);
    expect(win.webContents.loadURL).not.toHaveBeenCalled();
  });

  it("loads the latest target when a navigation is already in progress", () => {
    const win = fakeWindow("https://rakazo.example/app/bot-42");
    win.webContents.isLoadingMainFrame.mockReturnValue(true);
    const link = parseDeepLink("alma://app/bot-42")!;
    expect(navigateWindowToDeepLink(win, link, "https://rakazo.example")).toBe(true);
    expect(win.webContents.loadURL).toHaveBeenCalledWith("https://rakazo.example/app/bot-42");
  });

  it("returns false when the window is destroyed or no target server is set", () => {
    const destroyed = fakeWindow();
    (destroyed.isDestroyed as ReturnType<typeof vi.fn>).mockReturnValue(true);
    const link = parseDeepLink("alma://app/bot-42")!;
    expect(navigateWindowToDeepLink(destroyed, link, "https://rakazo.example")).toBe(false);
    expect(destroyed.webContents.loadURL).not.toHaveBeenCalled();

    const alive = fakeWindow();
    expect(navigateWindowToDeepLink(alive, link, null)).toBe(false);
    expect(alive.webContents.loadURL).not.toHaveBeenCalled();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ignores ERR_ABORTED navigation aborts without logging a warning", async () => {
    const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => undefined);
    const win = fakeWindow();
    const aborted = Object.assign(new Error("ERR_ABORTED"), { code: "ERR_ABORTED", errno: -3 });
    win.webContents.loadURL.mockRejectedValueOnce(aborted);
    const link = parseDeepLink("alma://app/bot-42")!;
    expect(navigateWindowToDeepLink(win, link, "https://rakazo.example")).toBe(true);
    await flush();
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs unexpected load failures through bestEffort", async () => {
    const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => undefined);
    const win = fakeWindow();
    const failure = new Error("ERR_CONNECTION_REFUSED");
    win.webContents.loadURL.mockRejectedValueOnce(failure);
    const link = parseDeepLink("alma://app/bot-42")!;
    expect(navigateWindowToDeepLink(win, link, "https://rakazo.example")).toBe(true);
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith("best effort failed: navigate to desktop deep link", {
        error: failure,
      });
    });
  });
});

describe("parseMcpOAuthLink", () => {
  it("parses desktop MCP OAuth codes and refusals", () => {
    expect(parseMcpOAuthLink("alma://mcp-oauth?state=desktop-1&code=abc")).toEqual({
      state: "desktop-1",
      code: "abc",
    });
    expect(parseMcpOAuthLink("alma://mcp-oauth/?state=desktop-1&code=abc")).toEqual({
      state: "desktop-1",
      code: "abc",
    });
    expect(parseMcpOAuthLink("ALMA://MCP-OAUTH?state=desktop-1&error=access_denied")).toEqual({
      state: "desktop-1",
      code: null,
    });
    expect(
      extractMcpOAuthLinkFromArgv(["ALMA", "alma://mcp-oauth?state=desktop-2&code=xyz"]),
    ).toEqual({
      state: "desktop-2",
      code: "xyz",
    });
  });

  it("rejects non-desktop states, duplicate parameters, and malformed links", () => {
    expect(parseMcpOAuthLink("alma://mcp-oauth?state=mobile-1&code=abc")).toBeNull();
    expect(parseMcpOAuthLink("alma://mcp-oauth?state=desktop-1&code=a&code=b")).toBeNull();
    expect(parseMcpOAuthLink("alma://mcp-oauth?state=desktop-1&code=a&error=denied")).toBeNull();
    expect(parseMcpOAuthLink("alma://mcp-oauth?state=desktop-1")).toBeNull();
    expect(parseMcpOAuthLink("alma://mcp-oauth?state=desktop-1&code=abc\n")).toBeNull();
  });
});
