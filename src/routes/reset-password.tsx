import { announceEventFn } from "@/lib/eventEmail.functions";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { clearRecoveryLink, parseRecoveryLink, recoveryLinkAtStartup, resolveResetState, type ResetPageState } from "@/lib/recoveryLink";

export const Route = createFileRoute("/reset-password")({
  component: ResetPassword,
  head: () => ({ meta: [
    { title: "Reset Password — PullBid Live" },
    { name: "description", content: "Choose a new password for your PullBid Live account." },
    { name: "robots", content: "noindex" },
    { property: "og:title", content: "Reset Password — PullBid Live" },
    { property: "og:description", content: "Choose a new password for your PullBid Live account." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

// How long to wait for the sign-in service to confirm a link before calling it unusable.
const SETTLE_MS = 8000;

function ResetPassword() {
  const nav = useNavigate();
  const [state, setState] = useState<ResetPageState>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // The form opens only for a proven reset (see resolveResetState): being signed in is
    // not enough, so a signed-in visitor landing here directly cannot change the password.
    const atStartup = recoveryLinkAtStartup();
    // Reached without a fresh page load: read whatever the address still carries.
    const link = atStartup.kind === "none" ? parseRecoveryLink(window.location.hash, window.location.search) : atStartup;
    let cancelled = false;
    let recoveryEvent = false;
    let sessionToken: string | null = null;
    let settled = false;
    const update = () => { if (!cancelled) setState(resolveResetState({ link, recoveryEvent, sessionToken, settled })); };
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") recoveryEvent = true;
      sessionToken = session?.access_token ?? sessionToken;
      update();
    });
    void supabase.auth.getSession().then(({ data }) => {
      sessionToken = data.session?.access_token ?? sessionToken;
      update();
    }).catch(() => undefined);
    // A link that arrives as a one-time code is exchanged by the sign-in client, which can take a moment on a phone.
    const carriesCode = /[?&](code|token_hash)=/.test(window.location.search);
    const timer = setTimeout(() => { settled = true; update(); }, link.kind === "none" && !carriesCode ? 1500 : SETTLE_MS);
    update();
    return () => { cancelled = true; clearTimeout(timer); sub.subscription.unsubscribe(); };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 6) return toast.error("Password must be at least 6 characters");
    if (password !== confirm) return toast.error("Passwords do not match");
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      if (/session|expired|jwt|not authenticated/i.test(error.message)) { clearRecoveryLink(); setState("expired"); return; }
      const msg = /pwned|breach|leaked/i.test(error.message)
        ? "This password has appeared in a known data breach. Please choose a different one."
        : error.message;
      return toast.error(msg);
    }
    clearRecoveryLink();
    void announceEventFn({ data: { event: "password_changed" } }).catch(() => {});
    toast.success("Password updated");
    nav({ to: "/" });
  }

  const unusable = state === "expired" || state === "invalid";
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-8">
    <div className="pb-panel w-full max-w-md p-6 sm:p-8">
      <h1 className="mb-2 text-2xl font-black tracking-tight">Reset password</h1>
      <p className="mb-6 text-sm text-muted-foreground" role="status">
        {state === "ready" && "Enter a new password for your account."}
        {state === "checking" && "Checking your reset link…"}
        {state === "expired" && "This reset link has expired or was already used. Links work once and last 1 hour."}
        {state === "invalid" && "This page opens from the reset link in your email. The link is missing or no longer valid."}
      </p>
      {unusable && (
        <div className="space-y-3">
          <Button asChild className="w-full"><Link to="/auth" search={{ mode: "forgot" }}>Request a new link</Link></Button>
          <Button asChild variant="outline" className="w-full"><Link to="/auth" search={{ mode: "signin" }}>Back to sign in</Link></Button>
          <p className="text-center text-xs text-muted-foreground">Joined with Google or Apple? Sign in with that button instead — there is no password to reset.</p>
        </div>
      )}
      {state === "ready" && (
        <form onSubmit={submit} className="space-y-3">
          <input
            type="password" aria-label="New password" autoComplete="new-password"
            className="w-full rounded-xl bg-input px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            placeholder="New password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
          />
          <input
            type="password" aria-label="Confirm password" autoComplete="new-password"
            className="w-full rounded-xl bg-input px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            placeholder="Confirm password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            minLength={6}
          />
          <Button type="submit" disabled={loading} className="h-auto w-full py-3 text-sm font-bold">
            {loading ? "..." : "Update password"}
          </Button>
        </form>
      )}
    </div>
    </div>
  );
}
