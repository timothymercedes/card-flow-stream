import { useEffect, useRef, useState } from "react";
import { getTurnstileSiteKey } from "@/lib/turnstile.functions";
import type { CaptchaStatus } from "@/lib/captchaGate";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id?: string) => void;
    };
    onloadTurnstileCallback?: () => void;
  }
}

const SCRIPT_ID = "cf-turnstile-script";
// Phones on slow networks (and the app's built-in browser) can need longer than a desktop.
// After this window the check is reported as failed, retried once on its own, then offered for manual retry.
const VERIFY_TIMEOUT_MS = 30000;
const AUTO_RETRIES = 1;

function loadScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (document.getElementById(SCRIPT_ID)) {
    return new Promise((res, rej) => {
      let waited = 0;
      const check = () => {
        if (window.turnstile) return res();
        waited += 50;
        if (waited > 10000) return rej(new Error("turnstile_script_timeout"));
        setTimeout(check, 50);
      };
      check();
    });
  }
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.id = SCRIPT_ID;
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.defer = true;
    s.onload = () => res();
    s.onerror = () => rej(new Error("turnstile_script_failed"));
    document.head.appendChild(s);
  });
}

interface Props {
  action?: string;
  onVerify: (token: string) => void;
  onExpire?: () => void;
  /** Fired when the check cannot be used (failed, or not configured for this site). */
  onUnavailable?: () => void;
  /** Every state change, so the form can show it and hold its submit button. */
  onStatus?: (status: CaptchaStatus) => void;
  className?: string;
}

/**
 * Cloudflare Turnstile widget. A failure (script blocked, timeout, network or domain error)
 * is always shown with a retry and reported as "failed"; it never counts as passed.
 * "not_configured" is reported only when the server says this site has no check at all.
 */
export function Turnstile({ action, onVerify, onExpire, onUnavailable, onStatus, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const verifiedRef = useRef(false);
  const autoRetriesRef = useRef(0);
  const cb = useRef({ onVerify, onExpire, onUnavailable, onStatus });
  cb.current = { onVerify, onExpire, onUnavailable, onStatus };
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const [siteKey, setSiteKey] = useState<string | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (siteKey) return;
    setPending(true); setError(null);
    cb.current.onStatus?.("loading");
    getTurnstileSiteKey()
      .then((r) => {
        if (cancelled) return;
        if (r.siteKey) { setSiteKey(r.siteKey); return; }
        setSiteKey(null); setPending(false);
        cb.current.onStatus?.("not_configured");
        cb.current.onUnavailable?.();
      })
      .catch(() => {
        if (cancelled) return;
        setPending(false);
        setError("The security check couldn't load. Check your connection and retry.");
        cb.current.onStatus?.("failed");
        cb.current.onUnavailable?.();
      });
    return () => { cancelled = true; };
  }, [attempt, siteKey]);

  useEffect(() => {
    if (!siteKey || !ref.current) return;
    let cancelled = false;
    verifiedRef.current = false;
    setError(null); setPending(true);
    cb.current.onStatus?.("loading");

    const clearTimer = () => {
      if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
    };

    const fail = (msg: string) => {
      if (cancelled || verifiedRef.current) return;
      clearTimer();
      if (autoRetriesRef.current < AUTO_RETRIES) { autoRetriesRef.current += 1; setAttempt((a) => a + 1); return; }
      setPending(false);
      setError(msg);
      cb.current.onStatus?.("failed");
      cb.current.onUnavailable?.();
    };

    loadScript()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        timeoutRef.current = setTimeout(
          () => fail("The security check is taking too long. Retry to continue."),
          VERIFY_TIMEOUT_MS,
        );
        widgetIdRef.current = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          action,
          callback: (t: string) => {
            verifiedRef.current = true;
            autoRetriesRef.current = 0;
            clearTimer();
            setError(null); setPending(false);
            cb.current.onVerify(t);
            cb.current.onStatus?.("verified");
          },
          "expired-callback": () => {
            verifiedRef.current = false;
            cb.current.onExpire?.();
            setAttempt((a) => a + 1);
          },
          "error-callback": () => fail("The security check didn't finish. Retry to continue."),
          "timeout-callback": () => fail("The security check timed out. Retry to continue."),
          theme: "auto",
          retry: "never",
        });
      })
      .catch(() => fail("The security check couldn't load. Check your connection and retry."));

    return () => {
      cancelled = true;
      clearTimer();
      if (widgetIdRef.current && window.turnstile) {
        try { window.turnstile.remove(widgetIdRef.current); } catch { /* noop */ }
      }
      widgetIdRef.current = null;
    };
  }, [siteKey, action, attempt]);

  if (siteKey === null) return null;
  return (
    <div className={className}>
      <div className="flex flex-col items-center gap-1">
        <div ref={ref} />
        {pending && !error && <p role="status" className="text-[11px] text-muted-foreground">Running a quick security check…</p>}
        {error && (
          <div role="alert" className="flex flex-col items-center gap-1">
            <p className="text-center text-[11px] text-destructive">{error}</p>
            <button
              type="button"
              onClick={() => { autoRetriesRef.current = AUTO_RETRIES; setError(null); setAttempt((a) => a + 1); }}
              className="text-[11px] font-semibold text-primary underline"
            >
              Retry security check
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
