import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { recordSessionSignalFn } from "@/lib/accountSecurity.functions";
import { deviceCookieDomain, signalRecentlySent } from "@/lib/loginAlert";

const KEY = "pb_device_id";
const COOKIE = "pb_did";
const SIGNAL_DELAY_MS = 4_000;
const readCookie = () => document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? null;

/** Sends an app-generated device ID once per signed-in session; the server only stores a one-way hash. */
export function SessionSignalRecorder() {
  const { user } = useAuth();
  const record = useServerFn(recordSessionSignalFn);
  useEffect(() => {
    if (!user) return;
    try {
      const sent = `pb_signal_${user.id}`;
      const sentAt = `pb_signal_at_${user.id}`;
      // One report per browser every few hours, shared by all its tabs: a refresh, a second tab or reopening the
      // app never reports the same browser again.
      if (sessionStorage.getItem(sent) || signalRecentlySent(localStorage.getItem(sentAt), Date.now())) return;
      // The same browser keeps one ID: it is kept in two places, so clearing one of them does not make a
      // familiar browser look like a new device. A private window or another browser still gets its own.
      let id = localStorage.getItem(KEY) ?? readCookie();
      if (!id || !/^[0-9a-f-]{36}$/i.test(id)) id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
      const domain = deviceCookieDomain(location.hostname);
      document.cookie = `${COOKIE}=${id}; Max-Age=31536000; Path=/; SameSite=Lax${domain ? `; Domain=${domain}` : ""}${location.protocol === "https:" ? "; Secure" : ""}`;
      // The record is not needed to show the page, so it waits until the page's own content has been asked for.
      const deviceId = id;
      const timer = window.setTimeout(() => {
        try {
          // Another tab may have reported while this one waited.
          if (signalRecentlySent(localStorage.getItem(sentAt), Date.now())) return;
          sessionStorage.setItem(sent, "1"); localStorage.setItem(sentAt, String(Date.now()));
        } catch { /* storage blocked */ }
        // A report that did not arrive is tried again on the next visit instead of being counted as sent.
        void record({ data: { deviceId } }).catch(() => { try { localStorage.removeItem(sentAt); sessionStorage.removeItem(sent); } catch { /* storage blocked */ } });
      }, SIGNAL_DELAY_MS);
      return () => window.clearTimeout(timer);
    } catch { /* storage blocked: skip silently */ }
    return undefined;
  }, [user?.id, record]);
  return null;
}
