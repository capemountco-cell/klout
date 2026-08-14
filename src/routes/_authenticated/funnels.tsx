import { createFileRoute, redirect } from "@tanstack/react-router";

/** Funnels now live inside Insights. */
export const Route = createFileRoute("/_authenticated/funnels")({
  beforeLoad: () => {
    throw redirect({ to: "/insights" });
  },
});
