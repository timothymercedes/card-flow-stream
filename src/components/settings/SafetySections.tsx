import { StorageImage } from '@/components/StorageMedia';
// Settings & Privacy Center panels that work on the member's own existing records: sign-out of other
// devices, muted conversations, a read-only privacy summary and a personal data request to Support.
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight, LogOut, MonitorSmartphone, User as UserIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { tx } from "@/lib/phase2Text";

const panel = "pb-panel p-6 text-center text-sm text-muted-foreground";

/** This device plus one action: end every other signed-in session. Other devices cannot be listed, so none are invented. */
export function SessionsSection({ lastSignIn }: { lastSignIn: string | null }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [device, setDevice] = useState("");
  useEffect(() => {
    const ua = navigator.userAgent;
    const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
    setDevice([browser, os].filter(Boolean).join(" · "));
  }, []);

  async function signOutOthers() {
    setBusy(true);
    const { error } = await supabase.auth.signOut({ scope: "others" });
    setBusy(false);
    setConfirm(false);
    if (error) { toast.error(tx("Other devices could not be signed out. Please try again.")); return; }
    toast.success(tx("Every other device was signed out. This device stays signed in."));
  }

  async function signOutEverywhere() {
    setBusy(true);
    try { await (supabase.rpc as any)("activity_sign_out"); } catch { /* optional */ }
    const { error } = await supabase.auth.signOut({ scope: "global" });
    setBusy(false);
    setConfirmAll(false);
    if (error) toast.error(tx("Your devices could not be signed out. Please try again."));
  }

  return (
    <div className="space-y-4">
      <section className="pb-panel flex items-start gap-3 p-4">
        <MonitorSmartphone className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="text-sm font-bold">{tx("This device")}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{device || tx("Signed in")}</p>
          <p className="mt-2 text-xs text-muted-foreground">{tx("New sign-in alerts are on. When a device we have not seen before signs in to your account, you get a notice in your notifications.")}</p>
          {lastSignIn && <p className="mt-1 text-xs text-muted-foreground">{tx("Last sign-in {{date}}", { date: new Date(lastSignIn).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) })}</p>}
        </div>
      </section>
      <section className="pb-panel p-4">
        <h2 className="text-sm font-bold">{tx("Sign out of other devices")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{tx("Ends your sign-in on every other phone, tablet and computer. Use it if you lost a device or signed in somewhere you no longer trust. A list of individual devices is not available.")}</p>
        {confirm ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => void signOutOthers()}><LogOut className="mr-1.5 size-4" aria-hidden="true" />{busy ? tx("Signing out…") : tx("Yes, sign out other devices")}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(false)}>{tx("Cancel")}</Button>
          </div>
        ) : <Button className="mt-3" size="sm" variant="outline" onClick={() => setConfirm(true)}>{tx("Sign out of other devices")}</Button>}
      </section>
      <section className="pb-panel p-4">
        <h2 className="text-sm font-bold">{tx("Sign out of all devices")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{tx("Ends your sign-in everywhere, including this device. Signing out the usual way only signs out the device you are using.")}</p>
        {confirmAll ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => void signOutEverywhere()}><LogOut className="mr-1.5 size-4" aria-hidden="true" />{busy ? tx("Signing out…") : tx("Yes, sign out all devices")}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmAll(false)}>{tx("Cancel")}</Button>
          </div>
        ) : <Button className="mt-3" size="sm" variant="outline" onClick={() => setConfirmAll(true)}>{tx("Sign out of all devices")}</Button>}
      </section>
    </div>
  );
}

type Muted = { id: string; username: string | null; avatar_url: string | null };

/** Conversations the member muted in Chat, with Unmute. Uses the same record the chat screen writes. */
export function MutedSection({ userId }: { userId: string }) {
  const [rows, setRows] = useState<Muted[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await supabase.from("dm_conversation_settings").select("other_id").eq("user_id", userId).eq("muted", true).order("updated_at", { ascending: false });
      if (!live) return;
      if (error) { setFailed(true); return; }
      const ids = (data ?? []).map((r) => r.other_id);
      const names = ids.length ? await supabase.rpc("public_profiles_by_ids", { _ids: ids }) : { data: [] };
      if (!live) return;
      const byId = new Map(((names.data ?? []) as Array<{ id: string; username: string; avatar_url: string | null }>).map((p) => [p.id, p]));
      setRows(ids.map((id) => ({ id, username: byId.get(id)?.username ?? null, avatar_url: byId.get(id)?.avatar_url ?? null })));
    })();
    return () => { live = false; };
  }, [userId]);

  async function unmute(id: string) {
    setBusy(id);
    const { error } = await supabase.from("dm_conversation_settings").update({ muted: false, updated_at: new Date().toISOString() }).eq("user_id", userId).eq("other_id", id);
    setBusy(null);
    if (error) { toast.error(tx("Could not unmute. Please try again.")); return; }
    setRows((r) => (r ?? []).filter((x) => x.id !== id));
    toast.success(tx("Unmuted"));
  }

  if (failed) return <div className={panel}>{tx("Your muted conversations could not be loaded right now.")}</div>;
  if (!rows) return <div className={panel}>{tx("Loading…")}</div>;
  if (rows.length === 0) return <div className={panel}>{tx("You haven’t muted anyone. You can mute a conversation from its chat menu; the member is not told.")}</div>;
  return (
    <ul className="pb-panel divide-y divide-border">
      {rows.map((r) => (
        <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted">
              {r.avatar_url ? <StorageImage src={r.avatar_url} alt="" className="h-full w-full object-cover" loading="lazy" /> : <UserIcon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{r.username ? `@${r.username}` : tx("Member")}</span>
              <span className="block text-xs text-muted-foreground">{tx("Message alerts are silenced")}</span>
            </span>
          </div>
          <Button variant="outline" size="sm" disabled={busy === r.id} onClick={() => void unmute(r.id)}>{tx("Unmute")}</Button>
        </li>
      ))}
    </ul>
  );
}

type Summary = { followers: boolean; following: boolean; vault: string | null; blocked: number; muted: number };

/** One read-only view of what other people can see, each line linking to where it is changed. Shows a dash when a figure cannot be read. */
export function PrivacyDashboardSection({ userId }: { userId: string }) {
  const [s, setS] = useState<Partial<Summary> | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const [profile, vault, blocked, muted] = await Promise.all([
        supabase.from("profiles").select("show_followers_list, show_following_list").eq("id", userId).maybeSingle(),
        supabase.from("vault_settings").select("visibility").eq("user_id", userId).maybeSingle(),
        supabase.from("user_blocks").select("blocked_id", { count: "exact", head: true }).eq("blocker_id", userId),
        supabase.from("dm_conversation_settings").select("other_id", { count: "exact", head: true }).eq("user_id", userId).eq("muted", true),
      ]);
      if (!live) return;
      const out: Partial<Summary> = {};
      if (!profile.error && profile.data) { out.followers = profile.data.show_followers_list !== false; out.following = profile.data.show_following_list !== false; }
      if (!vault.error) out.vault = (vault.data?.visibility as string | undefined) ?? "private";
      if (!blocked.error && blocked.count != null) out.blocked = blocked.count;
      if (!muted.error && muted.count != null) out.muted = muted.count;
      setS(out);
    })();
    return () => { live = false; };
  }, [userId]);

  if (!s) return <div className={panel}>{tx("Loading…")}</div>;
  const yesNo = (v: boolean | undefined) => (v === undefined ? "—" : v ? tx("Visible to others") : tx("Hidden"));
  const vault = s.vault === undefined ? "—" : s.vault === "public" ? tx("Public") : s.vault === "followers" ? tx("Followers only") : tx("Private");
  const count = (n: number | undefined) => (n === undefined ? "—" : String(n));
  const rows: { label: string; value: string; to: string; search?: { section: "privacy" | "blocked" | "muted" } }[] = [
    { label: "Your followers list", value: yesNo(s.followers), to: "/settings", search: { section: "privacy" } },
    { label: "The list of people you follow", value: yesNo(s.following), to: "/settings", search: { section: "privacy" } },
    { label: "Your Vault", value: vault, to: "/vault" },
    { label: "Accounts you blocked", value: count(s.blocked), to: "/settings", search: { section: "blocked" } },
    { label: "Conversations you muted", value: count(s.muted), to: "/settings", search: { section: "muted" } },
  ];
  return (
    <div className="space-y-3">
      <ul className="pb-panel divide-y divide-border overflow-hidden">
        {rows.map((r) => (
          <li key={r.label}>
            <Link to={r.to as never} {...(r.search ? { search: r.search as never } : {})} className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/60">
              <span className="min-w-0 truncate font-semibold">{tx(r.label)}</span>
              <span className="text-xs font-bold text-muted-foreground">{r.value}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <p className="px-1 text-xs text-muted-foreground">{tx("Purchase prices, Vault values, addresses and payment details are never shown to other members. Each post, story and photo keeps the audience you chose for it.")}</p>
    </div>
  );
}

const DATA_SUBJECT = "Personal data request";

/** Asks Support for a copy of the member's data. One open request at a time; the request is a normal support ticket the member can follow. */
export function DataRequestSection({ userId }: { userId: string }) {
  const [open, setOpen] = useState<{ id: string; created_at: string } | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await supabase.from("support_tickets").select("id, created_at").eq("user_id", userId).eq("subject", DATA_SUBJECT).in("status", ["open", "in_progress"]).order("created_at", { ascending: false }).limit(1);
      if (!live) return;
      if (error) { setFailed(true); return; }
      setOpen(data?.[0] ?? null);
    })();
    return () => { live = false; };
  }, [userId]);

  async function request() {
    if (busy || open) return;
    setBusy(true);
    const { data, error } = await supabase.from("support_tickets").insert({ user_id: userId, category: "account", subject: DATA_SUBJECT, priority: "normal", status: "open" }).select("id, created_at").single();
    setBusy(false);
    if (error || !data) { toast.error(tx("Your request could not be sent. Please try again.")); return; }
    setOpen(data);
    toast.success(tx("Your request was sent to Support."));
  }

  if (failed) return <div className={panel}>{tx("Your requests could not be loaded right now.")}</div>;
  if (open === undefined) return <div className={panel}>{tx("Loading…")}</div>;
  return (
    <section className="pb-panel p-4">
      <h2 className="text-sm font-bold">{tx("Ask for a copy of your personal data")}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{tx("Support confirms it is you and then prepares your account information, orders, messages you sent and content you posted. You can follow the request and reply to it in Help and Support.")}</p>
      {open ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-xs font-semibold text-foreground">{tx("Request sent {{date}} — Support is working on it.", { date: new Date(open.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) })}</p>
          <Button asChild size="sm" variant="outline"><Link to="/support">{tx("Open Help and Support")}</Link></Button>
        </div>
      ) : <Button className="mt-3" size="sm" disabled={busy} onClick={() => void request()}>{busy ? tx("Sending…") : tx("Request my data")}</Button>}
    </section>
  );
}
