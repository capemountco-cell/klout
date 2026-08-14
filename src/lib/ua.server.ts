/**
 * Minimal, dependency-free user-agent classification.
 * Runs server-side only so existing installed snippets gain browser/OS data
 * without needing to be reinstalled. Never stores the raw UA string.
 */
export type UaInfo = { browser: string | null; os: string | null };

export function parseUserAgent(ua: string | null): UaInfo {
  if (!ua) return { browser: null, os: null };
  const s = ua.toLowerCase();

  let browser: string | null = null;
  if (s.includes("edg/")) browser = "Edge";
  else if (s.includes("opr/") || s.includes("opera")) browser = "Opera";
  else if (s.includes("samsungbrowser")) browser = "Samsung Internet";
  else if (s.includes("firefox") || s.includes("fxios")) browser = "Firefox";
  else if (s.includes("chrome") || s.includes("crios")) browser = "Chrome";
  else if (s.includes("safari")) browser = "Safari";
  else if (s.includes("bot") || s.includes("spider") || s.includes("crawler")) browser = "Bot";

  let os: string | null = null;
  if (s.includes("windows")) os = "Windows";
  else if (s.includes("android")) os = "Android";
  else if (s.includes("iphone") || s.includes("ipad") || s.includes("ios")) os = "iOS";
  else if (s.includes("mac os") || s.includes("macintosh")) os = "macOS";
  else if (s.includes("cros")) os = "ChromeOS";
  else if (s.includes("linux")) os = "Linux";

  return { browser, os };
}

/** Coarse country from edge headers. Never derived from a stored IP. */
export function countryFrom(headers: Headers): string | null {
  const value =
    headers.get("cf-ipcountry") ??
    headers.get("x-vercel-ip-country") ??
    headers.get("x-country-code");
  if (!value || value === "XX" || value.length !== 2) return null;
  return value.toUpperCase();
}
