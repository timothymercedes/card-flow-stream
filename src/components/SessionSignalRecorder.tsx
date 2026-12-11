import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { recordSessionSignalFn } from "@/lib/accountSecurity.functions";

const KEY = "pb_device_id";
const COOKIE = "pb_did";
const readCookie = () => document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? null;

/** Sends an app-generated device ID once per signed-in session; the server only stores a one-way hash. */
export function SessionSignalRecorder() {
  const { user } = useAuth();
  const record = useServerFn(recordSessionSignalFn);
  useEffect(() => {
    if (!user) return;
    try {
      const sent = `pb_signal_${user.id}`;
      if (sessionStorage.getItem(sent)) return;
      // The same browser keeps one ID: it is kept in two places, so clearing one of them does not make a
      // familiar browser look like a new device. A private window or another browser still gets its own.
      let id = localStorage.getItem(KEY) ?? readCookie();
      if (!id || !/^[0-9a-f-]{36}$/i.test(id)) id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
      document.cookie = `${COOKIE}=${id}; Max-Age=31536000; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
      sessionStorage.setItem(sent, "1");
      void record({ data: { deviceId: id } }).catch(() => undefined);
    } catch { /* storage blocked: skip silently */ }
  }, [user?.id, record]);
  return null;
}
