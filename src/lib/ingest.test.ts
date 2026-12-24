import { describe, expect, it } from "vitest";

import { botName, hostAllowed, isBotUserAgent, normalizeHost, normalizeSource } from "./ingest.server";

describe("normalizeHost", () => {
  it("reduces urls, origins and bare hostnames to the same host", () => {
    for (const value of [
      "https://example.com/pricing?utm_source=x",
      "https://example.com",
      "http://example.com/",
      "example.com",
      "EXAMPLE.com",
      "example.com.",
      "example.com:8443",
    ]) {
      expect(normalizeHost(value)).toBe("example.com");
    }
  });

  it("treats www as the same site", () => {
    expect(normalizeHost("https://www.example.com")).toBe("example.com");
    expect(normalizeHost("www.example.com")).toBe("example.com");
  });

  it("keeps other subdomains", () => {
    expect(normalizeHost("https://shop.example.com")).toBe("shop.example.com");
  });

  it("returns null for nothing usable", () => {
    expect(normalizeHost(null)).toBeNull();
    expect(normalizeHost("   ")).toBeNull();
  });
});

describe("hostAllowed", () => {
  it("accepts everything until hosts are configured", () => {
    expect(hostAllowed([], "https://anything.test")).toBe(true);
  });

  it("matches the apex when www was configured, and the reverse", () => {
    expect(hostAllowed(["www.example.com"], "https://example.com")).toBe(true);
    expect(hostAllowed(["example.com"], "https://www.example.com")).toBe(true);
  });

  it("matches subdomains of an allowed host", () => {
    expect(hostAllowed(["example.com"], "https://shop.example.com")).toBe(true);
  });

  it("tolerates hosts pasted with a scheme or a trailing slash", () => {
    expect(hostAllowed(["https://example.com/"], "https://example.com")).toBe(true);
  });

  it("rejects a different site that merely ends with the same text", () => {
    expect(hostAllowed(["example.com"], "https://notexample.com")).toBe(false);
  });

  it("rejects an unknown host and a missing origin", () => {
    expect(hostAllowed(["example.com"], "https://evil.test")).toBe(false);
    expect(hostAllowed(["example.com"], null)).toBe(false);
  });
});

describe("normalizeSource", () => {
  const utm = (source: string | null, medium?: string | null) => ({ source, medium });

  it("prefers utm parameters over the referrer", () => {
    const result = normalizeSource(
      utm("newsletter", "email"),
      "https://google.com/",
      "example.com",
    );
    expect(result.source).toBe("newsletter");
    expect(result.medium).toBe("email");
  });

  it("falls back to the referrer host as a referral", () => {
    const result = normalizeSource(null, "https://www.google.com/search?q=x", "example.com");
    expect(result).toMatchObject({ source: "google.com", medium: "referral" });
  });

  it("treats an internal referrer as direct", () => {
    expect(normalizeSource(null, "https://www.example.com/pricing", "example.com").source).toBe(
      "direct",
    );
    expect(normalizeSource(null, "https://blog.example.com/post", "example.com").source).toBe(
      "direct",
    );
  });

  it("does not swallow a lookalike domain as a self-referral", () => {
    const result = normalizeSource(null, "https://notexample.com/post", "example.com");
    expect(result).toMatchObject({ source: "notexample.com", medium: "referral" });
  });

  it("falls back to direct with no utm and no referrer", () => {
    expect(normalizeSource(null, null, "example.com")).toMatchObject({
      source: "direct",
      medium: "none",
    });
  });
});

describe("isBotUserAgent", () => {
  const BOTS = [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36",
    "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
    "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
    "UptimeRobot/2.0; http://www.uptimerobot.com/",
    "curl/8.4.0",
    "python-requests/2.31.0",
    "Go-http-client/2.0",
    "PostmanRuntime/7.36.0",
  ];

  const HUMANS = [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:127.0) Gecko/20100101 Firefox/127.0",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 YaBrowser/24.4.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.0.0 Mobile/15E148 Safari/604.1",
  ];

  it.each(BOTS)("flags %s", (ua) => {
    expect(isBotUserAgent(ua)).toBe(true);
  });

  it.each(HUMANS)("does not flag %s", (ua) => {
    expect(isBotUserAgent(ua)).toBe(false);
  });

  it("does not guess when no user agent was sent", () => {
    expect(isBotUserAgent(null)).toBe(false);
    expect(isBotUserAgent("")).toBe(false);
  });
});

describe("botName", () => {
  it("names well-known crawlers", () => {
    expect(
      botName("Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"),
    ).toBe("Googlebot");
    expect(botName("Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)")).toBe("Ahrefs");
    expect(botName("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/120.0 Safari/537.36")).toBe("Headless Chrome");
  });

  it("treats a webdriver flag as automation even behind a normal user agent", () => {
    const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
    expect(botName(chrome)).toBeNull();
    expect(botName(chrome, true)).toBe("Automated browser");
  });
});
