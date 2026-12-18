/**
 * Server-only Google Analytics 4 client.
 *
 * - OAuth 2.0 web flow (offline access) so a workspace can grant read-only
 *   access to its Google Analytics properties.
 * - Refresh tokens live in `google_connections`, which only the service role
 *   can read. Access tokens are cached there too and refreshed on demand.
 * - Thin wrappers over the GA4 Data API (reports, realtime) and Admin API
 *   (property list, property details), with a short in-memory cache so the
 *   dashboard's many small reports don't burn through the property's quota.
 *
 * Plain `fetch` only: this runs on the edge runtime, where Google's Node SDKs
 * don't.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const DATA_API = "https://analyticsdata.googleapis.com/v1beta";
const ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";

export const GA_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/analytics.readonly",
] as const;

export class GoogleNotConfiguredError extends Error {
  constructor() {
    super(
      "Google sign-in isn't set up on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the project's secrets.",
    );
    this.name = "GoogleNotConfiguredError";
  }
}

export class GoogleNotConnectedError extends Error {
  constructor(message = "Connect your Google Analytics account to see this site's data.") {
    super(message);
    this.name = "GoogleNotConnectedError";
  }
}

export class GoogleApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GoogleApiError";
  }
}

// ------------------------------------------------------------------ config

export function googleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env["GOOGLE_CLIENT_ID"];
  const clientSecret = process.env["GOOGLE_CLIENT_SECRET"];
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function requireConfig() {
  const config = googleConfig();
  if (!config) throw new GoogleNotConfiguredError();
  return config;
}

/** Where Google sends the user back. Must be listed in the OAuth client. */
export function redirectUriFor(origin: string): string {
  return process.env["GOOGLE_REDIRECT_URI"] || `${origin}/api/public/google/callback`;
}

// ------------------------------------------------------------- OAuth state

export type OAuthState = {
  /** Workspace the connection is for. */
  w: string;
  /** User who started the flow. */
  u: string;
  /** Path to return to inside the app. */
  r: string;
  /** Redirect URI sent to Google; the token exchange must repeat it exactly. */
  d: string;
  /** Expiry, epoch ms. */
  e: number;
  /** Nonce. */
  n: string;
};

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(value: string): Uint8Array {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function hmac(key: string, data: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(data)));
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** Signs the OAuth state so the callback can trust which workspace it's for. */
export async function signState(state: OAuthState, secret: string): Promise<string> {
  const body = b64url(new TextEncoder().encode(JSON.stringify(state)));
  const sig = b64url(await hmac(secret, body));
  return `${body}.${sig}`;
}

export async function verifyState(
  token: string,
  secret: string,
  now = Date.now(),
): Promise<OAuthState | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = await hmac(secret, body);
  let given: Uint8Array;
  try {
    given = fromB64url(sig);
  } catch {
    return null;
  }
  if (!timingSafeEqual(expected, given)) return null;
  try {
    const state = JSON.parse(new TextDecoder().decode(fromB64url(body))) as OAuthState;
    if (typeof state.e !== "number" || state.e < now) return null;
    if (!state.w || !state.u || !state.d) return null;
    return state;
  } catch {
    return null;
  }
}

/** Only same-app paths are allowed as a return target. */
export function safeReturnPath(path: string | undefined | null): string {
  if (!path || !path.startsWith("/") || path.startsWith("//")) return "/stats";
  return path.slice(0, 200);
}

export async function buildAuthUrl(input: {
  workspaceId: string;
  userId: string;
  returnTo: string;
  origin: string;
}): Promise<string> {
  const { clientId, clientSecret } = requireConfig();
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const redirectUri = redirectUriFor(input.origin);
  const state = await signState(
    {
      w: input.workspaceId,
      u: input.userId,
      r: safeReturnPath(input.returnTo),
      d: redirectUri,
      e: Date.now() + 10 * 60_000,
      n: nonce,
    },
    clientSecret,
  );
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GA_SCOPES.join(" "),
    access_type: "offline",
    // Always ask, so Google always returns a refresh token.
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  id_token?: string;
  token_type: string;
};

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = String(json["error"] ?? res.status);
    if (code === "invalid_grant") {
      throw new GoogleNotConnectedError(
        "Google access was revoked or expired. Reconnect Google Analytics to continue.",
      );
    }
    throw new GoogleApiError(
      `Google sign-in failed: ${String(json["error_description"] ?? code)}`,
      res.status,
    );
  }
  return json as unknown as TokenResponse;
}

export async function exchangeCode(code: string, redirectUri: string): Promise<TokenResponse> {
  const { clientId, clientSecret } = requireConfig();
  return tokenRequest({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
}

/** The id_token came straight from Google over TLS, so its payload is trusted. */
export function emailFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) return null;
  const payload = idToken.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as {
      email?: string;
    };
    return claims.email ?? null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------- stored connection

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function saveConnection(input: {
  workspaceId: string;
  userId: string;
  tokens: TokenResponse;
}): Promise<void> {
  const db = await admin();
  const { data: existing } = await db
    .from("google_connections")
    .select("refresh_token")
    .eq("workspace_id", input.workspaceId)
    .maybeSingle();
  const refreshToken = input.tokens.refresh_token ?? existing?.refresh_token;
  if (!refreshToken) {
    throw new GoogleApiError(
      "Google didn't return offline access. Remove this app from your Google account's third-party access page, then connect again.",
      400,
    );
  }
  const { error } = await db.from("google_connections").upsert({
    workspace_id: input.workspaceId,
    connected_by: input.userId,
    google_email: emailFromIdToken(input.tokens.id_token),
    refresh_token: refreshToken,
    access_token: input.tokens.access_token,
    access_token_expires_at: new Date(
      Date.now() + (input.tokens.expires_in - 60) * 1000,
    ).toISOString(),
    scope: input.tokens.scope ?? null,
  });
  if (error) throw new Error(error.message);
}

export type ConnectionStatus =
  | { state: "connected"; email: string | null; connectedAt: string }
  | { state: "disconnected" }
  /** The GA migration hasn't been applied, or the server has no Google keys. */
  | { state: "unavailable"; reason: string };

export async function connectionStatus(workspaceId: string): Promise<ConnectionStatus> {
  if (!googleConfig()) {
    return { state: "unavailable", reason: new GoogleNotConfiguredError().message };
  }
  try {
    const db = await admin();
    const { data, error } = await db
      .from("google_connections")
      .select("google_email, created_at")
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (error) {
      return {
        state: "unavailable",
        reason: "The Google Analytics database migration hasn't been applied yet.",
      };
    }
    if (!data) return { state: "disconnected" };
    return { state: "connected", email: data.google_email, connectedAt: data.created_at };
  } catch (e) {
    return { state: "unavailable", reason: e instanceof Error ? e.message : String(e) };
  }
}

export async function deleteConnection(workspaceId: string): Promise<void> {
  const db = await admin();
  const { data } = await db
    .from("google_connections")
    .select("refresh_token")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (data?.refresh_token) {
    // Best effort: tell Google to drop the grant too.
    await fetch(`${REVOKE_URL}?token=${encodeURIComponent(data.refresh_token)}`, {
      method: "POST",
    }).catch(() => undefined);
  }
  await db.from("google_connections").delete().eq("workspace_id", workspaceId);
}

/** A valid access token for the workspace, refreshing it when needed. */
export async function accessTokenFor(workspaceId: string): Promise<string> {
  const { clientId, clientSecret } = requireConfig();
  const db = await admin();
  const { data, error } = await db
    .from("google_connections")
    .select("refresh_token, access_token, access_token_expires_at")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error || !data) throw new GoogleNotConnectedError();

  const expiresAt = data.access_token_expires_at
    ? new Date(data.access_token_expires_at).getTime()
    : 0;
  if (data.access_token && expiresAt > Date.now() + 30_000) return data.access_token;

  const tokens = await tokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: data.refresh_token,
    grant_type: "refresh_token",
  });
  await db
    .from("google_connections")
    .update({
      access_token: tokens.access_token,
      access_token_expires_at: new Date(Date.now() + (tokens.expires_in - 60) * 1000).toISOString(),
    })
    .eq("workspace_id", workspaceId);
  return tokens.access_token;
}

// ---------------------------------------------------------------- API calls

export type GaDimension = { name: string };
export type GaMetric = { name: string };
export type GaDateRange = { startDate: string; endDate: string };
export type GaOrderBy =
  | { metric: { metricName: string }; desc?: boolean }
  | { dimension: { dimensionName: string }; desc?: boolean };

export type GaReportRequest = {
  dateRanges?: GaDateRange[];
  minuteRanges?: { startMinutesAgo: number; endMinutesAgo: number }[];
  dimensions?: GaDimension[];
  metrics: GaMetric[];
  orderBys?: GaOrderBy[];
  limit?: number;
  keepEmptyRows?: boolean;
  dimensionFilter?: unknown;
  metricFilter?: unknown;
};

export type GaRow = {
  dimensionValues?: { value?: string }[];
  metricValues?: { value?: string }[];
};

export type GaReport = {
  rows?: GaRow[];
  totals?: GaRow[];
  rowCount?: number;
  metadata?: { dataLossFromOtherRow?: boolean; subjectToThresholding?: boolean };
};

/** What the adapter needs. Real calls in production, fixtures in tests. */
export type GaRunner = {
  report: (propertyId: string, request: GaReportRequest) => Promise<GaReport>;
  realtime: (propertyId: string, request: GaReportRequest) => Promise<GaReport>;
};

async function googleFetch<T>(token: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (res.ok) return (await res.json()) as T;
  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; status?: string };
  };
  const message = json.error?.message ?? `Google Analytics request failed (${res.status})`;
  if (res.status === 401) throw new GoogleNotConnectedError();
  throw new GoogleApiError(message, res.status);
}

// --- tiny TTL cache ----------------------------------------------------------

const cache = new Map<string, { expires: number; value: Promise<unknown> }>();
const CACHE_MAX = 600;

function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { expires: now + ttlMs, value });
  // A failed load must not be served from cache.
  value.catch(() => cache.delete(key));
  if (cache.size > CACHE_MAX) {
    for (const [k, v] of cache) {
      if (v.expires <= now || cache.size > CACHE_MAX) cache.delete(k);
      if (cache.size <= CACHE_MAX) break;
    }
  }
  return value;
}

/** GA allows ~10 concurrent requests per property; stay well under it. */
function limiter(max: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= max) await new Promise<void>((resolve) => queue.push(resolve));
    active++;
    try {
      return await task();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}

const REPORT_TTL = 5 * 60_000;
const REALTIME_TTL = 20_000;

export function createRunner(token: string, scopeKey: string): GaRunner {
  const limit = limiter(6);
  return {
    report: (propertyId, request) =>
      cached(`r:${scopeKey}:${propertyId}:${JSON.stringify(request)}`, REPORT_TTL, () =>
        limit(() =>
          googleFetch<GaReport>(token, `${DATA_API}/properties/${propertyId}:runReport`, request),
        ),
      ),
    realtime: (propertyId, request) =>
      cached(`rt:${scopeKey}:${propertyId}:${JSON.stringify(request)}`, REALTIME_TTL, () =>
        limit(() =>
          googleFetch<GaReport>(
            token,
            `${DATA_API}/properties/${propertyId}:runRealtimeReport`,
            request,
          ),
        ),
      ),
  };
}

export async function runnerForWorkspace(workspaceId: string): Promise<GaRunner> {
  const token = await accessTokenFor(workspaceId);
  // The cache is keyed by workspace so one workspace can never read another's
  // cached report, even for the same property id.
  return createRunner(token, workspaceId);
}

// ------------------------------------------------------------------ admin API

export type GaPropertyOption = {
  propertyId: string;
  displayName: string;
  accountName: string;
};

export async function listProperties(token: string): Promise<GaPropertyOption[]> {
  type Summaries = {
    accountSummaries?: {
      displayName?: string;
      propertySummaries?: { property?: string; displayName?: string }[];
    }[];
    nextPageToken?: string;
  };
  const out: GaPropertyOption[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 10; page++) {
    const url = new URL(`${ADMIN_API}/accountSummaries`);
    url.searchParams.set("pageSize", "200");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await googleFetch<Summaries>(token, url.toString());
    for (const account of res.accountSummaries ?? []) {
      for (const p of account.propertySummaries ?? []) {
        const id = (p.property ?? "").replace("properties/", "");
        if (!id) continue;
        out.push({
          propertyId: id,
          displayName: p.displayName ?? `Property ${id}`,
          accountName: account.displayName ?? "",
        });
      }
    }
    pageToken = res.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

export type GaPropertyDetails = {
  propertyId: string;
  displayName: string;
  timeZone: string;
  currencyCode: string;
  domain: string | null;
};

export async function propertyDetails(
  token: string,
  propertyId: string,
): Promise<GaPropertyDetails> {
  type Property = { displayName?: string; timeZone?: string; currencyCode?: string };
  type Streams = {
    dataStreams?: { type?: string; webStreamData?: { defaultUri?: string } }[];
  };
  const [property, streams] = await Promise.all([
    googleFetch<Property>(token, `${ADMIN_API}/properties/${propertyId}`),
    googleFetch<Streams>(token, `${ADMIN_API}/properties/${propertyId}/dataStreams`).catch(
      () => ({}) as Streams,
    ),
  ]);
  const uri = streams.dataStreams?.find((s) => s.webStreamData?.defaultUri)?.webStreamData
    ?.defaultUri;
  let domain: string | null = null;
  if (uri) {
    try {
      domain = new URL(uri.includes("://") ? uri : `https://${uri}`).hostname.replace(/^www\./, "");
    } catch {
      domain = null;
    }
  }
  return {
    propertyId,
    displayName: property.displayName ?? `Property ${propertyId}`,
    timeZone: property.timeZone ?? "UTC",
    currencyCode: property.currencyCode ?? "USD",
    domain,
  };
}
