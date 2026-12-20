// Which guided tours a member has dismissed (client-safe). The record follows the member's account, so "Don't show
// again" holds on every device, browser and sign-in; a copy stays on the device for the moments the account
// cannot be reached. A reset in Settings is a time: every dismissal made before it stops counting everywhere.
export type TourState = { seen: Record<string, number>; resetAt: number };
export const EMPTY_TOUR_STATE: TourState = { seen: {}, resetAt: 0 };
export const tourStateKey = (userId: string) => `pb.tours.v1.${userId}`;
const LEGACY_PREFIX = "pbl_tour_v3_";
const TOUR_ID = /^[a-z0-9-]{1,64}$/;
const MAX_TOURS = 200;
const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Untrusted input (device or account) to a valid record; dismissals made before the last reset are dropped. */
export function normalizeTourState(value: unknown): TourState {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const resetAt = time(row["resetAt"]);
  const raw = row["seen"] && typeof row["seen"] === "object" ? (row["seen"] as Record<string, unknown>) : {};
  const seen: Record<string, number> = {};
  for (const [id, at] of Object.entries(raw).slice(0, MAX_TOURS)) {
    const when = time(at);
    if (TOUR_ID.test(id) && when > resetAt) seen[id] = when;
  }
  return { seen, resetAt };
}

/** Two copies of one member's record as one: the latest reset wins, and every dismissal made after it is kept. */
export function mergeTourState(a: TourState, b: TourState): TourState {
  const resetAt = Math.max(a.resetAt, b.resetAt);
  const seen: Record<string, number> = {};
  for (const source of [a.seen, b.seen]) for (const [id, at] of Object.entries(source)) if (at > resetAt && at > (seen[id] ?? 0)) seen[id] = at;
  return normalizeTourState({ seen, resetAt });
}

export const tourSeen = (state: TourState, id: string) => (state.seen[id] ?? 0) > state.resetAt;
export function withTourSeen(state: TourState, id: string, now: number): TourState {
  return TOUR_ID.test(id) ? normalizeTourState({ resetAt: state.resetAt, seen: { ...state.seen, [id]: Math.max(now, state.resetAt + 1) } }) : state;
}
/** "Reset all tutorials": nothing counts as dismissed any more, on this device or any other. */
export const withToursReset = (state: TourState, now: number): TourState => ({ seen: {}, resetAt: Math.max(now, state.resetAt + 1) });
export const sameTourState = (a: TourState, b: TourState) => a.resetAt === b.resetAt && JSON.stringify(Object.entries(a.seen).sort()) === JSON.stringify(Object.entries(b.seen).sort());

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
const legacyKeys = (storage: Storage): string[] => {
  const keys: string[] = [];
  try { for (let i = 0; i < storage.length; i += 1) { const k = storage.key(i); if (k?.startsWith(LEGACY_PREFIX)) keys.push(k); } } catch { /* device storage is optional */ }
  return keys;
};
/**
 * Dismissals this device remembered before they were saved to the account: the member's own and the device-wide
 * ones. They are carried over once, with the oldest possible time, so a later reset still clears them.
 */
export function legacyTourState(storage: Storage, userId: string): TourState {
  const seen: Record<string, number> = {};
  for (const key of legacyKeys(storage)) {
    const rest = key.slice(LEGACY_PREFIX.length);
    const id = rest.startsWith(`${userId}_`) ? rest.slice(userId.length + 1) : rest.startsWith("any_") ? rest.slice(4) : null;
    if (id && TOUR_ID.test(id)) seen[id] = 1;
  }
  return { seen, resetAt: 0 };
}
export function clearLegacyTours(storage: Storage) { for (const key of legacyKeys(storage)) { try { storage.removeItem(key); } catch { /* optional */ } } }

export function readDeviceTours(storage: Storage, userId: string): TourState {
  try { return normalizeTourState(JSON.parse(storage.getItem(tourStateKey(userId)) ?? "null")); } catch { return EMPTY_TOUR_STATE; }
}
export function writeDeviceTours(storage: Storage, userId: string, state: TourState) {
  try { storage.setItem(tourStateKey(userId), JSON.stringify(state)); } catch { /* the account copy is the one that counts */ }
}
