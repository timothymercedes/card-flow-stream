// Security & Sign-In: one place for quick sign-in, passkeys, this device's sign-in choices, recognised devices and
// active sessions. Every part works on records that already exist; nothing here stores a password or biometric data.
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fingerprint, KeyRound, MonitorSmartphone, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { finishPasskeyRegistration, startPasskeyRegistration } from "@/lib/passkeys.functions";
import type { DeviceKind } from "@/lib/passkeyWording";
import { tx } from "@/lib/phase2Text";
import { createPasskey, deviceCanVerify } from "@/lib/quickSignIn";
import { keepSignedIn, quickSignInCredential, rememberedUsername, setKeepSignedIn, setQuickSignInCredential, setQuickSignInDeclined, setRememberedUsername } from "@/lib/signInPreferences";
import { forgetTrustedDeviceFn, listTrustedDevicesFn } from "@/lib/trustedDevices.functions";
import type { TrustedDevice } from "@/lib/trustedDevices";
import { currentDeviceKind, quickSignInName, unlockName } from "@/components/SignInExtras";
import { SessionsSection } from "@/components/settings/SafetySections";

type Passkey = { id: string; credential_id: string; label: string | null; created_at: string; last_used_at: string | null };
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
const thisDeviceId = (): string | null => { try { const v = localStorage.getItem("pb_device_id"); return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null; } catch { return null; } };

export function SecuritySignInSection({ userId, username, lastSignIn }: { userId: string; username: string; lastSignIn: string | null }) {
  const start = useServerFn(startPasskeyRegistration), finish = useServerFn(finishPasskeyRegistration);
  const listDevices = useServerFn(listTrustedDevicesFn), forgetDevice = useServerFn(forgetTrustedDeviceFn);
  const [kind, setKind] = useState<DeviceKind>("other");
  const [canVerify, setCanVerify] = useState<boolean | null>(null);
  const [quickId, setQuickId] = useState<string | null>(null);
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [passkeysFailed, setPasskeysFailed] = useState(false);
  const [devices, setDevices] = useState<TrustedDevice[] | null>(null);
  const [devicesFailed, setDevicesFailed] = useState(false);
  const [remembered, setRemembered] = useState<string | null>(null);
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const loadPasskeys = useCallback(async () => {
    const { data, error } = await supabase.from("webauthn_credentials").select("id,credential_id,label,created_at,last_used_at").eq("user_id", userId).order("created_at", { ascending: false });
    setPasskeysFailed(!!error);
    if (!error) setPasskeys((data ?? []) as Passkey[]);
  }, [userId]);
  const loadDevices = useCallback(async () => {
    try { setDevices((await listDevices({ data: { deviceId: thisDeviceId() } })).devices); setDevicesFailed(false); }
    catch { setDevicesFailed(true); }
  }, [listDevices]);

  useEffect(() => {
    setKind(currentDeviceKind());
    setQuickId(quickSignInCredential(userId));
    setRemembered(rememberedUsername());
    setKeep(keepSignedIn());
    void deviceCanVerify().then(setCanVerify);
    void loadPasskeys(); void loadDevices();
  }, [userId, loadPasskeys, loadDevices]);

  // Quick sign-in counts as on only while its passkey still exists on the account.
  const quickOn = !!quickId && (passkeys === null || passkeys.some((p) => p.credential_id === quickId));

  async function addPasskey(onThisDevice: boolean) {
    setBusy(onThisDevice ? "quick" : "add");
    try {
      const id = await createPasskey(start, finish, username, onThisDevice);
      if (onThisDevice) { setQuickSignInCredential(userId, id); setQuickSignInDeclined(userId, false); setQuickId(id); }
      toast.success(onThisDevice ? tx("Quick sign-in is on for this device.") : tx("Passkey added."));
      await loadPasskeys();
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message !== "cancelled") toast.error(message.startsWith("This device already") ? tx("This device already has a passkey for your account. Use it on the sign-in screen.") : tx("The passkey could not be added. Please try again."));
    } finally { setBusy(null); }
  }
  async function removePasskey(p: Passkey) {
    setBusy(p.id);
    const { error } = await supabase.from("webauthn_credentials").delete().eq("id", p.id).eq("user_id", userId);
    setBusy(null); setConfirm(null);
    if (error) { toast.error(tx("The passkey could not be removed. Please try again.")); return; }
    if (p.credential_id === quickId) { setQuickSignInCredential(userId, null); setQuickId(null); }
    toast.success(tx("Passkey removed. It can no longer sign in to your account."));
    await loadPasskeys();
  }
  async function turnQuickOff() {
    const own = passkeys?.find((p) => p.credential_id === quickId);
    if (own) { await removePasskey(own); return; }
    setQuickSignInCredential(userId, null); setQuickId(null);
  }
  async function removeDevice(d: TrustedDevice) {
    setBusy(d.id);
    try {
      await forgetDevice({ data: { ref: d.id, deviceId: thisDeviceId() } });
      toast.success(tx("Device removed. If it signs in again, you will be told."));
      await loadDevices();
    } catch { toast.error(tx("The device could not be removed. Please try again.")); }
    finally { setBusy(null); setConfirm(null); }
  }

  return (
    <div className="space-y-4" data-testid="security-signin">
      <section className="pb-panel p-4" aria-labelledby="sec-quick">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h2 id="sec-quick" className="flex items-center gap-2 text-sm font-bold"><Fingerprint className="size-4 shrink-0 text-primary" aria-hidden="true" />{quickSignInName(kind)}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{tx("Use {{method}} to sign in on this device instead of typing your password.", { method: unlockName(kind) })} {tx("Your device does the check. PullBid Live never receives or stores your fingerprint, face or password.")}</p>
          </div>
          <Switch data-testid="quick-switch" aria-labelledby="sec-quick" checked={quickOn} disabled={busy !== null || (canVerify === false && !quickOn) || (quickOn && passkeys === null)} onCheckedChange={(on) => void (on ? addPasskey(true) : turnQuickOff())} />
        </div>
        {canVerify === false && !quickOn && <p className="mt-2 text-xs text-muted-foreground" role="status">{tx("This device or browser has no fingerprint, face or screen lock that websites can use. Set one up on the device, or update the app, then come back here.")}</p>}
        {quickOn && <p className="mt-2 text-xs text-primary">{tx("On for this device.")}</p>}
      </section>

      <section className="pb-panel p-4" aria-labelledby="sec-passkeys">
        <h2 id="sec-passkeys" className="flex items-center gap-2 text-sm font-bold"><KeyRound className="size-4 shrink-0 text-primary" aria-hidden="true" />{tx("Passkeys")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{tx("Each passkey signs in to your account without a password. Remove any you no longer use or do not recognise.")}</p>
        {passkeysFailed && <p className="mt-3 text-xs text-destructive" role="alert">{tx("Your passkeys could not be loaded. Please try again.")}</p>}
        {!passkeysFailed && passkeys === null && <p className="mt-3 text-xs text-muted-foreground">{tx("Loading…")}</p>}
        {passkeys?.length === 0 && <p className="mt-3 text-xs text-muted-foreground">{tx("No passkeys yet.")}</p>}
        <ul className="mt-2 divide-y divide-border">
          {passkeys?.map((p) => (
            <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{p.label || tx("Passkey")}{p.credential_id === quickId && <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{tx("This device")}</span>}</p>
                <p className="text-xs text-muted-foreground">{tx("Added {{date}}", { date: day(p.created_at) })} · {p.last_used_at ? tx("Last used {{date}}", { date: day(p.last_used_at) }) : tx("Not used yet")}</p>
              </div>
              {confirm === p.id
                ? <span className="flex gap-2"><Button size="sm" variant="destructive" className="min-h-11" disabled={busy !== null} onClick={() => void removePasskey(p)}>{tx("Yes, remove")}</Button><Button size="sm" variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => setConfirm(null)}>{tx("Cancel")}</Button></span>
                : <Button size="sm" variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => setConfirm(p.id)}>{tx("Remove")}</Button>}
            </li>
          ))}
        </ul>
        <Button className="mt-3 min-h-11" size="sm" variant="outline" disabled={busy !== null} onClick={() => void addPasskey(false)}>{busy === "add" ? tx("Waiting for your device…") : tx("Add a passkey")}</Button>
      </section>

      <section className="pb-panel p-4" aria-labelledby="sec-screen">
        <h2 id="sec-screen" className="flex items-center gap-2 text-sm font-bold"><UserRound className="size-4 shrink-0 text-primary" aria-hidden="true" />{tx("Sign-in screen on this device")}</h2>
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{tx("Remembered username")}</p>
            <p className="truncate text-xs text-muted-foreground" data-testid="remembered-username">{remembered ?? tx("None. Tick “Remember username” the next time you sign in.")}</p>
          </div>
          {remembered && <Button size="sm" variant="outline" className="min-h-11" onClick={() => { setRememberedUsername(null); setRemembered(null); toast.success(tx("Username forgotten on this device.")); }}>{tx("Forget")}</Button>}
        </div>
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border pt-3">
          <div className="min-w-0">
            <p id="sec-keep" className="text-sm font-semibold">{tx("Keep me signed in")}</p>
            <p className="text-xs text-muted-foreground">{keep ? tx("You stay signed in on this device until you sign out.") : tx("You are signed out on this device when you close the browser or app.")}</p>
          </div>
          <Switch data-testid="keep-switch" aria-labelledby="sec-keep" checked={keep} onCheckedChange={(on) => {
            if (setKeepSignedIn(on)) setKeep(on);
            else toast.error(tx("This browser can't end your sign-in when it closes, so you stay signed in until you sign out."));
          }} />
        </div>
      </section>

      <section className="pb-panel p-4" aria-labelledby="sec-devices">
        <h2 id="sec-devices" className="flex items-center gap-2 text-sm font-bold"><MonitorSmartphone className="size-4 shrink-0 text-primary" aria-hidden="true" />{tx("Recognised devices")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{tx("Devices that signed in to your account. A recognised device does not trigger a new sign-in alert. Remove one you no longer use or do not recognise: its next sign-in is announced to you. To end its sign-in now, use “Sign out of other devices” below.")}</p>
        {devicesFailed && <p className="mt-3 text-xs text-destructive" role="alert">{tx("Your devices could not be loaded. Please try again.")}</p>}
        {!devicesFailed && devices === null && <p className="mt-3 text-xs text-muted-foreground">{tx("Loading…")}</p>}
        {devices?.length === 0 && <p className="mt-3 text-xs text-muted-foreground">{tx("No devices recorded yet. This device appears after a few seconds of use.")}</p>}
        <ul className="mt-2 divide-y divide-border" data-testid="trusted-devices">
          {devices?.map((d) => (
            <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{d.label ?? tx("Browser or app")}{d.current && <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{tx("This device")}</span>}</p>
                <p className="text-xs text-muted-foreground">{tx("First seen {{date}}", { date: day(d.firstSeen) })} · {tx("Last seen {{date}}", { date: day(d.lastSeen) })}{d.country ? ` · ${d.country}` : ""}</p>
              </div>
              {!d.current && (confirm === d.id
                ? <span className="flex gap-2"><Button size="sm" variant="destructive" className="min-h-11" disabled={busy !== null} onClick={() => void removeDevice(d)}>{tx("Yes, remove")}</Button><Button size="sm" variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => setConfirm(null)}>{tx("Cancel")}</Button></span>
                : <Button size="sm" variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => setConfirm(d.id)}>{tx("Remove")}</Button>)}
            </li>
          ))}
        </ul>
      </section>

      <SessionsSection lastSignIn={lastSignIn} />
    </div>
  );
}
