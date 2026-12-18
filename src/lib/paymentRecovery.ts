/** Small pure rules for the in-show payment recovery window. */
export type SavedCard = { id: string; brand: string | null; last4: string | null; exp_month: number | null; exp_year: number | null; is_default: boolean; created_at?: string };

/** One entry per physical card: the same card saved twice is offered once (preferred copy first, else the newest). */
export function distinctCards(cards: readonly SavedCard[]): SavedCard[] {
  const seen = new Map<string, SavedCard>();
  for (const c of cards) {
    const key = `${c.brand ?? ""}:${c.last4 ?? ""}:${c.exp_month ?? ""}:${c.exp_year ?? ""}`;
    const kept = seen.get(key);
    if (!kept || (c.is_default && !kept.is_default) || (c.is_default === kept.is_default && String(c.created_at ?? "") > String(kept.created_at ?? ""))) seen.set(key, c);
  }
  return [...seen.values()].sort((a, b) => Number(b.is_default) - Number(a.is_default) || String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
}

export function cardExpired(card: Pick<SavedCard, "exp_month" | "exp_year">, now = new Date()): boolean {
  if (!card.exp_month || !card.exp_year) return false;
  return card.exp_year < now.getFullYear() || (card.exp_year === now.getFullYear() && card.exp_month < now.getMonth() + 1);
}

/** "23h 59m", "4m 05s", or null once the time has passed or is unknown. */
export function timeLeftLabel(deadlineIso: string | null | undefined, nowMs: number): string | null {
  if (!deadlineIso) return null;
  const ms = new Date(deadlineIso).getTime() - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const total = Math.floor(ms / 1000), h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m ${String(s).padStart(2, "0")}s`;
}

const PLACEHOLDER_TITLE = /^\s*Bid\s*#\s*(\d+)\s*$/i;
/** A win the host never named is shown by its show, never as "Bid #1". */
export function winDisplayTitle(title: string | null | undefined, showTitle?: string | null): string {
  const t = String(title ?? "").trim();
  const m = PLACEHOLDER_TITLE.exec(t);
  if (!t) return showTitle?.trim() ? `Live auction win · ${showTitle.trim()}` : "Live auction win";
  if (!m) return t;
  return showTitle?.trim() ? `${showTitle.trim()} · Item ${m[1]}` : `Live auction win · Item ${m[1]}`;
}

/** The title recorded for a round the host started without naming the item: the show's name and the item's number. */
export function unnamedItemTitle(showTitle: string | null | undefined, round: number): string {
  const show = String(showTitle ?? "").trim().slice(0, 60);
  return show ? `${show} · Item ${round}` : `Live auction item ${round}`;
}

/** A pending bank challenge is not proof that the chosen card worked. */
export function canPreferRecoveryCard(status: string): boolean {
  return ["paid", "processing", "authorized"].includes(status);
}
