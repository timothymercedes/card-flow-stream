// Owner-only, read-only: every Early Member number, who holds it, who was left out and why, and the assignment history.
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { getEarlyMemberDirectoryFn } from "@/lib/earlyMembers.functions";
import { EARLY_TIERS, type EarlyTier } from "@/lib/earlyMembers";
import { easternTime } from "@/lib/founderStatement";
import { DataTable, Empty, GateMessage, Section, Stat } from "@/components/founders/founderUi";

const REASON: Record<string, string> = { internal_test: "Internal test account", demo: "Demonstration account", official_account: "Official company account", bot: "Automated account", fraud: "Fraudulent registration" };
const EVENT: Record<string, string> = { opened: "Collection opened", assigned: "Number assigned", excluded: "Account left out", revoked: "Badge closed" };
const person = (p: { name: string | null; username: string | null }) => `${p.name ?? ""}${p.username ? `${p.name ? " " : ""}@${p.username}` : ""}` || "Account removed";

export function EarlyMemberDirectory() {
  const load = useServerFn(getEarlyMemberDirectoryFn);
  const [q, setQ] = useState("");
  const d = useQuery({ queryKey: ["early-member-directory"], queryFn: () => load(), refetchInterval: 60_000 });
  if (d.isError) return <GateMessage error={d.error} />;
  if (d.isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Loading the Early Member Collection…</p>;
  if (!d.data) return <GateMessage error={new Error("Owner access required.")} />;
  if (!d.data.installed) return <Empty>The Early Member records are not in the database yet. They are prepared and waiting for your approval.</Empty>;
  const v = d.data, text = q.trim().toLowerCase();
  const shown = v.members.filter((m) => !text || `#${m.memberNo} ${m.name ?? ""} ${m.username ?? ""} ${EARLY_TIERS[m.tier as EarlyTier]?.name ?? ""}`.toLowerCase().includes(text));
  return (
    <div className="space-y-4" data-testid="early-member-directory">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Numbers given" value={v.assigned.toLocaleString()} note="Never reused" />
        <Stat label="Badges showing" value={v.active.toLocaleString()} tone="good" />
        <Stat label="Numbers left" value={v.remaining.toLocaleString()} note="Of 1,000" />
        <Stat label="Status" value={v.open ? "Open" : "Not opened"} note={v.openedAt ? `Since ${easternTime(v.openedAt)}` : "No number is given until it is opened"} tone={v.open ? "good" : "warn"} />
      </div>
      <Section title="Recipients" about="Read-only. Numbers follow original registration order and are given by the database alone; nobody, including staff, can award, change or transfer one.">
        <Input value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} placeholder="Search number, name, username or classification" aria-label="Search recipients" />
        <DataTable label="Early Member recipients" empty={text ? "Nothing matches this search." : "No numbers have been given yet."} head={["Number", "Classification", "Member", "Registered (Eastern Time)", "Number given", "How", "Status"]}
          rows={shown.map((m) => [`#${m.memberNo}`, EARLY_TIERS[m.tier as EarlyTier]?.name ?? m.tier, person(m), easternTime(m.registeredAt), easternTime(m.assignedAt), m.basis === "existing_member" ? "Existing member, by registration date" : "At registration", m.closedAt ? `Closed: ${REASON[m.closedReason ?? ""] ?? m.closedReason}` : "Showing"])} />
      </Section>
      <Section title="Accounts left out" about="Internal, demonstration, official, automated and fraudulent accounts never receive a number.">
        <DataTable label="Accounts left out" empty="No account has been left out." head={["Account", "Reason", "Note", "Recorded"]} rows={v.excluded.map((x) => [person(x), REASON[x.reason] ?? x.reason, x.note ?? "—", easternTime(x.at)])} />
      </Section>
      <Section title="Assignment history" about="Permanent record of every step, newest first. It cannot be edited or deleted.">
        <DataTable label="Assignment history" empty="Nothing recorded yet." head={["When", "Step", "Number", "Account", "Details"]}
          rows={v.history.map((h) => [easternTime(h.at), EVENT[h.event] ?? h.event, h.memberNo ? `#${h.memberNo}` : "—", h.username || h.name ? person(h) : "—", Object.entries(h.details).map(([k, val]) => `${k.replace(/_/g, " ")}: ${REASON[String(val)] ?? String(val).replace(/_/g, " ")}`).join(" · ") || "—"])} />
      </Section>
    </div>
  );
}
