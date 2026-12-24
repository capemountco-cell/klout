import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/lib/supabase/client";
import { currentSession } from "@/lib/device-session";
import { ScopeProvider } from "@/lib/scope";
import { getWorkspace } from "@/lib/workspace.functions";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const session = await currentSession();
    if (!session) throw redirect({ to: "/auth", search: { next: location.href } });
    const { data } = await supabase.auth.getUser();
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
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
