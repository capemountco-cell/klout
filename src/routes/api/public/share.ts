import { createFileRoute } from "@tanstack/react-router";

const HEADERS = {
  "content-type": "application/json",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
};

export const Route = createFileRoute("/api/public/share")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const s = await import("@/lib/shares.server");
        let result: Awaited<ReturnType<typeof s.loadSharedDashboard>>;
        try {
          result = await s.loadSharedDashboard(token);
        } catch {
          result = { status: "unavailable" };
        }
        return new Response(JSON.stringify(result), {
          status: result.status === "ok" ? 200 : 404,
          headers: HEADERS,
        });
      },
    },
  },
});
