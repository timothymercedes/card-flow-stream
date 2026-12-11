// Owner controls for shipping shortfall recovery. Every read and the change run as the signed-in person, so the
// database decides: the Owner and Admins may read, only the Owner may change (Admins view only).
import { shippingRecoveryTotals, type ShippingRecoveryEvent, type ShippingRecoveryView } from "./shippingShortfall";

type Db = any;
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883"]);
const EVENT_LIMIT = 5000;

export async function readShippingRecovery(db: Db, userId: string): Promise<ShippingRecoveryView | null> {
  const roles = await db.from("user_roles").select("role").eq("user_id", userId).in("role", ["owner", "admin"]);
  const held = new Set(((roles.data ?? []) as { role: string }[]).map((r) => r.role));
  if (roles.error || held.size === 0) return null;
  const [settings, history, events] = await Promise.all([
    db.from("shipping_recovery_settings").select("enabled,environment,dispute_window_hours,updated_at").limit(1),
    db.from("shipping_recovery_settings_history").select("id,enabled,dispute_window_hours,changed_at").order("id", { ascending: false }).limit(20),
    db.from("shipping_shortfall_debt_events").select("kind,amount_cents").order("id", { ascending: false }).limit(EVENT_LIMIT),
  ]);
  if (settings.error) {
    if (!MISSING.has(settings.error.code ?? "")) console.error("[shipping-recovery] read", settings.error.code, settings.error.message);
    return { installed: false };
  }
  const s = (settings.data ?? [])[0] as any;
  if (!s) return { installed: false };
  const rows: ShippingRecoveryEvent[] = ((events.data ?? []) as any[]).map((e) => ({ kind: e.kind, amountCents: Number(e.amount_cents) || 0 }));
  return {
    installed: true, canChange: held.has("owner"), enabled: s.enabled === true, environment: s.environment === "test" ? "test" : "production",
    disputeWindowHours: Number(s.dispute_window_hours) || 0, updatedAt: s.updated_at ?? null, totals: shippingRecoveryTotals(rows), complete: !events.error && rows.length < EVENT_LIMIT,
    history: ((history.data ?? []) as any[]).map((h) => ({ id: Number(h.id), enabled: h.enabled === true, disputeWindowHours: Number(h.dispute_window_hours) || 0, changedAt: String(h.changed_at) })),
  };
}

export async function setShippingRecovery(db: Db, enabled: boolean, disputeWindowHours: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await db.rpc("set_shipping_recovery_settings", { _enabled: enabled, _dispute_window_hours: disputeWindowHours });
  if (!error) return { ok: true };
  if (MISSING.has(error.code ?? "")) return { ok: false, error: "Shipping shortfall recovery is not installed yet." };
  if (/owner only/i.test(error.message ?? "") || error.code === "42501") return { ok: false, error: "Only the Owner can change this." };
  console.error("[shipping-recovery] set", error.code, error.message);
  return { ok: false, error: "That change was not saved. Nothing was changed." };
}
