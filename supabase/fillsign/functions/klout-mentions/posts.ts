// Turns GetXAPI search results into rows for klout_record_mentions.

export type Post = {
  id: string; posted_at: string; name: string; handle: string; avatar: string | null; body: string;
  likes: number; replies: number; reposts: number; views: number;
};

const count = (v: unknown) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 2_000_000_000) : 0;
};
// Postgres can't store NUL, and cutting a string can split an emoji in half.
const text = (v: unknown, max: number) =>
  Array.from(String(v ?? "").replaceAll("\0", "")).slice(0, max).join("").toWellFormed();

export function searchQuery(term: string, since: string): string {
  return `"${term.replaceAll('"', "").trim()}" -filter:retweets since:${since}`;
}

/** Null for anything that isn't a usable post. */
// deno-lint-ignore no-explicit-any
export function toPost(t: any): Post | null {
  const id = String(t?.id ?? "");
  const at = Date.parse(t?.createdAt ?? "");
  const handle = String(t?.author?.userName ?? "");
  if (!/^\d{1,19}$/.test(id) || Number.isNaN(at) || !/^\w{1,30}$/.test(handle)) return null;
  const avatar = String(t.author.profilePicture ?? "");
  return {
    id,
    posted_at: new Date(at).toISOString(),
    name: text(t.author.name, 100) || handle,
    handle,
    avatar: avatar.startsWith("https://pbs.twimg.com/") && avatar.length < 400 ? avatar : null,
    body: text(t.text, 1000),
    likes: count(t.likeCount), replies: count(t.replyCount), reposts: count(t.retweetCount), views: count(t.viewCount),
  };
}

/** True once a page reaches posts that are already saved. */
export function reachedKnown(posts: Post[], newest: string | null): boolean {
  return newest !== null && posts.some((p) => BigInt(p.id) <= BigInt(newest));
}
