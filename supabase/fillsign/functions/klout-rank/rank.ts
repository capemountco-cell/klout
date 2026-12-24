// Pure helpers, kept apart from the handler so they can be unit tested.
export type Organic = { link?: string; title?: string };

export function hostOf(value: string): string {
  const v = value.trim().toLowerCase();
  try {
    return new URL(v.includes("://") ? v : `https://${v}`).hostname.replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return "";
  }
}

/** Index of the first result on the domain or one of its subdomains, or -1. */
export function findDomain(results: Organic[], domain: string): number {
  const want = hostOf(domain);
  if (!want) return -1;
  return results.findIndex((r) => {
    const host = hostOf(r.link ?? "");
    return host === want || host.endsWith(`.${want}`);
  });
}
