import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { protectId } from "./accountSecurity.server";
import { FAMILY_BROWSERS, FAMILY_FORMS, FAMILY_SYSTEMS, FORGOTTEN_EVENT, FORGOTTEN_NOTE, deviceRef, familyLabel, groupTrustedDevices, type DeviceForget, type DeviceSignal, type TrustedDevice } from "./trustedDevices";

const db = supabaseAdmin as any;
/** How many of the account's newest sign-in records the list is built from. Recognition itself reads the whole history. */
const RECENT_RECORDS = 1000;

/** Stored browser kinds are one-way values; the few possible kinds are tried to find the name behind one. */
function browserNames(): (uaHash: string | null) => string | null {
  const names = new Map<string, string>();
  for (const b of FAMILY_BROWSERS) for (const o of FAMILY_SYSTEMS) for (const f of FAMILY_FORMS) {
    const label = familyLabel(`${b}.${o}.${f}`);
    if (label) names.set(protectId("uaf", `${b}.${o}.${f}`), label);
  }
  return (uaHash) => (uaHash ? names.get(uaHash) ?? null : null);
}

async function read(userId: string): Promise<{ signals: DeviceSignal[]; forgets: DeviceForget[] }> {
  const [signals, forgets] = await Promise.all([
    db.from("account_security_signals").select("device_hash,ua_hash,country,created_at").eq("user_id", userId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(RECENT_RECORDS),
    db.from("security_events").select("details,created_at").eq("user_id", userId).eq("event", FORGOTTEN_EVENT).order("created_at", { ascending: false }).limit(500),
  ]);
  if (signals.error || forgets.error) throw new Error("Your devices could not be loaded. Please try again.");
  return {
    signals: (signals.data ?? []) as DeviceSignal[],
    forgets: ((forgets.data ?? []) as { details: { device?: string } | null; created_at: string }[]).filter((f) => typeof f.details?.device === "string").map((f) => ({ device: f.details!.device!, at: f.created_at })),
  };
}

/** The signed-in member's own recognised devices. `deviceId` is this browser's own ID, used only to mark "This device". */
export async function listTrustedDevices(userId: string, deviceId: string | null): Promise<TrustedDevice[]> {
  const { signals, forgets } = await read(userId);
  return groupTrustedDevices(signals, forgets, deviceId ? protectId("device", deviceId) : null, browserNames());
}

/**
 * Removes one of the member's own devices from the recognised list. Nothing is deleted: the sign-in history
 * stays, and one closed record says the member removed it, so its next sign-in is announced as a new device.
 */
export async function forgetTrustedDevice(userId: string, ref: string, deviceId: string | null): Promise<{ ok: true }> {
  const { signals } = await read(userId);
  const hash = [...new Set(signals.map((s) => s.device_hash))].find((h) => deviceRef(h) === ref);
  if (!hash) throw new Error("That device is no longer on your list.");
  if (deviceId && protectId("device", deviceId) === hash) throw new Error("This is the device you are using. Sign out here instead.");
  const now = new Date().toISOString();
  const { error } = await db.from("security_events").insert({ user_id: userId, event: FORGOTTEN_EVENT, risk_level: "low", status: "resolved", resolved_at: now, resolved_by: userId, resolution_note: FORGOTTEN_NOTE, details: { device: hash, related: true, announced: false } });
  if (error) throw new Error("The device could not be removed. Please try again.");
  return { ok: true };
}
