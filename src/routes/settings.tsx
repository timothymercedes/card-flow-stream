import { StorageImage } from '@/components/StorageMedia';
import { GroupInvitePrivacy } from "@/components/messaging/GroupInbox";
import { PageTitle } from "@/components/PageKit";
import { Settings as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Search, Globe, Accessibility as A11yIcon, Store, Bell, ShieldCheck, CreditCard, User as UserIcon, MapPin, Sparkles } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { SUPPORTED_LANGUAGES } from "@/i18n";
import { writeA11yLocal, readA11yLocal } from "@/components/A11yClassSync";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { groupSettings, searchSettings, visibleSettings, type SettingsEntry } from "@/lib/settingsCenter";
import { NotificationSettings } from "@/components/NotificationSettings";
import { ShippingAddressForm } from "@/components/ShippingAddressForm";
import { DeleteAccountSection } from "@/components/DeleteAccountSection";
import { useTour } from "@/components/MascotGuide";
import { DataRequestSection, MutedSection, PrivacyDashboardSection } from "@/components/settings/SafetySections";
import { SecuritySignInSection } from "@/components/settings/SecuritySignInSection";
import { TestingProgramCard } from "@/components/TestingProgramCard";
import { PrivacyIdentitySettings } from '@/components/identity/PrivacyIdentitySettings';
import { DiscoveryPreferencesSection } from '@/components/settings/DiscoveryPreferencesSection';
import { DepartmentInterestPicker } from '@/components/DepartmentInterestPicker';
import { CommunityActivityPreferencesSection } from '@/components/settings/CommunityActivityPreferencesSection';
import { FlexPreferencesSection } from '@/components/settings/FlexPreferencesSection';
import { DeactivateAccountSection } from '@/components/settings/DeactivateAccountSection';
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { BACKGROUND_AUDIO_KEY, backgroundAudioAllowed } from "@/lib/liveSession";
import { EmailChangeCard } from "@/components/settings/EmailChangeCard";

const SECTION_KEYS = ["messaging", "account", "shipping", "notifications", "language", "privacy", "payment", "accessibility", "seller", "tutorials", "interests", "community-activity", "blocked", "policies", "sessions", "muted", "privacy-dashboard", "data-requests", "flex", "deactivate", "security"] as const;

export const Route = createFileRoute("/settings")({
  // Optional: lets other screens open a specific section (e.g. messaging privacy) without changing existing links.
  validateSearch: (s: Record<string, unknown>): { section?: Section } => {
    const v = s["section"];
    return typeof v === "string" && (SECTION_KEYS as readonly string[]).includes(v) ? { section: v as Section } : {};
  },
  head: () => ({ meta: [{ title: "Settings & Privacy — PullBid Live" }, {name:'description',content:'Search and manage your PullBid Live account, privacy, notifications, shopping, safety and data settings in one place.'}, {property:'og:title',content:'Settings & Privacy — PullBid Live'}, {property:'og:description',content:'Manage your account and discovery preferences.'}, {property:'og:type',content:'website'}, {name:'twitter:card',content:'summary_large_image'}] }),
  component: SettingsPage,
});

type Section = (typeof SECTION_KEYS)[number];

function SettingsPage() {
  useTxLanguage();
  const { user, profile } = useAuth();
  const { t, i18n } = useTranslation();
  const section = Route.useSearch().section;
  const [query, setQuery] = useState("");

  if (!user) {
    return (
      <AppShell>
        <div className="p-8 text-center text-sm">
          <p>{tx("Please sign in.")}</p>
          <Link to="/auth" search={{ returnTo: "/settings" }} className="mt-3 inline-block text-primary text-xs font-bold">{tx("Sign in")}</Link>
        </div>
      </AppShell>
    );
  }

  const isSeller = !!profile?.is_seller;
  const entries = visibleSettings({ isSeller });
  const groups = groupSettings(searchSettings(entries, query));
  // Older links and sign-in alerts open "sessions"; it is part of Security & Sign-In now.
  const shown = section === "sessions" ? "security" : section;
  const current = shown ? entries.find((e) => e.target.kind === "section" && e.target.section === shown) : undefined;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl px-4 py-4 space-y-4">
        <div className="pb-hero p-4 sm:p-5">
          <PageTitle icon={HeroIcon} tone="primary" title={<>Settings &amp; Privacy</>} subtitle={section ? (current?.label ?? t("settings.title")) : tx("Everything about your account, in one place.")} />
        </div>

        {!section && (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" aria-label={tx("Search settings")} placeholder={tx("Search settings")} value={query} maxLength={80} onChange={(e) => setQuery(e.target.value)} className="h-11 rounded-full pl-9" />
            </div>
            {groups.length === 0 && <div className="pb-panel p-6 text-center text-sm text-muted-foreground">{tx("No settings match “{{query}}”.", { query: query.trim() })}</div>}
            {groups.map((g) => (
              <section key={g.key} aria-labelledby={`settings-${g.key}`}>
                <h2 id={`settings-${g.key}`} className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-gold">{tx(g.title)}</h2>
                <ul className="pb-panel divide-y divide-border overflow-hidden">
                  {g.items.map((e) => <li key={e.key}><EntryRow entry={e} /></li>)}
                </ul>
              </section>
            ))}
          </>
        )}

        {section && (
          <Link to="/settings" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" /> All settings
          </Link>
        )}

        {section === "language" && <LanguageSection />}
        {section === "interests" && profile && <><DiscoveryPreferencesSection /><DepartmentInterestPicker detailed key={profile.id}/></>}
        {section === "community-activity" && <CommunityActivityPreferencesSection userId={user.id} />}
        {section === "accessibility" && <AccessibilitySection />}
        {section === "seller" && (isSeller ? <SellerSection /> : <ComingSoon label={tx("Seller settings open once your seller account is approved")} />)}
        {section === "account" && <><AccountSection /><TestingProgramCard /></>}
        {section === "shipping" && <ShippingAddressForm />}
        {section === "notifications" && <NotificationSettings />}
        {section === "privacy" && <PrivacyIdentitySettings userId={user.id} />}
        {section === "messaging" && <MessagingSection userId={user.id} />}
        {section === "payment" && <PaymentSection />}
        {section === "tutorials" && <TutorialsSection />}
        {section === "blocked" && <BlockedSection userId={user.id} />}
        {section === "policies" && <PoliciesSection />}
        {shown === "security" && <SecuritySignInSection userId={user.id} username={profile?.username || user.email || "member"} lastSignIn={user.last_sign_in_at ?? null} />}
        {section === "muted" && <MutedSection userId={user.id} />}
        {section === "privacy-dashboard" && <PrivacyDashboardSection userId={user.id} />}
        {section === "data-requests" && <DataRequestSection userId={user.id} />}
        {section === "flex" && <FlexPreferencesSection userId={user.id} />}
        {section === "deactivate" && <DeactivateAccountSection userId={user.id} />}
      </div>
    </AppShell>
  );
}

function EntryRow({ entry }: { entry: SettingsEntry }) {
  const text = (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-semibold">{tx(entry.label)}</span>
      <span className="block truncate text-xs text-muted-foreground">{tx(entry.summary)}</span>
    </span>
  );
  const row = "flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left";
  const target = entry.target;
  if (target.kind === "unavailable") {
    return <div aria-disabled="true" className={`${row} opacity-60`}>{text}<span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">{tx(target.note)}</span></div>;
  }
  const arrow = <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (target.kind === "section") {
    return <Link to="/settings" search={{ section: target.section as Section }} className={`${row} hover:bg-muted/60`}>{text}{arrow}</Link>;
  }
  return <Link to={target.to as never} className={`${row} hover:bg-muted/60`}>{text}{arrow}</Link>;
}

type BlockedRow = { id: string; username: string | null; avatar_url: string | null; since: string };

function BlockedSection({ userId }: { userId: string }) {
  const [rows, setRows] = useState<BlockedRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await supabase.from("user_blocks").select("blocked_id, created_at").eq("blocker_id", userId).order("created_at", { ascending: false }).limit(200);
      if (!live) return;
      if (error) { setFailed(true); return; }
      const ids = (data ?? []).map((r) => r.blocked_id);
      const names = ids.length ? await supabase.rpc("public_profiles_by_ids", { _ids: ids }) : { data: [] };
      if (!live) return;
      const byId = new Map(((names.data ?? []) as Array<{ id: string; username: string; avatar_url: string | null }>).map((p) => [p.id, p]));
      setRows((data ?? []).map((r) => ({ id: r.blocked_id, username: byId.get(r.blocked_id)?.username ?? null, avatar_url: byId.get(r.blocked_id)?.avatar_url ?? null, since: r.created_at })));
    })();
    return () => { live = false; };
  }, [userId]);

  async function unblock(id: string) {
    setBusy(id);
    const { error } = await supabase.from("user_blocks").delete().eq("blocker_id", userId).eq("blocked_id", id);
    setBusy(null);
    if (error) { toast.error(tx("Could not unblock. Please try again.")); return; }
    setRows((r) => (r ?? []).filter((x) => x.id !== id));
    toast.success(tx("Unblocked"));
  }

  if (failed) return <div className="pb-panel p-6 text-center text-sm text-muted-foreground">{tx("Your blocked accounts could not be loaded right now.")}</div>;
  if (!rows) return <div className="pb-panel p-6 text-center text-sm text-muted-foreground">{tx("Loading…")}</div>;
  if (rows.length === 0) return <div className="pb-panel p-6 text-center text-sm text-muted-foreground">{tx("You haven’t blocked anyone. You can block a member from their chat or story.")}</div>;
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
              <span className="block text-xs text-muted-foreground">{tx("Blocked {{date}}", { date: new Date(r.since).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) })}</span>
            </span>
          </div>
          <Button variant="outline" size="sm" disabled={busy === r.id} onClick={() => void unblock(r.id)}>{tx("Unblock")}</Button>
        </li>
      ))}
    </ul>
  );
}

const POLICY_LINKS = [
  { to: "/legal/tos", label: "Terms of Service" },
  { to: "/legal/privacy", label: "Privacy Policy" },
  { to: "/legal/community-guidelines", label: "Community Guidelines" },
  { to: "/legal/important-notice", label: "Important Notice" },
  { to: "/legal/buyer-terms", label: "Buyer Terms" },
  { to: "/legal/seller-agreement", label: "Seller Agreement" },
  { to: "/legal/seller-host-agreement", label: "Seller Host Agreement" },
  { to: "/legal/account-deletion", label: "Account Deletion Policy" },
] as const;

function PoliciesSection() {
  return (
    <ul className="pb-panel divide-y divide-border overflow-hidden">
      {POLICY_LINKS.map((l) => (
        <li key={l.to}>
          <Link to={l.to} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 text-sm font-semibold hover:bg-muted/60">
            {tx(l.label)}<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function LanguageSection() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  async function pick(code: string) {
    if (busy) return;
    setBusy(true);
    await i18n.changeLanguage(code);
    if (user) {
      await supabase.from("profiles").update({ preferred_language: code }).eq("id", user.id);
    }
    toast.success(t("settings.saved"));
    setBusy(false);
  }

  return (
    <div className="pb-panel p-4 space-y-3">
      <p className="text-sm font-bold">{t("settings.language_label")}</p>
      <p className="text-xs text-muted-foreground">{t("settings.language_help")}</p>
      <div className="grid grid-cols-2 gap-2">
        {SUPPORTED_LANGUAGES.map(l => (
          <button key={l.code} onClick={() => pick(l.code)}
            className={`flex items-center gap-2 rounded-lg p-2.5 text-left text-sm ${i18n.language?.startsWith(l.code) ? "bg-primary/15 ring-1 ring-primary text-foreground" : "bg-muted hover:bg-muted/70"}`}>
            <span className="text-lg">{l.flag}</span>
            <span className="font-semibold">{l.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function AccessibilitySection() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [s, setS] = useState(() => readA11yLocal());
  const [liveBackground, setLiveBackground] = useState(true);
  useEffect(() => { setLiveBackground(backgroundAudioAllowed(window.localStorage)); }, []);

  async function toggle(key: keyof typeof s) {
    const next = { ...s, [key]: !s[key] };
    setS(next);
    writeA11yLocal(next);
    if (user) {
      await supabase.from("profiles").update({ a11y_settings: next }).eq("id", user.id);
    }
  }

  const rows: { key: keyof typeof s; label: string }[] = [
    { key: "large_text", label: t("settings.a11y_large_text") },
    { key: "high_contrast", label: t("settings.a11y_high_contrast") },
    { key: "reduced_motion", label: t("settings.a11y_reduced_motion") },
    { key: "captions_default", label: t("settings.a11y_captions_default") },
  ];

  return (
    <div className="pb-panel p-2 divide-y divide-border">
      <button onClick={() => { const next = !liveBackground; setLiveBackground(next); try { window.localStorage.setItem(BACKGROUND_AUDIO_KEY, next ? "on" : "off"); } catch { /* storage unavailable */ } }}
        role="switch" aria-checked={liveBackground} className="flex w-full items-center justify-between gap-3 p-3 text-left">
        <span className="min-w-0 text-sm">{tx("Keep live show sound playing in the background")}
          <span className="block text-xs text-muted-foreground">{tx("When you switch apps or lock your phone, where your device allows it. Saved on this device. Bids are never placed for you.")}</span>
        </span>
        <span className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${liveBackground ? "bg-primary" : "bg-muted-foreground/30"}`}>
          <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${liveBackground ? "left-[18px]" : "left-0.5"}`} />
        </span>
      </button>
      {rows.map(r => (
        <button key={r.key} onClick={() => toggle(r.key)}
          className="flex w-full items-center justify-between p-3 text-left">
          <span className="text-sm">{r.label}</span>
          <span className={`relative inline-flex h-5 w-9 rounded-full transition ${s[r.key] ? "bg-primary" : "bg-muted-foreground/30"}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${s[r.key] ? "left-[18px]" : "left-0.5"}`} />
          </span>
        </button>
      ))}
    </div>
  );
}

function SellerSection() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const p = profile as any;
  const [name, setName] = useState(p?.shop_name || "");
  const [busy, setBusy] = useState(false);
  const changes = p?.shop_name_changes ?? 0;
  const locked = changes >= 1 && !!p?.shop_name;

  async function save() {
    if (!name.trim() || name.trim() === p?.shop_name) return;
    setBusy(true);
    const { error } = await (supabase.rpc as any)("change_shop_name", { _new_name: name.trim() });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("settings.saved"));
    setTimeout(() => window.location.reload(), 800);
  }

  return (
    <div className="space-y-4">
      <div className="pb-panel p-4 space-y-3">
        <p className="text-sm font-bold">{t("settings.shop_name")}</p>
        <p className="text-xs text-muted-foreground">{t("settings.shop_name_help")}</p>
        <input value={name} onChange={e => setName(e.target.value)} disabled={locked}
          className="w-full rounded-lg bg-input px-3 py-2 text-sm disabled:opacity-50" maxLength={30} />
        <button onClick={save} disabled={busy || locked || !name.trim() || name.trim() === p?.shop_name}
          className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-40">
          {locked ? tx("Already used your one change") : t("settings.shop_name_change")}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
        <p className="min-w-0 text-sm">{tx("Design your store: logo, banner, colours, layout, featured products and collections.")}</p>
        <Link to="/store-editor" className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">{tx("Open Store Editor")}</Link>
      </div>
    </div>
  );
}

function AccountSection() {
  const { user } = useAuth();
  return (
    <div className="space-y-4">
      <EmailChangeCard />
      <div className="pb-panel p-4 space-y-2 text-sm">
        <Link to="/profile" className="inline-block text-xs font-bold text-primary">{tx("Edit profile →")}</Link>
      </div>
      <DeleteAccountSection />
    </div>
  );
}

function PaymentSection() {
  return (
    <div className="pb-panel p-4 space-y-2 text-sm">
      <p>{tx("Manage saved payment methods at checkout.")}</p>
      <Link to="/payouts" className="inline-block text-xs font-bold text-primary">{tx("Seller payouts →")}</Link>
      <Link to="/appeals" className="inline-block text-xs font-bold text-primary">{tx("Account limits & appeals →")}</Link>
    </div>
  );
}

function TutorialsSection() {
  const { resetAllSeen } = useTour();
  return (
    <div className="pb-panel p-4 space-y-3 text-sm">
      <div>
        <h3 className="font-bold">{tx("Tutorials & guided tours")}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{tx("Replay onboarding mascots and feature walkthroughs you previously dismissed.")}</p>
      </div>
      <button
        onClick={() => { resetAllSeen(); toast.success(tx("Tutorials reset — they'll appear again as you browse.")); }}
        className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90"
      >
        Reset all tutorials
      </button>
      <Link to="/tutorials" className="block text-xs font-bold text-primary">{tx("Browse all tutorials →")}</Link>
    </div>
  );
}

function ComingSoon({ label }: { label: string }) {
  return <div className="pb-panel p-6 text-center text-xs text-muted-foreground">{label} — coming soon.</div>;
}

/** Messaging preferences: who may invite the member to groups, plus where message alerts are managed. */
function MessagingSection({ userId }: { userId: string }) {
  return (
    <div className="space-y-3">
      <GroupInvitePrivacy userId={userId} />
      <section className="pb-panel grid gap-2 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <span><span className="font-semibold">{tx("Message alerts and sounds")}</span><span className="block text-xs text-muted-foreground">{tx("Push, email and sound choices for private and group messages.")}</span></span>
        <Link to="/settings" search={{ section: "notifications" }} className="rounded-lg bg-muted px-3 py-2 text-center text-xs font-bold hover:bg-muted/70">{tx("Open notification settings")}</Link>
      </section>
    </div>
  );
}
