// Remembers a Founder referral code from a shared link (?ref=CODE) on this device and, once the visitor has an account, asks the
// server to record it. The server decides everything: first valid referral only, verified and genuinely new members only.
// Does nothing unless a code was actually followed, and nothing at all while referrals are switched off.
import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { attributeFounderReferralFn, getFounderProgramStatusFn } from "@/lib/founderProgram.functions";

const KEY = "pbl_founder_ref", KEEP_MS = 30 * 86_400_000;
const KEEP_TRYING = new Set(["not_verified", "unavailable"]);

export function FounderReferralCapture() {
  const { user } = useAuth();
  const status = useServerFn(getFounderProgramStatusFn), attribute = useServerFn(attributeFounderReferralFn);
  useEffect(() => {
    try {
      const code = new URLSearchParams(window.location.search).get("ref");
      if (code && /^[A-Za-z0-9]{6,12}$/.test(code) && !localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify({ code: code.toUpperCase(), at: Date.now() }));
    } catch { /* storage unavailable: nothing to remember */ }
  }, []);
  useEffect(() => {
    if (!user?.id) return;
    let saved: { code: string; at: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { saved = null; }
    if (!saved?.code) return;
    if (Date.now() - saved.at > KEEP_MS) { try { localStorage.removeItem(KEY); } catch { /* ignore */ } return; }
    let cancelled = false;
    void (async () => {
      try {
        const s = await status();
        if (cancelled || !s.installed || !s.referralsEnabled) return;
        const r = await attribute({ data: { code: saved.code } });
        if (!cancelled && (r.ok || !KEEP_TRYING.has(r.reason))) localStorage.removeItem(KEY);
      } catch { /* try again on a later visit */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id, status, attribute]);
  return null;
}
