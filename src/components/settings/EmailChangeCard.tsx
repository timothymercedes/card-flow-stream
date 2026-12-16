import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { announceEventFn, syncAccountEmailFn } from "@/lib/eventEmail.functions";
import { emailChangeProblem } from "@/lib/emailChange";
import { tx } from "@/lib/phase2Text";

/**
 * Change the sign-in email. The current password is checked first, the change only happens after the confirmation
 * email is opened, and the current address is told about the request.
 */
export function EmailChangeCard() {
  const { user, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const hasPassword = (user?.app_metadata?.["providers"] as string[] | undefined)?.includes("email") ?? user?.app_metadata?.["provider"] === "email";
  const pending = (user as { new_email?: string } | null)?.new_email || sentTo;

  // After the confirmation link is opened the account carries the new address: bring notices in step with it.
  const profileEmail = (profile as { email?: string | null } | null)?.email ?? null;
  useEffect(() => {
    if (!user?.email || !profileEmail || user.email.toLowerCase() === profileEmail.toLowerCase()) return;
    void syncAccountEmailFn().catch(() => {});
  }, [user?.email, profileEmail]);

  if (!user) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!user?.email || busy) return;
    const problem = emailChangeProblem(user.email, email, password);
    if (problem) return toast.error(tx(problem));
    setBusy(true);
    try {
      const check = await supabase.auth.signInWithPassword({ email: user.email, password });
      if (check.error) { toast.error(tx("That password isn't right. Your email was not changed.")); return; }
      const next = email.trim().toLowerCase();
      const { error } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: `${window.location.origin}/settings?section=account` });
      if (error) { toast.error(/already|registered|exists/i.test(error.message) ? tx("That email can't be used. Try a different one.") : tx("Your email could not be changed right now. Please try again.")); return; }
      void announceEventFn({ data: { event: "email_change_requested" } }).catch(() => {});
      setSentTo(next); setOpen(false); setEmail(""); setPassword("");
      toast.success(tx("Check your inbox to confirm the change."));
    } finally { setBusy(false); }
  }

  const field = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm";
  return (
    <div className="pb-panel p-4 space-y-3 text-sm">
      <h3 className="font-bold">{tx("Sign-in email")}</h3>
      <p className="break-all"><span className="text-muted-foreground">{tx("Email:")}</span> {user.email}</p>
      {pending && <p role="status" className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-xs">{tx("Waiting for confirmation. Open the confirmation email we sent to finish the change. Until then you keep signing in with your current email.")}</p>}
      {!hasPassword ? <p className="text-xs text-muted-foreground">{tx("This account signs in with Google or Apple, so its email is managed there.")}</p>
        : !open ? <button type="button" onClick={() => setOpen(true)} className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">{tx("Change email")}</button>
        : (
          <form onSubmit={submit} className="space-y-2">
            <label className="block text-xs font-semibold" htmlFor="new-email">{tx("New email address")}</label>
            <input id="new-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
            <label className="block text-xs font-semibold" htmlFor="current-password">{tx("Current password")}</label>
            <input id="current-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
            <p className="text-xs text-muted-foreground">{tx("We'll send a confirmation email. The change happens only after it is confirmed, and your current email is told about the request.")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-60">{busy ? tx("Sending…") : tx("Send confirmation")}</button>
              <button type="button" onClick={() => setOpen(false)} className="rounded-full border border-border px-4 py-2 text-xs font-bold">{tx("Cancel")}</button>
            </div>
          </form>
        )}
    </div>
  );
}
