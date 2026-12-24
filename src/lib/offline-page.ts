/**
 * While true, every page shows only the logo on black and the web app and its
 * API are switched off; the iPhone app doesn't use either. Set to false to
 * bring the website back.
 */
export const SITE_OFFLINE = true;

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#000000">
<title>Klout</title>
<link rel="icon" href="/favicon.png" type="image/png">
<style>
html,body{margin:0;height:100%;background:#000}
body{display:flex;align-items:center;justify-content:center;min-height:100dvh}
img{display:block;width:min(60vw,320px);height:auto}
</style>
</head>
<body><img src="/klout-logo-dark.png" alt="Klout" width="1198" height="259"></body>
</html>`;

export function offlineResponse(request: Request): Response {
  const headers = { "cache-control": "no-store" };
  const { pathname } = new URL(request.url);
  const isPage = request.method === "GET" || request.method === "HEAD";
  if (!isPage || pathname.startsWith("/api/") || pathname.startsWith("/_serverFn")) {
    return new Response(null, { status: 404, headers });
  }
  return new Response(request.method === "HEAD" ? null : PAGE, {
    headers: { ...headers, "content-type": "text/html; charset=utf-8" },
  });
}
