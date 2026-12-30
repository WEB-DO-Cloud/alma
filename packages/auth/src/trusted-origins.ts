import { DESKTOP_SSO_RETURN_URL, EXACT_SIGN_IN_CALLBACK_URL } from "@rakazo/contracts";

export interface TrustedOriginsInput {
  /** Trusted along with their localhost↔127.0.0.1 twins. */
  origins: string[];
  /** Trusted exactly as given. */
  extraOrigins?: string[];
  /**
   * For matching a request's Origin header: also trust each origin's normalized form and its
   * [::1] twin, and leave out empty values and the app scheme, which that check accepts first.
   */
  requestOrigins?: boolean;
}

/** The one trusted-origin list, for Better Auth and the API's request origin check. */
export function buildTrustedOrigins({
  origins,
  extraOrigins = [],
  requestOrigins = false,
}: TrustedOriginsInput): string[] {
  const listed = requestOrigins
    ? origins.filter((origin) => origin && origin !== APP_SCHEME_ORIGIN)
    : origins;
  const variants = listed.flatMap(requestOrigins ? requestOriginVariants : loopbackTwinOrigins);
  return [...new Set([...listed, ...extraOrigins, ...variants])];
}

export const APP_SCHEME_ORIGIN = "alma://";
export const EXACT_SCHEME_ORIGIN = `${new URL(EXACT_SIGN_IN_CALLBACK_URL).protocol}//`;

function requestOriginVariants(origin: string): string[] {
  const variants = loopbackTwinOrigins(origin);
  try {
    const url = new URL(origin);
    if (url.protocol === "http:" || url.protocol === "https:") {
      variants.push(url.origin);
    }
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      const v6 = new URL(origin);
      v6.hostname = "[::1]";
      variants.push(v6.origin);
    }
  } catch {
    return variants;
  }
  return variants;
}

function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

/** Same-scheme/port localhost and 127.0.0.1 variants when `origin` is loopback. */
function loopbackTwinOrigins(origin: string): string[] {
  try {
    const url = new URL(origin);
    if (!isLoopbackHost(url.hostname)) return [];
    const twins: string[] = [];
    for (const host of ["localhost", "127.0.0.1"] as const) {
      if (host === url.hostname) continue;
      const twin = new URL(origin);
      twin.hostname = host;
      twins.push(twin.origin);
    }
    return twins;
  } catch {
    return [];
  }
}

// Desktop hands a one-use code to an app that proves possession of its verifier.
export function validDesktopReturn(value: string, webOrigin: string) {
  if (!value.startsWith(`${DESKTOP_SSO_RETURN_URL}?`) || value.includes("#")) return false;
  const params = new URL(value).searchParams;
  const destination = params.get("returnTo");
  if (
    params.size !== 3 ||
    !destination ||
    !params.get("nonce") ||
    !/^[a-zA-Z0-9_-]{43}$/.test(params.get("challenge") ?? "")
  )
    return false;
  try {
    const url = new URL(destination);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password &&
      url.origin === new URL(webOrigin).origin
    );
  } catch {
    return false;
  }
}
