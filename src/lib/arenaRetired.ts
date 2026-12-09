// PullBid Arena was retired (Phase 2, requirement 19). Nothing here starts a battle or changes a record: it
// only turns a member's own kept history into the few figures the retirement page shows.
export type ArenaBattleRow = { id: string; challenger_id: string; challenger_companion_id: string; winner_companion_id: string | null; battle_type: string; status: string; created_at: string };
export type ArenaHistory = { battles: number; wins: number; losses: number; firstAt: string | null; lastAt: string | null };

/** A member's own finished battles: how many, and how many their side won. Unfinished battles are left out, never counted as losses. */
export function summarizeArenaHistory(rows: readonly ArenaBattleRow[], me: string): ArenaHistory {
  const done = rows.filter((r) => r.status === "completed" || r.winner_companion_id !== null);
  let wins = 0;
  for (const r of done) {
    const challenger = r.challenger_id === me;
    const challengerWon = r.winner_companion_id === r.challenger_companion_id;
    if (r.winner_companion_id && challenger === challengerWon) wins++;
  }
  const times = done.map((r) => r.created_at).sort();
  return { battles: done.length, wins, losses: done.filter((r) => r.winner_companion_id).length - wins, firstAt: times[0] ?? null, lastAt: times.at(-1) ?? null };
}
/** A badge key as words, for a history list ("first_win" → "First win"). */
export function badgeLabel(key: string): string {
  const words = key.replace(/[_-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Badge";
}
