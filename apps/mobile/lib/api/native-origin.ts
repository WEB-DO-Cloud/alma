// The existing ALMA service uses our registered legacy scheme for both Origin and
// redirects. Never probe another identity after rejection or match a hostname suffix.
export function nativeOrigin(apiBase: string) {
  return apiBase === "https://app.alma.com.do" || apiBase === "https://app.alma.com.do/"
    ? "rakazo://"
    : "alma://";
}
