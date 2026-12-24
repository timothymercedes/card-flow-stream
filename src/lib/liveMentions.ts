// "@" suggestions in the live chat box. Pure: the page supplies who is in the show, who the member follows
// and the wider member search; this decides the order and who is left out.

export type MentionPerson = { id: string; username: string; avatar_url?: string | null };
export type MentionGroup = "live" | "following" | "members";
export type MentionSuggestion = { group: MentionGroup; person: MentionPerson };

export const MENTION_GROUP_LABEL: Record<MentionGroup, string> = {
  live: "In this live",
  following: "People you follow",
  members: "Other members",
};

/** The name being typed after an "@" at the end of the text, or null when the member is not tagging. */
export function mentionQuery(text: string): string | null {
  const match = /(?:^|\s)@([A-Za-z0-9_]*)$/.exec(text);
  return match ? (match[1] ?? "") : null;
}

/** Puts the chosen name in place of the half-typed one. */
export function applyMention(text: string, username: string): string {
  return text.replace(/@([A-Za-z0-9_]*)$/, `@${username} `);
}

function matches(query: string, people: readonly MentionPerson[]): MentionPerson[] {
  const q = query.toLowerCase();
  const named = people.filter((p) => p.id && /^[A-Za-z0-9_]+$/.test(p.username ?? ""));
  if (!q) return named;
  const starts = named.filter((p) => p.username.toLowerCase().startsWith(q));
  const contains = named.filter((p) => !p.username.toLowerCase().startsWith(q) && p.username.toLowerCase().includes(q));
  return [...starts, ...contains];
}

/**
 * People already in the show first (to direct a message at them), then people the member follows (to bring
 * them in), then everyone else. Each person appears once; the member and anyone blocked or removed never appear.
 */
export function rankMentions(
  query: string,
  sources: { live: readonly MentionPerson[]; following: readonly MentionPerson[]; members: readonly MentionPerson[] },
  exclude: { selfId?: string | null | undefined; hidden?: ReadonlySet<string> },
  limit = 8,
): MentionSuggestion[] {
  const seen = new Set<string>();
  const out: MentionSuggestion[] = [];
  for (const group of ["live", "following", "members"] as const) {
    for (const person of matches(query, sources[group])) {
      if (out.length >= limit) return out;
      if (person.id === exclude.selfId || exclude.hidden?.has(person.id) || seen.has(person.id)) continue;
      seen.add(person.id);
      out.push({ group, person });
    }
  }
  return out;
}
