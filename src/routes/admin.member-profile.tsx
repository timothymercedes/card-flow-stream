import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { ArrowLeft, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StaffCodeGate } from "@/components/security/StaffCodeGate";
import { PersonalProfileVisitor } from "@/components/PersonalProfileVisitor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStaffRoles } from "@/components/admin/ManagementShell";
import { staffTier } from "@/lib/staffPortal";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/admin/member-profile")({
  validateSearch: z.object({ u: z.string().optional() }),
  head: () => ({ meta: [
    { title: "Member profile — PullBid Live Staff Portal" },
    { name: "description", content: "Authorized staff view of a member profile, with a recorded business reason." },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  component: Page,
});

const clean = (v: string) => v.trim().replace(/^@+/, "").slice(0, 40);

/** Staff Portal: the only place a staff member can open a private profile. Ordinary profile pages treat staff as members. */
function Page() {
  const { u } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user, loading } = useAuth();
  const { roles, ready } = useStaffRoles();
  const checking = loading || (!!user && !ready);
  const username = clean(u ?? "");
  const [typed, setTyped] = useState(username);
  const tier = staffTier(roles);
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-5xl px-4 py-4">
        <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" aria-hidden /> Staff Portal</Link>
        <h1 className="mt-2 text-xl font-bold">Member profile</h1>
        {checking ? <p role="status" className="mt-3 text-sm text-muted-foreground">Checking your staff access…</p>
          : !tier ? <p role="alert" className="mt-3 text-sm" data-testid="member-profile-refused">Staff access required. This page is part of the Staff Portal.</p>
          : <StaffCodeGate>
            <p className="mt-1 text-sm text-muted-foreground">Open a member's profile for a report, dispute or support case. A private profile opens only after your personal staff code and a recorded business reason, and closes after 30 minutes without activity. This access stays inside the Staff Portal: on the regular site you see what any member sees.</p>
            <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); const next = clean(typed); if (next) void navigate({ to: ".", search: { u: next } }); }}>
              <Input aria-label="Member username" placeholder="Member username" value={typed} maxLength={41} onChange={(e) => setTyped(e.target.value)} />
              <Button type="submit" className="shrink-0"><Search className="h-4 w-4" aria-hidden /> Open</Button>
            </form>
            {username && <div className="mt-4 overflow-hidden rounded-xl border border-border" data-testid="staff-portal-profile"><PersonalProfileVisitor key={username} username={username} staffPortal /></div>}
          </StaffCodeGate>}
      </div>
    </AppShell>
  );
}
