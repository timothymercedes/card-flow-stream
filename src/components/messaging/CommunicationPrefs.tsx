/**
 * Per-event, per-channel alert choices, text-message opt-in and messaging privacy.
 * Rendered inside the notification settings panel. Until the database update is applied the
 * section explains that these choices are not available yet instead of pretending to save.
 */
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getSmsAvailability } from "@/lib/commNotify.functions";
import { NOTIFY_EVENTS, eventChannelOn, isMissingSchema, type NotifyChannel, type NotifyEvent } from "@/lib/messaging";
import { messageSoundOn } from "@/lib/messageRules";
import { isActivityVisibility, isMissingActivityStep, type ActivityVisibility } from "@/lib/memberActivity";
import { refreshMemberActivity } from "@/lib/memberActivityStore";
import { tx } from "@/lib/phase2Text";
import { LiveNoticeChoice } from "@/components/live/LiveNoticePrivacy";
import { LIVE_NOTICE_KEY } from "@/lib/liveNoticePreference";

const CHANNELS: { key: NotifyChannel; label: string }[] = [{ key: "push", label: "Push" }, { key: "email", label: "Email" }, { key: "sms", label: "Text" }];

export function CommunicationPrefs({ userId, emailOn, onEmailMaster }: { userId: string; emailOn: boolean; onEmailMaster: (on: boolean) => void }) {
  const db = supabase as any;
  const [ready, setReady] = useState<boolean | null>(null);
  const [events, setEvents] = useState<Record<string, Record<string, boolean>>>({});
  const [sms, setSms] = useState({ enabled: false, consentAt: null as string | null });
  const [smsAvailable, setSmsAvailable] = useState(false);
  const [phone, setPhone] = useState<{ number: string | null; verified: boolean }>({ number: null, verified: false });
  const [privacy, setPrivacy] = useState({ read_receipts: true, show_presence: true });
  // null = the four-choice setting is not available yet (database change not applied): the earlier switch is shown.
  const [activity, setActivity] = useState<{ value: ActivityVisibility; chosen: boolean } | null>(null);
  const [savingActivity, setSavingActivity] = useState(false);
  const checkSms = useServerFn(getSmsAvailability);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const row = await db.from("notification_preferences").select("event_prefs, sms_enabled, sms_consent_at").eq("user_id", userId).maybeSingle();
      if (cancelled) return;
      if (row.error) { setReady(!isMissingSchema(row.error) ? true : false); if (isMissingSchema(row.error)) return; }
      setReady(true);
      setEvents((row.data?.event_prefs as any) ?? {});
      setSms({ enabled: !!row.data?.sms_enabled, consentAt: row.data?.sms_consent_at ?? null });
      const [p, me, avail] = await Promise.all([
        db.from("user_messaging_prefs").select("read_receipts, show_presence").eq("user_id", userId).maybeSingle(),
        db.from("profiles").select("phone, phone_verified").eq("id", userId).maybeSingle(),
        checkSms().catch(() => ({ available: false })),
      ]);
      if (cancelled) return;
      if (p.data) setPrivacy({ read_receipts: p.data.read_receipts !== false, show_presence: p.data.show_presence !== false });
      const mine = await db.rpc("my_activity_visibility");
      if (cancelled) return;
      if (!mine.error && isActivityVisibility(mine.data?.value)) setActivity({ value: mine.data.value, chosen: !!mine.data.chosen });
      setPhone({ number: me.data?.phone ?? null, verified: !!me.data?.phone_verified });
      setSmsAvailable(!!avail.available);
    })();
    return () => { cancelled = true; };
  }, [userId, db, checkSms]);

  async function savePrefs(patch: Record<string, unknown>) {
    // The independent Live consent may have changed in the open room. Never overwrite it with this screen's old snapshot.
    if (patch["event_prefs"]) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const latest = await db.from("notification_preferences").select("event_prefs").eq("user_id", userId).maybeSingle();
        if (latest.error) { toast.error("Your choices could not be saved. Please try again."); return false; }
        const next = { ...(patch["event_prefs"] as Record<string, unknown>) };
        delete next[LIVE_NOTICE_KEY];
        if (latest.data?.event_prefs?.[LIVE_NOTICE_KEY]) next[LIVE_NOTICE_KEY] = latest.data.event_prefs[LIVE_NOTICE_KEY];
        if (!latest.data) {
          const inserted = await db.from("notification_preferences").insert({ user_id: userId, ...patch, event_prefs: next });
          if (!inserted.error) return true;
          if (inserted.error.code === "23505") continue;
          toast.error("Your choices could not be saved. Please try again."); return false;
        }
        const updated = await db.from("notification_preferences").update({ ...patch, event_prefs: next })
          .eq("user_id", userId).filter("event_prefs", "eq", JSON.stringify(latest.data.event_prefs)).select("user_id");
        if (updated.error) { toast.error("Your choices could not be saved. Please try again."); return false; }
        if (updated.data?.length) return true;
      }
      toast.error("Your settings changed elsewhere. Please try again."); return false;
    }
    const { error } = await db.from("notification_preferences").upsert({ user_id: userId, ...patch }, { onConflict: "user_id" });
    if (error) toast.error(error.message);
    return !error;
  }
  async function toggleEvent(event: NotifyEvent, channel: NotifyChannel) {
    const next = { ...events, [event]: { ...(events[event] ?? {}), [channel]: !eventChannelOn(events, event, channel) } };
    const before = events; setEvents(next);
    if (channel === "email" && next[event][channel] && !emailOn) onEmailMaster(true);
    if (!(await savePrefs({ event_prefs: next }))) setEvents(before);
  }
  const soundOn = messageSoundOn(events);
  async function toggleSound() {
    const next = { ...events, chat: { ...(events["chat"] ?? {}), sound: !soundOn } };
    const before = events; setEvents(next);
    if (!(await savePrefs({ event_prefs: next }))) setEvents(before);
  }
  async function toggleSms() {
    if (!sms.enabled) {
      if (!window.confirm("Turn on text message alerts? Message and data rates may apply. You can turn this off here any time, or reply STOP to any text.")) return;
      const at = new Date().toISOString();
      if (await savePrefs({ sms_enabled: true, sms_consent_at: at })) setSms({ enabled: true, consentAt: at });
    } else if (await savePrefs({ sms_enabled: false })) setSms({ ...sms, enabled: false });
  }
  async function togglePrivacy(key: "read_receipts" | "show_presence") {
    const next = { ...privacy, [key]: !privacy[key] }; const before = privacy; setPrivacy(next);
    const { error } = await db.from("user_messaging_prefs").upsert({ user_id: userId, ...next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) { setPrivacy(before); toast.error(error.message); }
  }

  async function chooseActivity(value: ActivityVisibility) {
    if (!activity || savingActivity || value === activity.value) return;
    const before = activity; setActivity({ value, chosen: true }); setSavingActivity(true);
    const { error } = await db.rpc("set_activity_visibility", { _value: value });
    setSavingActivity(false);
    if (error) { setActivity(before); toast.error(isMissingActivityStep(error) ? tx("This setting is not available yet.") : tx("Your choice could not be saved. Please try again.")); return; }
    setPrivacy((p) => ({ ...p, show_presence: value !== "nobody" }));
    refreshMemberActivity(userId);
  }
  const activityChoices: { value: ActivityVisibility; label: string; help: string }[] = [
    { value: "everyone", label: tx("Everyone"), help: tx("Any signed-in member can see when you are active.") },
    { value: "followers", label: tx("Approved Followers"), help: tx("Only members who follow you can see when you are active.") },
    { value: "mutual", label: tx("Mutual Followers"), help: tx("Only members you follow who also follow you can see when you are active.") },
    { value: "nobody", label: tx("Nobody"), help: tx("No activity indicator is shown on your picture. You are not shown as offline.") },
  ];

  if (ready === null) return null;
  if (!ready) return (
    <div className="rounded-xl bg-card p-4">
      <p className="text-sm font-bold">Message alerts and privacy</p>
      <p className="mt-1 text-xs text-muted-foreground">Choices for each kind of alert, text messages, read receipts and online status turn on after the pending update is approved.</p>
    </div>
  );
  const smsUsable = smsAvailable && phone.verified;

  return (
    <>
      <div className="rounded-xl bg-card p-4"><p className="mb-2 text-sm font-bold">Live notice privacy</p><LiveNoticeChoice userId={userId} /></div>
      <div className="rounded-xl bg-card p-4">
        <p className="text-sm font-bold">Choose alerts for each activity</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Messages alert you in Chat with their own count; everything else shows in the bell. Pick which ones also reach you by push, email or text. Quiet hours and Do Not Disturb apply to all three.</p>
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_repeat(3,3rem)] items-center gap-y-2 text-xs">
          <span />
          {CHANNELS.map((c) => <span key={c.key} className="text-center font-bold text-muted-foreground">{c.label}</span>)}
          {NOTIFY_EVENTS.map((ev) => (
            <div key={ev.key} className="contents">
              <span className="min-w-0 pr-2 text-sm">{ev.label}</span>
              {CHANNELS.map((c) => {
                const on = eventChannelOn(events, ev.key, c.key);
                const off = c.key === "sms" && (!sms.enabled || !smsUsable);
                return (
                  <span key={c.key} className="flex justify-center">
                    <input type="checkbox" checked={on && !off} disabled={off} onChange={() => toggleEvent(ev.key, c.key)}
                      aria-label={`${ev.label} by ${c.label.toLowerCase()}`} className="h-4 w-4 accent-[var(--color-primary)] disabled:opacity-30" />
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        {!emailOn && <p className="mt-3 text-[11px] text-muted-foreground">Email alerts are off. Ticking an email box turns them on; every email includes how to stop them.</p>}
      </div>

      <div className="rounded-xl bg-card p-2">
        <button onClick={toggleSound} role="switch" aria-checked={soundOn} className="flex w-full items-start justify-between gap-3 p-3 text-left">
          <span className="flex-1"><span className="block text-sm font-bold">Message sound</span><span className="mt-0.5 block text-[11px] text-muted-foreground">A short chime when a new message arrives while PullBid Live is open. It is separate from other alerts and stays silent in quiet hours and Do Not Disturb.</span></span>
          <span className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition ${soundOn ? "bg-primary" : "bg-muted-foreground/30"}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${soundOn ? "left-[18px]" : "left-0.5"}`} />
          </span>
        </button>
      </div>

      <div className="rounded-xl bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold">Text message alerts</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {!smsAvailable ? "Text messages are not set up for PullBid Live yet, so nothing will be sent by text."
                : !phone.verified ? "Add and verify a phone number in your account to receive texts."
                : `Texts go to ${phone.number}. Reply STOP to any text to opt out.`}
            </p>
          </div>
          <button onClick={toggleSms} disabled={!smsUsable && !sms.enabled}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-40 ${sms.enabled ? "bg-muted text-foreground" : "bg-primary text-primary-foreground"}`}>
            {sms.enabled ? "Turn off" : "Turn on"}
          </button>
        </div>
      </div>

      <div className="divide-y divide-border rounded-xl bg-card p-2">
        <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Messaging privacy</p>
        {([
          ["read_receipts", "Read receipts", "When off, people can't see when you read their messages, and you can't see when they read yours."],
          ["show_presence", "Show when I'm online", "When off, nobody sees your online or last-active status, and you don't see theirs."],
        ] as const).filter(([key]) => key !== "show_presence" || !activity).map(([key, label, help]) => (
          <button key={key} onClick={() => togglePrivacy(key)} role="switch" aria-checked={privacy[key]} className="flex w-full items-start justify-between gap-3 p-3 text-left">
            <span className="flex-1"><span className="block text-sm">{label}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{help}</span></span>
            <span className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition ${privacy[key] ? "bg-primary" : "bg-muted-foreground/30"}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${privacy[key] ? "left-[18px]" : "left-0.5"}`} />
            </span>
          </button>
        ))}
      </div>

      {activity && (
        <div className="rounded-xl bg-card p-2" role="radiogroup" aria-label={tx("Activity Status")} data-testid="activity-status-setting">
          <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{tx("Activity Status")}</p>
          <p className="px-3 pb-2 text-[11px] text-muted-foreground">{tx("Who can see the small dot on your picture: green when you are active, yellow when you were active recently, gray when you are offline. A public live show always shows as LIVE.")}</p>
          <div className="divide-y divide-border">
            {activityChoices.map((c) => (
              <button key={c.value} type="button" role="radio" aria-checked={activity.value === c.value} disabled={savingActivity} onClick={() => void chooseActivity(c.value)} className="flex w-full items-start gap-3 p-3 text-left disabled:opacity-60">
                <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${activity.value === c.value ? "border-primary" : "border-muted-foreground/40"}`} aria-hidden="true">{activity.value === c.value && <span className="size-2 rounded-full bg-primary" />}</span>
                <span className="min-w-0 flex-1"><span className="block text-sm">{c.label}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{c.help}</span></span>
              </button>
            ))}
          </div>
          {!activity.chosen && <p className="px-3 pb-2 pt-1 text-[11px] text-muted-foreground">{tx("You have not chosen yet. This is the starting choice for your kind of profile.")}</p>}
        </div>
      )}
    </>
  );
}
