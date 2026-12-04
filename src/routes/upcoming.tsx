// /upcoming is the short address for the Upcoming Live Hub, which lives at /shows.
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/upcoming")({
  beforeLoad: () => {
    throw redirect({ to: "/shows", replace: true });
  },
});
