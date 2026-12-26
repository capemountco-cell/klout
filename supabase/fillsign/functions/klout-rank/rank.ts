// Pure helpers, kept apart from the handler so they can be unit tested.
export type Organic = { link?: string; title?: string };
export type Found = { position: number; url?: string; title?: string };
export type Result = { found: Found | null; depth: number; used: number; seenIn: number | null; searches: number | null };
export type Search = (page: number) => Promise<Organic[]>;

/** How often page one is asked for. Google answers the same search differently
 *  from one moment to the next, so a single answer can miss a site at #3. */
export const SAMPLES = 6;
export const PAGES = 10;
/** The most searches one check can use: two full rounds. */
export const MAX_SEARCHES = 2 * (SAMPLES + PAGES - 1);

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

/** The middle one, so a single odd answer doesn't move the position. */
export function typical(found: Found[]): Found {
  return [...found].sort((a, b) => a.position - b.position)[Math.floor((found.length - 1) / 2)];
}

async function round(search: Search, domain: string): Promise<Result> {
  const settled = await Promise.allSettled(Array.from({ length: SAMPLES }, () => search(1)));
  const answers = settled.flatMap((s) => (s.status === "fulfilled" && s.value.length > 0 ? [s.value] : []));
  let used = SAMPLES;
  if (answers.length === 0) {
    const failed = settled.find((s) => s.status === "rejected");
    throw failed ? (failed as PromiseRejectedResult).reason : new Error("Google returned no results");
  }
  const hits = answers.flatMap((a) => {
    const i = findDomain(a, domain);
    return i < 0 ? [] : [{ position: i + 1, url: a[i].link, title: a[i].title }];
  });
  if (hits.length > 0) {
    return { found: typical(hits), depth: Math.max(...answers.map((a) => a.length)), used, seenIn: hits.length, searches: answers.length };
  }

  // Further down, three pages at a time. A link repeated on the next page counts once.
  const links = new Set(answers[0].map((r) => r.link));
  let depth = links.size;
  for (let page = 2; page <= PAGES; page += 3) {
    const pages = [page, page + 1, page + 2].filter((p) => p <= PAGES);
    used += pages.length;
    const batch = await Promise.all(pages.map(search));
    for (const all of batch) {
      const fresh = all.filter((r) => !links.has(r.link));
      fresh.forEach((r) => links.add(r.link));
      const i = findDomain(fresh, domain);
      if (i >= 0) return { found: { position: depth + i + 1, url: fresh[i].link, title: fresh[i].title }, depth: depth + fresh.length, used, seenIn: null, searches: null };
      depth += fresh.length;
    }
    if (batch.some((b) => b.length === 0)) break;
  }
  return { found: null, depth, used, seenIn: 0, searches: answers.length };
}

/** Finds a site's position. One that ranked last time is looked for twice
 *  before it is called gone. */
export async function check(search: Search, domain: string, rankedBefore: boolean): Promise<Result> {
  const first = await round(search, domain);
  if (first.found || !rankedBefore) return first;
  const second = await round(search, domain);
  return { ...second, used: first.used + second.used };
}
