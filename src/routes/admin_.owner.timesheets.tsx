import { createFileRoute, Link } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { OwnerTimesheetsPanel } from "@/components/admin/OwnerTimesheetsPanel";

export const Route = createFileRoute("/admin_/owner/timesheets")({
  component: OwnerTimesheets,
  head: () => ({ meta: [{ title: "Staff timesheets — PullBid Live" }, { name: "description", content: "Owner-only staff timesheets and correction review on PullBid Live." }, { property: "og:title", content: "Staff timesheets — PullBid Live" }, { property: "og:description", content: "Private owner review of staff time records." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});
function OwnerTimesheets() {
  return <AppShell><section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
    <Link to="/admin" search={{ tab: "timesheets" }} className="text-sm text-primary">Owner Portal</Link>
    <Link to="/admin/timesheet" className="ml-4 text-sm text-primary">My timesheet</Link>
    <Link to="/admin/owner/staff-activity" className="ml-4 text-sm text-primary">Staff Activity &amp; Audit History</Link>
    <h1 className="flex items-center gap-2 text-2xl font-black"><ClipboardList className="h-6 w-6 text-primary" />Staff Time Tracking</h1>
    <OwnerTimesheetsPanel />
  </section></AppShell>;
}
