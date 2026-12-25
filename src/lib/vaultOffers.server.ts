// Server-only: Vault offers. Every step runs in the member's own session so the database decides who may act.
// When the Vault offer steps are not installed the answer is "not switched on"; there is no other path.
import { vaultOfferAnswered, vaultOfferCreated, vaultOfferState, VAULT_OFFERS_NOT_ON, type VaultOfferAction, type VaultOfferResult, type VaultOfferRole, type VaultOfferRow } from "./vaultOffers";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const missing = (e: { code?: string } | null) => !!e && (e.code === "PGRST202" || e.code === "42883" || e.code === "PGRST205" || e.code === "42P01");

export async function createVaultOffer(db: Db, p: { ownerId: string; cardId: string | null; cents: number; hours: number }): Promise<VaultOfferResult> {
  const { data, error } = await db.rpc("create_vault_offer", { _owner: p.ownerId, _card_id: p.cardId, _amount_cents: p.cents, _hours: p.hours });
  if (missing(error)) return { ok: false, message: VAULT_OFFERS_NOT_ON, notInstalled: true };
  if (error) return { ok: false, message: "The offer could not be sent. Nothing was changed." };
  return vaultOfferCreated(data);
}

export async function answerVaultOffer(db: Db, me: string, p: { offerId: string; action: VaultOfferAction; cents: number | null; hours: number | null }): Promise<VaultOfferResult> {
  const own = await db.from("vault_offers").select("owner_id,buyer_id").eq("id", p.offerId).maybeSingle();
  if (missing(own.error)) return { ok: false, message: VAULT_OFFERS_NOT_ON, notInstalled: true };
  if (own.error || !own.data || (own.data.owner_id !== me && own.data.buyer_id !== me)) return { ok: false, message: "This offer was not found." };
  const role: VaultOfferRole = own.data.owner_id === me ? "owner" : "buyer";
  const { data, error } = await db.rpc("respond_vault_offer", { _offer_id: p.offerId, _action: p.action, _amount_cents: p.action === "counter" ? p.cents : null, _hours: p.action === "counter" ? p.hours : null });
  if (missing(error)) return { ok: false, message: VAULT_OFFERS_NOT_ON, notInstalled: true };
  if (error) return { ok: false, message: "That did not go through. Nothing was changed." };
  return vaultOfferAnswered(data, p.action, role);
}

type Raw = { id: string; owner_id: string; buyer_id: string; kind: string; amount_cents: number; counter_cents: number | null; status: string; turn: string; expires_at: string | null; window_hours: number | null; payment_due_at: string | null; paid_at: string | null; created_at: string };

/** The member's Vault offers, received and sent. `available` is false while the feature is not installed. */
export async function loadVaultOffers(db: Db, me: string, nowMs = Date.now()): Promise<{ available: boolean; failed: boolean; rows: VaultOfferRow[] }> {
  const since = new Date(nowMs - 60 * 86_400_000).toISOString();
  const { data, error } = await db.from("vault_offers").select("id,owner_id,buyer_id,kind,amount_cents,counter_cents,status,turn,expires_at,window_hours,payment_due_at,paid_at,created_at")
    .or(`owner_id.eq.${me},buyer_id.eq.${me}`).gte("created_at", since).order("created_at", { ascending: false }).limit(100);
  if (missing(error)) return { available: false, failed: false, rows: [] };
  if (error) return { available: true, failed: true, rows: [] };
  const offers = (data ?? []) as Raw[];
  if (!offers.length) return { available: true, failed: false, rows: [] };
  const others = [...new Set(offers.map((o) => (o.owner_id === me ? o.buyer_id : o.owner_id)))];
  const [items, people] = await Promise.all([
    db.from("vault_offer_items").select("offer_id,card_name").in("offer_id", offers.map((o) => o.id)).order("card_name").limit(5000),
    db.rpc("public_profiles_by_ids", { _ids: others }),
  ]);
  const names: Record<string, string> = {};
  for (const p of (people.data ?? []) as Array<{ id: string; username: string | null }>) if (p.username) names[p.id] = p.username;
  const byOffer = new Map<string, string[]>();
  for (const i of (items.data ?? []) as Array<{ offer_id: string; card_name: string }>) byOffer.set(i.offer_id, [...(byOffer.get(i.offer_id) ?? []), i.card_name]);
  const rows: VaultOfferRow[] = [];
  for (const o of offers) {
    const state = vaultOfferState(o, nowMs); if (!state) continue;
    const role: VaultOfferRole = o.owner_id === me ? "owner" : "buyer";
    rows.push({ id: o.id, kind: o.kind === "whole" ? "whole" : "item", role, otherName: names[role === "owner" ? o.buyer_id : o.owner_id] ?? null, ownerId: o.owner_id,
      items: byOffer.get(o.id) ?? [], amountCents: Number(o.amount_cents), counterCents: o.counter_cents == null ? null : Number(o.counter_cents),
      state, myTurn: state === "open" && o.turn === role, expiresAt: o.expires_at, payBy: state === "accepted" ? o.payment_due_at : null,
      windowHours: o.window_hours ?? 24, createdAt: o.created_at });
  }
  return { available: true, failed: false, rows };
}
