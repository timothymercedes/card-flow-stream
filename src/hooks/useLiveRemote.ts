import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { commandApplies, parseRemoteCommand, parseRemoteState, remoteTopic, type RemoteCommand, type RemoteState } from "@/lib/liveRemote";

const HEARTBEAT_MS = 10_000;
const STALE_MS = 25_000;

/**
 * Links the host's broadcasting device and their companion device for one show.
 * - "broadcaster": publishes its camera list and applies the companion's requests through onCommand.
 * - "companion": receives the camera list and sends requests.
 */
export function useLiveRemote(opts: { streamId: string; secret: string | null | undefined; role: "broadcaster" | "companion" | "off"; state?: RemoteState | null; onCommand?: (command: RemoteCommand) => void }) {
  const { streamId, secret, role } = opts;
  const [remote, setRemote] = useState<RemoteState | null>(null);
  const [heardAt, setHeardAt] = useState(0);
  const [now, setNow] = useState(0);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const stateRef = useRef(opts.state ?? null);
  stateRef.current = opts.state ?? null;
  const commandRef = useRef(opts.onCommand);
  commandRef.current = opts.onCommand;

  const publish = useCallback(() => {
    const state = stateRef.current;
    if (state) void channelRef.current?.send({ type: "broadcast", event: "state", payload: state });
  }, []);

  useEffect(() => {
    if (role === "off" || !secret) { setRemote(null); setHeardAt(0); return; }
    let cancelled = false;
    let timer: number | undefined;
    void remoteTopic(streamId, secret).then((topic) => {
      if (cancelled || !topic) return;
      const channel = supabase.channel(topic);
      if (role === "broadcaster") {
        channel.on("broadcast", { event: "cmd" }, ({ payload }) => {
          const command = parseRemoteCommand(payload);
          if (!command) return;
          if (command.kind === "hello") { publish(); return; }
          if (!commandApplies(command, (stateRef.current?.cameras ?? []).map((c) => c.key))) return;
          commandRef.current?.(command);
        });
      } else {
        channel.on("broadcast", { event: "state" }, ({ payload }) => {
          const state = parseRemoteState(payload);
          if (!state) return;
          setRemote(state); setHeardAt(Date.now()); setNow(Date.now());
        });
      }
      channel.subscribe((status) => {
        if (status !== "SUBSCRIBED" || cancelled) return;
        if (role === "broadcaster") publish();
        else void channel.send({ type: "broadcast", event: "cmd", payload: { kind: "hello" } });
      });
      channelRef.current = channel;
      timer = window.setInterval(() => {
        if (role === "broadcaster") publish(); else setNow(Date.now());
      }, HEARTBEAT_MS);
    });
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      const channel = channelRef.current;
      channelRef.current = null;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [streamId, secret, role, publish]);

  // The broadcasting device tells the companion as soon as its cameras, layout or microphone change.
  const signature = role === "broadcaster" && opts.state ? JSON.stringify(opts.state) : "";
  useEffect(() => { if (signature) publish(); }, [signature, publish]);

  const send = useCallback((command: RemoteCommand) => {
    void channelRef.current?.send({ type: "broadcast", event: "cmd", payload: command });
  }, []);

  return { remote, connected: role === "companion" && heardAt > 0 && now - heardAt < STALE_MS, send };
}
