import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { brand } from "@/lib/brand";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

/**
 * Klout's own tracker, loaded once on every page from the global <head>.
 *
 * Only the production hostnames report in — localhost, Lovable previews and any
 * staging deploy resolve to a host that is not in this set, so their traffic can
 * never reach the production dataset. The collector also enforces this per site
 * (`allowed_hosts`), but that only rejects the request after it has been sent,
 * and an unconfigured site accepts everything, so the gate belongs here too.
 */
const ANALYTICS_HOSTS = new Set(["klout.site", "www.klout.site"]);

/**
 * Deliberately untyped: `data-key` is not part of React's ScriptHTMLAttributes,
 * and referencing a const (rather than an inline literal) keeps the attribute
 * without tripping excess-property checks.
 */
const TRACKER_SCRIPT = {
  src: "https://klout.site/rv.js",
  defer: true,
  "data-key": "rv_04b1b085a287fb7cc9f33368c2cb56bd",
};

function hostnameOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value.includes("://") ? value : `https://${value}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Request hostname while rendering on the server, browser hostname once in the
 * page. The Start compiler keeps only the matching branch per bundle, so the
 * server helper is never shipped to the browser.
 */
const currentHostname = createIsomorphicFn()
  .server(() => {
    try {
      const request = getRequest();
      return hostnameOf(request.headers.get("host") ?? request.url);
    } catch {
      // No request context: fail closed rather than guess we are in production.
      return null;
    }
  })
  .client(() => window.location.hostname.toLowerCase());

/**
 * Rendered by <HeadContent /> as the last tag in <head>. rv.js owns SPA
 * pageviews itself (it patches history and de-dupes by path), so this must stay
 * a single tag: returning the same constant keeps TanStack's tag key stable, and
 * the router skips injecting a script whose src is already in the document.
 */
function analyticsScripts() {
  const host = currentHostname();
  return host !== null && ANALYTICS_HOSTS.has(host) ? [TRACKER_SCRIPT] : [];
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: `${brand.name} — ${brand.tagline}` },
      { name: "description", content: brand.description },

      { property: "og:title", content: `${brand.name} — ${brand.tagline}` },
      { property: "og:description", content: brand.description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@Lovable" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
    ],
    scripts: analyticsScripts(),
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="top-center" />
    </QueryClientProvider>
  );
}
