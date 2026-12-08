import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ProtectionReservePanel } from "@/components/admin/ProtectionReservePanel";

export const Route = createFileRoute("/admin_/owner/protection-reserve")({
  component: ProtectionReserve,
  head: () => ({ meta: [
    { title: "Protection Reserve — PullBid Live" }, { name: "description", content: "Owner-only PullBid Live Protection Reserve balances, contributions and history." },
    { property: "og:title", content: "Protection Reserve — PullBid Live" }, { property: "og:description", content: "Owner-only reserve funded from PullBid Live's own commission." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});
function ProtectionReserve() {
  return <AppShell><section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
    <Link to="/admin/finance" className="text-sm text-primary">Owner finance</Link>
    <h1 className="flex items-center gap-2 text-2xl font-black"><ShieldCheck className="h-6 w-6 text-primary" />Protection Reserve</h1>
    <p className="max-w-3xl text-sm text-muted-foreground">Confidential. Funded only from PullBid Live's own earned commission to cover fraud, chargebacks, non-recoverable refunds and Buyer and Seller Protection claims.</p>
    <ProtectionReservePanel />
  </section></AppShell>;
}
