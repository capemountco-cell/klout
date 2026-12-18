import { createFileRoute } from "@tanstack/react-router";

/**
 * Google OAuth redirect target.
 *
 * GET /api/public/google/callback?code=…&state=…
 *
 * The state is HMAC-signed by the server that started the flow and names the
 * workspace, the user, the exact redirect URI and where to go afterwards, so
 * nothing here is taken from the query string on trust.
 */
function back(path: string, params: Record<string, string>): Response {
  const qs = new URLSearchParams(params).toString();
  const sep = path.includes("?") ? "&" : "?";
  return new Response(null, {
    status: 302,
    headers: { location: `${path}${sep}${qs}`, "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/public/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const ga = await import("@/lib/ga4.server");
        const config = ga.googleConfig();
        if (!config) return back("/stats", { google: "error", reason: "not_configured" });

        const state = await ga.verifyState(
          url.searchParams.get("state") ?? "",
          config.clientSecret,
        );
        if (!state) return back("/stats", { google: "error", reason: "expired" });

        const denied = url.searchParams.get("error");
        if (denied) return back(state.r, { google: "error", reason: denied.slice(0, 40) });

        const code = url.searchParams.get("code");
        if (!code) return back(state.r, { google: "error", reason: "no_code" });

        try {
          const tokens = await ga.exchangeCode(code, state.d);
          if (!(tokens.scope ?? "").includes("analytics.readonly")) {
            return back(state.r, { google: "error", reason: "scope" });
          }
          await ga.saveConnection({ workspaceId: state.w, userId: state.u, tokens });
        } catch (e) {
          console.error("[google] connect failed", e);
          return back(state.r, { google: "error", reason: "exchange" });
        }
        return back(state.r, { google: "connected" });
      },
    },
  },
});
