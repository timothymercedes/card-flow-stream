import { createFileRoute, redirect } from "@tanstack/react-router";

// Preserve incoming storefront aliases; /seller/:username is canonical.
export const Route = createFileRoute("/store/$username")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/seller/$username", params: { username: params.username }, statusCode: 301 });
  },
});
