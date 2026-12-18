import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { useGoogleReturnToast } from "@/components/google-connect";
import { supabase } from "@/integrations/supabase/client";
import { ensureSession } from "@/lib/device-session";
import { ScopeProvider } from "@/lib/scope";
import { getWorkspace } from "@/lib/workspace.functions";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  // No sign-in required: the browser session is created on the fly.
  beforeLoad: async () => {
    await ensureSession();
    const { data } = await supabase.auth.getUser();
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  useGoogleReturnToast();
  const fetchWorkspace = useServerFn(getWorkspace);
  const { data, isPending, error } = useQuery({
    queryKey: ["workspace"],
    queryFn: () => fetchWorkspace({ data: undefined }),
    staleTime: 60_000,
  });

  if (isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-hairline border-t-foreground" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-dvh items-center justify-center px-6 text-center text-sm text-muted-foreground">
        We couldn't load your workspace. Pull to refresh or try again in a moment.
      </div>
    );
  }

  return (
    <ScopeProvider workspace={data}>
      <Outlet />
    </ScopeProvider>
  );
}
