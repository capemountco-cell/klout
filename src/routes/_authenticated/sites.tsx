import { createFileRoute, redirect } from "@tanstack/react-router";

/** Portfolio management now lives inside Stats. Keep the old URL working. */
export const Route = createFileRoute("/_authenticated/sites")({
  beforeLoad: () => {
    throw redirect({ to: "/stats", search: { scope: "portfolio" } });
  },
  component: () => null,
});
