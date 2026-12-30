import { createFileRoute, redirect } from "@tanstack/react-router";

// "/seller" was never a page, but older notices and bookmarks point at it: send them to the seller's orders.
export const Route = createFileRoute("/seller/")({
  beforeLoad: () => { throw redirect({ to: "/store/manage/$section", params: { section: "orders" }, replace: true }); },
});
