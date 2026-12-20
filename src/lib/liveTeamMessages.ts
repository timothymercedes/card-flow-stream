type TeamMessage = {
  id: string;
  created_at: string;
  [key: string]: unknown;
};

/** Both reads are already authorized. Keep old moderator history without moving or rewriting records. */
export function mergeLiveTeamMessages<T extends TeamMessage>(allowed: boolean, messages: T[], legacy: TeamMessage[]): (T | (TeamMessage & { legacyMod: true; audience: "host_mods" }))[] {
  if (!allowed) return [];
  return [
    ...messages,
    ...legacy.map((message) => ({ ...message, id: `legacy-mod:${message.id}`, audience: "host_mods" as const, legacyMod: true as const })),
  ].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}