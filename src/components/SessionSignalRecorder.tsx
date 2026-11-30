import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { recordSessionSignalFn } from "@/lib/accountSecurity.functions";

const KEY = "pb_device_id";

/** Sends an app-generated device ID once per signed-in session; the server only stores a one-way hash. */
export function SessionSignalRecorder() {
  const { user } = useAuth();
  const record = useServerFn(recordSessionSignalFn);
  useEffect(() => {
    if (!user) return;
    try {
      const sent = `pb_signal_${user.id}`;
      if (sessionStorage.getItem(sent)) return;
      let id = localStorage.getItem(KEY);
      if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
      sessionStorage.setItem(sent, "1");
      void record({ data: { deviceId: id } }).catch(() => undefined);
    } catch { /* storage blocked: skip silently */ }
  }, [user?.id, record]);
  return null;
}
