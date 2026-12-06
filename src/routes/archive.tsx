import { createFileRoute, redirect } from "@tanstack/react-router";

// The Content Archive lives in the Control Center only. The old member-facing address
// forwards there, where the server refuses anyone who is not an Owner or Admin.
export const Route = createFileRoute("/archive")({
  beforeLoad: () => { throw redirect({ to: "/admin/content-archive", replace: true }); },
});
