import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { appleSignInOffered } from "@/lib/appleSignIn";
import { isNative, nativePlatform } from "@/lib/capacitor";
import { deviceKind, passkeyUnavailableMessage, passkeyWording, type DeviceKind } from "@/lib/passkeyWording";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { startAuthentication } from "@simplewebauthn/browser";
import { passkeyProblemText } from "@/lib/quickSignIn";
import { startPasskeyLogin, finishPasskeyLogin, checkUsernameAvailable } from "@/lib/passkeys.functions";
import { Fingerprint } from "lucide-react";
import { brandLogo as logo, BRAND_LOGO_SIZE } from "@/lib/brand";
import { AgreementModal } from "@/components/AgreementModal";
import { legalAcceptanceMetadata } from "@/lib/legal";
import { Turnstile } from "@/components/Turnstile";
import { verifyTurnstile, getTurnstileSiteKey } from "@/lib/turnstile.functions";
import { beginSocialSignIn } from "@/lib/socialAuthFlow";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";
import { normalizeAuthEmail, safeAuthReturnTo, signupNextStep } from "@/lib/authFlow";
import { captchaGate, captchaServerVerdict, captchaSubmission, isCaptchaRefusal, type CaptchaStatus } from "@/lib/captchaGate";
import { Button } from "@/components/ui/button";
import { AdministrationBrand, AdministrationFavicon } from '@/components/admin/AdministrationBrand';
import { signInWithIdentifier, resetPasswordForIdentifier } from '@/lib/authIdentifier.functions';
import { applySignInChoices, keepSignedIn, markOpen, quickSignInOnThisDevice, rememberedUsername, setQuickSignInCredential } from "@/lib/signInPreferences";

export const Route = createFileRoute("/auth")({
  component: Auth,
  head: () => ({ meta: [
    { title: "Sign In — PullBid Live" },
    { name: "description", content: "Sign in to your PullBid Live collector account." },
    { property: "og:title", content: "Sign In — PullBid Live" },
    { property: "og:description", content: "Access your PullBid Live collector account." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: zodValidator(z.object({ returnTo: z.string().optional(), mode: z.string().optional() })),
});

/** Returns a same-origin path from a returnTo search param, or "/" if invalid. */
function safeReturnTo(raw?: string): string {
  return safeAuthReturnTo(raw, typeof window === "undefined" ? "https://pullbidlive.com" : window.location.origin);
}

function Auth() {
  const search = Route.useSearch();
  return <AuthForm returnToInput={search.returnTo} modeInput={search.mode} />;
}

function isPreviewHost(): boolean {
  if (typeof window === "undefined") return false;
  const h = window.location.hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1") return true;
  const first = h.split(".")[0];
  const suffixOk = /\.(lovable\.app|lovableproject\.com|lovableproject-dev\.com|gpt-eng\.com|gptengineer\.run)$/.test(h);
  if (!suffixOk) return false;
  return /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(first)
    || /^live--[0-9a-f-]{36}(?:-thr_[a-z0-9]+)?$/.test(first)
    || /-dev\.lovable\.app$/.test(h)
    || /lovableproject(-dev)?\.com$/.test(h);
}

export function AuthForm({ administration = false, returnToInput, modeInput }: { administration?: boolean; returnToInput?: string; modeInput?: string }) {
  const nav = useNavigate();
  const returnTo = administration ? '/admin-control' : safeReturnTo(returnToInput);
  const { user } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(!administration && modeInput === "signup" ? "signup" : modeInput === "forgot" ? "forgot" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [usernameOk, setUsernameOk] = useState<null | boolean>(null);
  const [isSeller, setIsSeller] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [ageOk, setAgeOk] = useState(false);
  const [tosOk, setTosOk] = useState(false);
  const [guidelinesOk, setGuidelinesOk] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaStatus, setCaptchaStatus] = useState<CaptchaStatus>("loading");
  const [captchaRound, setCaptchaRound] = useState(0);
  const [resetSent, setResetSent] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const captchaVerified = useCallback((token: string) => setCaptchaToken(token), []);
  const captchaExpired = useCallback(() => setCaptchaToken(null), []);
  const [onPreview, setOnPreview] = useState(false);
  useEffect(() => { setOnPreview(isPreviewHost()); }, []);
  // Decided after mount so the server and browser agree.
  const [appleOffered, setAppleOffered] = useState(false);
  const [device, setDevice] = useState<DeviceKind>("other");
  // Choices kept on this device only; read after mount so the server and browser agree.
  const [remember, setRemember] = useState(false);
  const [keep, setKeep] = useState(true);
  const [keepUnavailable, setKeepUnavailable] = useState(false);
  const [quickHere, setQuickHere] = useState(false);
  useEffect(() => {
    const saved = rememberedUsername();
    if (saved) { setRemember(true); setEmail((now) => now || saved); }
    setKeep(keepSignedIn());
    setQuickHere(quickSignInOnThisDevice());
  }, []);
  useEffect(() => {
    setAppleOffered(appleSignInOffered(isNative() && nativePlatform() === "ios"));
    setDevice(deviceKind(navigator.userAgent, nativePlatform(), navigator.maxTouchPoints));
  }, []);
  const gate = captchaGate({ previewHost: onPreview, status: captchaStatus, hasToken: !!captchaToken });
  // A token works once: after any attempt, drop it and run a fresh check.
  const refreshCaptcha = useCallback(() => { setCaptchaToken(null); setCaptchaStatus("loading"); setCaptchaRound((n) => n + 1); }, []);

  // Whether the sign-in service itself demands the check (a setting outside this page).
  const [serviceEnforced, setServiceEnforced] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getTurnstileSiteKey().then((r) => { if (!cancelled) setServiceEnforced(!!r.enforcedBySignInService); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  /** ok:false stops the submit. token is set only when the sign-in service must receive it. */
  async function ensureCaptcha(action: string, serverVerifies = false): Promise<{ ok: boolean; token: string | null }> {
    // The verification key only works on pullbidlive.com, so localhost and recognized
    // Lovable preview hosts have no check. Everywhere else it must be completed.
    const gateNow = captchaGate({ previewHost: isPreviewHost(), status: captchaStatus, hasToken: !!captchaToken });
    const plan = captchaSubmission({ gate: gateNow, token: captchaToken, enforcedBySignInService: serviceEnforced });
    if (plan.step === "blocked") { toast.error("The security check didn't finish. Tap “Retry security check” and try again."); return { ok: false, token: null }; }
    if (plan.step === "wait") { toast.error("Please wait for the security check to finish"); return { ok: false, token: null }; }
    if (!plan.preVerify) return { ok: true, token: plan.sendToken };
    // The reset handler verifies the unused token itself, so a direct call cannot skip the check.
    if (serverVerifies) return { ok: true, token: captchaToken };
    let result: { success: boolean; error?: string } | null = null;
    try { result = await verifyTurnstile({ data: { token: captchaToken ?? "", action } }); } catch { result = null; }
    if (captchaServerVerdict(result) === "pass") return { ok: true, token: null };
    toast.error(result ? "Security check failed. Please try again." : "We couldn't confirm the security check. Check your connection and try again.");
    refreshCaptcha();
    return { ok: false, token: null };
  }

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void supabase.auth.getUser().then(({ data, error }) => {
      if (!cancelled && !error && data.user) window.location.replace(returnTo);
    });
    return () => { cancelled = true; };
  }, [user, returnTo]);

  // Debounced uniqueness check
  useEffect(() => {
    if (mode !== "signup" || !username || username.length < 3) { setUsernameOk(null); return; }
    const t = setTimeout(async () => {
      try {
        const r = await checkUsernameAvailable({ data: { username } });
        setUsernameOk(r.available);
      } catch { setUsernameOk(null); }
    }, 350);
    return () => clearTimeout(t);
  }, [username, mode]);

  async function oauth(provider: "google" | "apple") {
    setLoading(true);
    // Saved before leaving for Google or Apple, so the choice still holds when the sign-in comes back.
    applySignInChoices({ keep, offerQuick: true });
    try {
      const result = await beginSocialSignIn(provider, returnTo);
      setLoading(false);
      if (result.status === "completed") window.location.replace(result.returnTo);
    } catch (e: any) {
      setLoading(false);
      toast.error(e?.message || "Sign-in failed");
    }
  }

  async function passkeyLogin() {
    setLoading(true);
    try {
      if (!window.PublicKeyCredential) throw new Error(passkeyUnavailableMessage(device, isNative()));
      const { options, challengeKey } = await startPasskeyLogin({ data: { username: mode === 'signin' && !email.includes('@') ? email.replace(/^@/, '') || undefined : username || undefined } });
      const cred = await startAuthentication({ optionsJSON: options as any });
      const res = await finishPasskeyLogin({ data: { response: cred, challengeKey } });
      const { data: signedIn, error } = await supabase.auth.verifyOtp({
        type: "magiclink", token_hash: res.hashed_token,
      });
      if (error) throw error;
      applySignInChoices({ keep, offerQuick: false, ...(remember ? (email.trim() ? { remember: true, identifier: email } : {}) : { remember: false }) });
      // A passkey held by this device itself is this device's quick sign-in.
      if (signedIn.user && (cred as { authenticatorAttachment?: string }).authenticatorAttachment === "platform") setQuickSignInCredential(signedIn.user.id, cred.id);
      toast.success("Welcome back");
      window.location.replace(returnTo);
    } catch (e: any) {
      const kind = String(e?.name ?? "");
      toast.error(kind === "NotAllowedError" || kind === "AbortError" ? "Cancelled. You can sign in with your password instead." : /^(Security|NotSupported|NotReadable|InvalidState)Error$/.test(kind) ? passkeyProblemText(e) : (e?.message || "Passkey sign-in failed"));
    } finally { setLoading(false); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "forgot") {
      if (!email.trim()) return toast.error("Enter your email or username");
      const check = await ensureCaptcha("password_reset", true);
      if (!check.ok) return;
      setLoading(true);
      try {
        await resetPasswordForIdentifier({ data: { identifier: email, redirectTo: window.location.origin + "/reset-password", ...(check.token ? { captchaToken: check.token } : {}) } });
        setResetSent(true);
        toast.success("If an account exists for that email or username, a reset link is on its way.");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "The reset link could not be sent. Please try again.");
      } finally {
        setLoading(false);
        refreshCaptcha();
      }
      return;
    }
    if (mode === "signup") {
      if (usernameOk === false) return toast.error("Username already taken");
      if (!email || !password) return toast.error("Email and password required");
      if (!ageOk) return toast.error("You must confirm you are 18 or older");
      if (!tosOk) return toast.error("You must agree to the Terms & Privacy Policy");
      if (!guidelinesOk) return toast.error("You must agree to the Community Guidelines");
      if (!(await ensureCaptcha("signup")).ok) return;
      setShowTerms(true);
      return;
    }
    const check = await ensureCaptcha("signin");
    if (!check.ok) return;
    setLoading(true);
    try {
      const result = await signInWithIdentifier({ data: { identifier: email, password, ...(check.token ? { captchaToken: check.token } : {}) } });
      refreshCaptcha();
      const { error } = await supabase.auth.setSession({ access_token: result.accessToken, refresh_token: result.refreshToken });
      if (error) throw error;
      applySignInChoices({ keep, remember, identifier: email, offerQuick: true });
      window.location.replace(returnTo);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sign-in failed. Please try again.");
    } finally { setLoading(false); }
  }

  async function completeSignup() {
    setLoading(true);
    try {
    const acceptanceMeta = legalAcceptanceMetadata();
    const { data: signupData, error } = await supabase.auth.signUp({
      email: normalizeAuthEmail(email), password,
      options: {
        emailRedirectTo: window.location.origin, data: { username, is_seller: isSeller, ...acceptanceMeta },
        ...(serviceEnforced && captchaToken ? { captchaToken } : {}),
      },
    });
    if (error && isCaptchaRefusal(error.message)) {
      toast.error("The security check couldn't be confirmed. Please try again.");
      refreshCaptcha();
      setShowTerms(false);
      setLoading(false);
      return;
    }
    if (error) {
      // Surface HIBP / weak-password errors clearly
      const msg = /pwned|breach|leaked/i.test(error.message)
        ? "This password has appeared in a known data breach. Please choose a different one."
        : error.message;
      toast.error(msg);
      setLoading(false);
      return;
    }
    const uid = signupData.user?.id;
    // Supabase returns user with empty identities array when email already exists
    // (privacy-preserving). Detect this and surface a clearer error.
    const identities = (signupData.user as any)?.identities;
    if (uid && Array.isArray(identities) && identities.length === 0) {
      toast.error("An account with this email already exists. Try signing in instead.");
      setShowTerms(false);
      setMode("signin");
      setLoading(false);
      return;
    }
    setLoading(false);
    setShowTerms(false);
    refreshCaptcha();
    if (signupNextStep(signupData.session) === "confirm-email") {
      setConfirmationSent(true);
      toast.success("Check your email to confirm your account.");
      return;
    }
    toast.success("Account created!");
    nav({ to: "/" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Signup failed. Please try again.");
    } finally { setLoading(false); }
  }

  return (
    <div className={`${administration ? 'administration-theme administration-login' : ''} mx-auto flex min-h-screen w-full max-w-md flex-col justify-center bg-background px-6 py-8`}>
      {administration && <AdministrationFavicon />}
      {!administration && (
        <nav aria-label="Leave sign in" className="mb-4 flex items-center justify-between gap-3 text-sm">
          <Link to="/" className="font-semibold text-muted-foreground hover:text-primary">← Back to Home</Link>
          <Link to="/discover" className="font-semibold text-primary hover:underline">Explore as Guest</Link>
        </nav>
      )}
      <div className="mb-6 text-center">
        {administration ? <><AdministrationBrand large /><h1 className="mt-6 text-xl font-semibold">Authorized Personnel Only</h1></> : <img src={logo} alt="PullBid Live" {...BRAND_LOGO_SIZE} className="mx-auto mb-2 h-28 w-auto object-contain sm:h-36" />}
        <p className="mt-3 text-sm text-muted-foreground">{administration ? 'Owner & Admin Control Center' : mode === "signin" ? "Welcome back · sign in with email or @username" : mode === 'forgot' ? 'Recover your account' : "Create your account"}</p>
      </div>
      {confirmationSent ? (
        <section className="space-y-3 text-center" aria-live="polite">
          <h1 className="text-xl font-semibold">Check your email</h1>
          <p className="text-sm text-muted-foreground">Confirm your account using the link we sent before signing in.</p>
          <Button onClick={() => { setConfirmationSent(false); setMode("signin"); }}>Back to sign in</Button>
        </section>
      ) : <form onSubmit={submit} className="space-y-3">
        {mode === "signin" && quickHere && (
          <Button type="button" data-testid="quick-signin" disabled={loading} onClick={passkeyLogin} className="h-auto min-h-12 w-full py-3 text-sm font-bold">
            <Fingerprint className="h-4 w-4" /> {passkeyWording(device).quickSignIn}
          </Button>
        )}
        {mode === "signup" && (
          <div>
            <input className="w-full rounded-xl bg-input px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-ring" placeholder="Username (unique)" value={username} onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ""))} required minLength={3} />
            {username.length >= 3 && usernameOk !== null && (
              <p className={`mt-1 text-[11px] ${usernameOk ? "text-primary" : "text-destructive"}`}>
                {usernameOk ? `✓ @${username} is available` : `✗ @${username} is taken`}
              </p>
            )}
          </div>
        )}
        <input name={mode === 'signup' ? 'email' : 'username'} type={mode === 'signup' ? 'email' : 'text'} inputMode={mode === 'signup' ? 'email' : 'text'} aria-label={mode === 'signup' ? 'Email' : 'Email or username'} autoComplete={mode === 'signup' ? 'email' : 'username'} enterKeyHint="next" className="min-h-12 w-full rounded-xl border border-border/70 bg-input px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring md:text-sm" placeholder={mode === 'signup' ? 'Email' : mode === 'forgot' ? 'Email or @username' : 'Email or @username'} value={email} onChange={(e) => setEmail(e.target.value)} required />
        {mode !== "forgot" && (
          <input name="password" type="password" aria-label="Password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} enterKeyHint="go" className="min-h-12 w-full rounded-xl border border-border/70 bg-input px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring md:text-sm" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
        )}
        {mode === "signin" && (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm text-muted-foreground">
              <label className="flex min-h-11 items-center gap-2">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-primary" />
                Remember username
              </label>
              <label className="flex min-h-11 items-center gap-2">
                <input type="checkbox" checked={keep} onChange={(e) => {
                  // Ending the sign-in on close needs a mark that disappears on close; some browsers refuse one.
                  if (!e.target.checked && !markOpen()) { setKeepUnavailable(true); return; }
                  setKeepUnavailable(false); setKeep(e.target.checked);
                }} className="h-4 w-4 accent-primary" />
                Keep me signed in
              </label>
            </div>
            {!keep && <p className="text-[11px] text-muted-foreground">You'll be signed out on this device when you close the {isNative() ? "app" : "browser"}.</p>}
            {keepUnavailable && <p role="status" className="text-[11px] text-muted-foreground">This browser can't end your sign-in when it closes, so you stay signed in until you sign out.</p>}
          </div>
        )}
        {mode === "signup" && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" checked={isSeller} onChange={(e) => setIsSeller(e.target.checked)} className="h-4 w-4" />
            I want to sell & host live auctions
          </label>
        )}
        {mode === "signup" && (
          <div className="space-y-2 rounded-xl border border-border bg-card/40 p-3 text-[12px]">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={ageOk} onChange={(e) => setAgeOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
              <span>I confirm I am <strong>18 years or older</strong> (or the age of majority where I live).</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={tosOk} onChange={(e) => setTosOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
              <span>I agree to the <a href="/legal/tos" target="_blank" className="text-primary underline">Terms of Service</a> and <a href="/legal/privacy" target="_blank" className="text-primary underline">Privacy Policy</a>.</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={guidelinesOk} onChange={(e) => setGuidelinesOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
              <span>I agree to follow the <a href="/legal/community-guidelines" target="_blank" className="text-primary underline">Community Guidelines</a>.</span>
            </label>
          </div>
        )}
        {mode === "forgot" && !resetSent && (
          <p className="text-center text-[12px] text-muted-foreground">
            Enter your account email or @username and we'll send a secure password reset link.
            If you joined with {appleOffered ? "Google or Apple" : "Google"}, there is no password to reset — use {appleOffered ? "those buttons" : "that button"} below instead.
          </p>
        )}
        {mode === "forgot" && resetSent && (
          <div className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-[12px] text-foreground">
            <p className="font-semibold text-primary">Check your inbox</p>
            <p className="mt-1 text-muted-foreground">
              If an account exists for <strong>{email}</strong>, its registered email will receive a
              reset link within a few minutes. Be sure to check the spam or
              promotions folder. The link expires after 1 hour.
            </p>
            <p className="mt-1 text-muted-foreground">
              Nothing arrived? Check the spelling, or sign in with {appleOffered ? "Google or Apple" : "Google"} below if that is how you joined.
            </p>
          </div>
        )}
        {!onPreview && <Turnstile
          action={mode === "forgot" ? "password_reset" : mode}
          key={`${mode}-${captchaRound}`}
          onVerify={captchaVerified}
          onExpire={captchaExpired}
          onStatus={setCaptchaStatus}
          className="flex justify-center"
        />}

        <Button type="submit" disabled={loading || gate === "wait" || gate === "blocked" || (mode === "signup" && (usernameOk === false || !ageOk || !tosOk || !guidelinesOk))} className="h-auto w-full py-3 text-sm font-bold">
          {loading ? "..." : gate === "wait" ? "Checking security…" : gate === "blocked" ? "Security check needed" : mode === "signin" ? "Sign In" : mode === "forgot" ? "Send Reset Link" : "Review Buyer Terms & Sign Up"}
        </Button>
        {mode === "signup" && (
          <p className="text-center text-[11px] text-muted-foreground">
            You'll be asked to review the{" "}
            <a href="/legal/buyer-terms" target="_blank" className="text-primary underline">Buyer Terms</a>,{" "}
            <a href="/legal/tos" target="_blank" className="text-primary underline">Terms of Service</a>, and{" "}
            <a href="/legal/privacy" target="_blank" className="text-primary underline">Privacy Policy</a> before your account is created.
          </p>
        )}
      </form>}

      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" /> OR <div className="h-px flex-1 bg-border" />
      </div>


      <div className="space-y-2">
        <Button type="button" variant="outline" disabled={loading} onClick={passkeyLogin} className="h-auto w-full py-3 text-sm font-semibold">
          <Fingerprint className="h-4 w-4" /> {passkeyWording(device).signIn}
        </Button>
        <button type="button" disabled={loading} onClick={() => oauth("google")} className="flex w-full items-center justify-center gap-2 rounded-xl bg-card py-3 text-sm font-semibold border border-border disabled:opacity-60">
          <svg className="h-4 w-4" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
          Continue with Google
        </button>
        {appleOffered && <button type="button" disabled={loading} onClick={() => oauth("apple")} className="flex w-full items-center justify-center gap-2 rounded-xl bg-card py-3 text-sm font-semibold border border-border disabled:opacity-60">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor"><path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>
          Continue with Apple
        </button>}
      </div>

      {!administration && <button onClick={() => setMode(mode === "signin" ? "signup" : "signin")} className="mt-4 text-center text-sm text-muted-foreground">
        {mode === "signin" ? "Need an account? " : "Have an account? "}
        <span className="font-semibold text-primary">{mode === "signin" ? "Sign Up" : "Sign In"}</span>
      </button>}
      {mode === "signin" && (
        <button onClick={() => setMode("forgot")} className="mt-2 text-center text-xs text-muted-foreground hover:text-primary">
          Forgot password?
        </button>
      )}
      {mode === "forgot" && (
        <button onClick={() => setMode("signin")} className="mt-2 text-center text-xs text-muted-foreground hover:text-primary">
          ← Back to sign in
        </button>
      )}
      <AgreementModal
        open={showTerms}
        required
        onDismiss={() => setShowTerms(false)}
        loading={loading}
        title="Buyer Terms & Conditions"
        subtitle="Required for everyone who bids, buys, or enters giveaways."
        agreeLabel="I have read and agree to the Buyer Terms, Terms of Service, and Privacy Policy."
        acceptLabel="Agree & Create Account"
        onAccept={completeSignup}
      >
        <p>By creating an account on PullBid Live, you agree to all of the following:</p>

        <h2>Binding Bids</h2>
        <ul>
          <li><strong>All bids are final and binding.</strong> Placing a bid is a legal commitment to purchase the item if you are the highest bidder when the auction ends.</li>
          <li>Winning a Buy-Now or Mystery Break slot is also a binding purchase.</li>
          <li>Bids cannot be retracted except in cases of clear seller misrepresentation, subject to Platform review.</li>
        </ul>

        <h2>Payment</h2>
        <ul>
          <li>You must complete payment for all won items within the cart payment window.</li>
          <li>Payment is processed via Stripe. By paying, you authorize the charge to your selected payment method.</li>
          <li>Failure to pay may result in items being relisted, account suspension, and forfeiture of related giveaway prizes.</li>
        </ul>

        <h2>No Chargeback Abuse</h2>
        <ul>
          <li>Chargebacks must only be filed for genuine unauthorized transactions.</li>
          <li>Filing a fraudulent chargeback (e.g. "item not received" after delivery confirmation) is grounds for permanent ban.</li>
          <li>Item-quality disputes must go through the in-app dispute system <strong>before</strong> any chargeback.</li>
        </ul>

        <h2>Conduct</h2>
        <ul>
          <li>No fraud, scams, or fake listings.</li>
          <li>Follow chat slow-mode and host rules. No spam or harassment.</li>
          <li>You are responsible for your own transactions; the Platform is not liable for disputes between users.</li>
        </ul>

        <h2>Privacy</h2>
        <ul>
          <li>We collect your account info, payment info (via Stripe), and platform activity to operate the service.</li>
          <li>We never sell your personal data. Full details: <a href="/legal/privacy" target="_blank" className="text-primary underline">Privacy Policy</a>.</li>
        </ul>

        <h2>Violations</h2>
        <p>Breaking these rules can result in warnings, suspension, or permanent ban at the Platform's sole discretion.</p>

        <p className="mt-3 text-xs text-muted-foreground">
          Full documents: <a href="/legal/tos" target="_blank" className="text-primary underline">Terms of Service</a> ·{" "}
          <a href="/legal/buyer-terms" target="_blank" className="text-primary underline">Buyer Terms</a> ·{" "}
          <a href="/legal/privacy" target="_blank" className="text-primary underline">Privacy Policy</a>
        </p>
      </AgreementModal>
    </div>
  );
}
