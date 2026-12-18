/** Reads the real Stripe account's tax registrations and warns the Owner about thresholds. Never registers, files or pays anything. */
import { nexusAlert, nexusAlertBody, type StripeRegistration } from "./taxRegisterReview";

export async function liveStripeRegistrations(): Promise<{ ok: true; regs: StripeRegistration[] } | { ok: false }> {
  try {
    const { createStripeClient } = await import("@/lib/paymentClients.server");
    const list = await createStripeClient("live").tax.registrations.list({ status: "all", limit: 100 });
    return {
      ok: true,
      regs: list.data.filter((r) => r.country === "US").map((r) => ({
        state: String((r.country_options as { us?: { state?: string } }).us?.state ?? "").toUpperCase(), status: String(r.status), id: String(r.id), type: String((r.country_options as { us?: { type?: string } }).us?.type ?? ""),
        activeFrom: r.active_from ? new Date(r.active_from * 1000).toISOString().slice(0, 10) : null,
      })),
    };
  } catch { return { ok: false }; }
}

const DAYS_30 = 30 * 86400000;

/**
 * Nightly: tells every Owner when a state's paid sales approach or reach the threshold the Owner recorded for it.
 * One notice per state and level every 30 days. Reads orders and the register; changes neither.
 */
export async function sendTaxNexusAlerts(db: any, now = new Date()): Promise<{ checked: number; alerts: number; notified: number } | { error: true }> {
  const reg = await db.from("tax_state_register").select("code,name,status,nexus_sales_cents,nexus_transactions,warn_at_pct");
  if (reg.error) return { error: true };
  const rows = ((reg.data ?? []) as any[]).filter((r) => r.nexus_sales_cents != null || r.nexus_transactions != null);
  if (rows.length === 0) return { checked: 0, alerts: 0, notified: 0 };
  const byName = new Map<string, string>();
  for (const r of (reg.data ?? []) as any[]) { byName.set(String(r.code), String(r.code)); byName.set(String(r.name).toUpperCase(), String(r.code)); }
  const totals = new Map<string, { sales: number; n: number }>();
  const since = new Date(now.getTime() - 365 * 86400000).toISOString();
  for (let page = 0; page < 100; page++) {
    const { data, error } = await db.from("orders").select("id,amount,ship_state,ship_country").eq("payment_status", "paid").gte("paid_at", since).order("id").range(page * 1000, page * 1000 + 999);
    if (error) return { error: true };
    for (const o of (data ?? []) as any[]) {
      const country = String(o.ship_country ?? "US").trim().toUpperCase();
      if (country !== "US" && country !== "USA" && country !== "") continue;
      const code = byName.get(String(o.ship_state ?? "").trim().toUpperCase());
      if (!code) continue;
      const t = totals.get(code) ?? { sales: 0, n: 0 };
      t.sales += Math.round(Number(o.amount ?? 0) * 100); t.n++;
      totals.set(code, t);
    }
    if ((data ?? []).length < 1000) break;
  }
  const due = rows.flatMap((r) => {
    const t = totals.get(String(r.code)) ?? { sales: 0, n: 0 };
    const a = nexusAlert({ status: String(r.status), nexusSalesCents: r.nexus_sales_cents == null ? null : Number(r.nexus_sales_cents), nexusTransactions: r.nexus_transactions == null ? null : Number(r.nexus_transactions), warnAtPct: Number(r.warn_at_pct) }, t.sales, t.n);
    return (a.alert === "approaching" || a.alert === "reached") && a.pct != null ? [{ code: String(r.code), name: String(r.name), alert: a.alert, pct: a.pct }] : [];
  });
  if (due.length === 0) return { checked: rows.length, alerts: 0, notified: 0 };
  const owners = await db.from("user_roles").select("user_id").eq("role", "owner");
  if (owners.error) return { error: true };
  let notified = 0;
  for (const d of due) {
    const link = `/admin/tax?state=${d.code}&alert=${d.alert}`;
    for (const o of (owners.data ?? []) as any[]) {
      const seen = await db.from("notifications").select("id").eq("user_id", o.user_id).eq("link", link).gte("created_at", new Date(now.getTime() - DAYS_30).toISOString()).limit(1);
      if (seen.error || (seen.data ?? []).length > 0) continue;
      const ins = await db.from("notifications").insert({ user_id: o.user_id, type: "warning", body: nexusAlertBody(d.name, d.alert, d.pct), link });
      if (!ins.error) notified++;
    }
  }
  return { checked: rows.length, alerts: due.length, notified };
}
