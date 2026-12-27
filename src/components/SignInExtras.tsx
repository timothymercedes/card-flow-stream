import { useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Fingerprint } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { nativePlatform } from "@/lib/capacitor";
import { finishPasskeyRegistration, startPasskeyRegistration } from "@/lib/passkeys.functions";
import { NATIVE_OAUTH_STATE_KEY } from "@/lib/nativeOAuthReturn";
import { deviceKind, type DeviceKind } from "@/lib/passkeyWording";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { createPasskey, deviceCanVerify } from "@/lib/quickSignIn";
import { keepSignedIn, markOpen, markedOpen, openingAddress, opensWithSignIn, quickOfferAt, quickSignInCredential, quickSignInDeclined, quickSignInOffer, sessionShouldEnd, setQuickOffer, setQuickSignInCredential, setQuickSignInDeclined } from "@/lib/signInPreferences";

/** The device's own way of confirming the person, in the member's language. */
export function unlockName(kind: DeviceKind): string {
  return kind === "ios" ? tx("Face ID or Touch ID") : kind === "android" ? tx("your fingerprint, face or screen lock") : kind === "mac" ? tx("Touch ID") : kind === "windows" ? tx("Windows Hello") : tx("your device's screen lock");
}
export function quickSignInName(kind: DeviceKind): string {
  return kind === "ios" ? tx("Face ID quick sign-in") : kind === "android" ? tx("Fingerprint quick sign-in") : kind === "mac" ? tx("Touch ID quick sign-in") : kind === "windows" ? tx("Windows Hello quick sign-in") : tx("Quick sign-in");
}
export const currentDeviceKind = (): DeviceKind => deviceKind(navigator.userAgent, nativePlatform(), navigator.maxTouchPoints);

/**
 * Honours "Keep me signed in" left unticked: when the browser or app was closed since, the sign-in kept on
 * this device is ended (this device only). With the box ticked, or never touched, nothing happens.
 */
/** A phone-app sign-in that left for the browser in the last ten minutes and has not come back yet. */
function appSignInOnItsWay(): boolean {
  try { const at = Number(JSON.parse(localStorage.getItem(NATIVE_OAUTH_STATE_KEY) ?? "null")?.ts); return Number.isFinite(at) && Date.now() - at < 600_000; } catch { return false; }
}

export function KeepSignedInGuard() {
  useEffect(() => {
    const opening = openingAddress();
    // A reset link or a sign-in return opening this page is a new sign-in, never the old one to end.
    const arriving = !!opening && opensWithSignIn({ ...opening, pendingAppSignIn: appSignInOnItsWay() });
    const end = !arriving && sessionShouldEnd({ keep: keepSignedIn() ? null : "0", open: markedOpen() });
    markOpen();
    if (end) void supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }, []);
  return null;
}

/** Offered once after a sign-in, only with the member's explicit yes. "Not now" is remembered on this device. */
export function QuickSignInPrompt() {
  useTxLanguage();
  const { user, profile } = useAuth();
  const path = useLocation({ select: (l) => l.pathname });
  const start = useServerFn(startPasskeyRegistration), finish = useServerFn(finishPasskeyRegistration);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<DeviceKind>("other");
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId || open) return;
    let cancelled = false;
    const offeredAt = quickOfferAt();
    if (offeredAt == null) return;
    void deviceCanVerify().then((can) => {
      if (cancelled) return;
      if (quickSignInOffer({ signedIn: true, offeredAt, now: Date.now(), deviceCanVerify: can, enabledHere: !!quickSignInCredential(userId), declinedHere: quickSignInDeclined(userId), path })) {
        setKind(currentDeviceKind()); setOpen(true);
      }
    });
    return () => { cancelled = true; };
  }, [userId, path, open]);

  if (!userId || !open) return null;
  const close = () => { setQuickOffer(false); setOpen(false); };
  const decline = () => { setQuickSignInDeclined(userId, true); close(); };
  async function turnOn() {
    if (!userId) return;
    setBusy(true);
    try {
      const id = await createPasskey(start, finish, profile?.username || user?.email || "member", true);
      setQuickSignInCredential(userId, id);
      toast.success(tx("Quick sign-in is on for this device."));
      close();
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message !== "cancelled") toast.error(message.startsWith("This device already") ? tx("This device already has a passkey for your account. Use it on the sign-in screen.") : tx("Quick sign-in could not be turned on. You can try again in Settings."));
      if (message.startsWith("This device already")) close();
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) decline(); }}>
      <DialogContent data-testid="quick-signin-offer" className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Fingerprint className="size-5 text-primary" aria-hidden="true" />{tx("Sign in faster next time?")}</DialogTitle>
          <DialogDescription>
            {tx("Use {{method}} to sign in on this device instead of typing your password.", { method: unlockName(kind) })}{" "}
            {tx("Your device does the check. PullBid Live never receives or stores your fingerprint, face or password.")}
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">{tx("You can turn this off any time in Settings, under Security & Sign-In.")}</p>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={decline}>{tx("Not now")}</Button>
          <Button className="min-h-11" disabled={busy} onClick={() => void turnOn()}>{busy ? tx("Waiting for your device…") : tx("Turn on")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
