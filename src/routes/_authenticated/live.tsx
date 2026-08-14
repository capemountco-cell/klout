import { createFileRoute, redirect } from "@tanstack/react-router";

/** Live now lives inside Stats. */
export const Route = createFileRoute("/_authenticated/live")({
  beforeLoad: () => {
    throw redirect({ to: "/stats" });
  },
});
