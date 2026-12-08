// PB Trade negotiation privacy (owner rule, Dec 8 2026): a member never receives the other member's
// valuations, purchase prices or any value comparison. Everything a trade screen sends about the other
// member's cards goes through these helpers so a money field cannot be added by accident.

/** Columns a trade may read about the OTHER member's Vault cards. No valuation or purchase columns. */
export const TRADE_PARTNER_CARD_COLUMNS =
  "id, user_id, name, image_url, condition, is_graded, grader, grade, tcg_set, tcg_number, card_identity_id, accept_trades, trade_plus_cash, collection_only, status, visibility";

/** Columns a member may read from trade item records. The stored value snapshot is never included. */
export const TRADE_ITEM_COLUMNS = "id, trade_id, owner_side, owner_id, vault_card_id, card_name, card_image_url, created_at";

export type PartnerTradeCard = {
  id: string; name: string; image_url: string | null;
  condition: string | null; grade: string | null; set: string | null; number: string | null;
};
export type OwnTradeCard = PartnerTradeCard & { value: number };

type Row = Record<string, unknown>;
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** The other member's card: description, condition and authenticity details only. */
export function partnerTradeCard(row: Row): PartnerTradeCard {
  const grader = text(row["grader"]);
  const grade = row["grade"] == null || row["grade"] === "" ? null : String(row["grade"]);
  return {
    id: String(row["id"]), name: String(row["name"] ?? ""), image_url: text(row["image_url"]),
    condition: text(row["condition"]),
    grade: row["is_graded"] === true && grade ? [grader, grade].filter(Boolean).join(" ") : null,
    set: text(row["tcg_set"]), number: text(row["tcg_number"]),
  };
}

/** The caller's own card: the same details plus their private valuation. */
export function ownTradeCard(row: Row): OwnTradeCard {
  return { ...partnerTradeCard(row), value: Number(row["market_price"] ?? row["estimated_value"] ?? 0) || 0 };
}
