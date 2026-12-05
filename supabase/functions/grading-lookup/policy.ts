// Pure rules for the grading lookup, shared by the function and its tests (no Deno or network APIs here).
export const GRADERS = ["psa", "cgc", "bgs"] as const;
export type Grader = (typeof GRADERS)[number];
export const GRADING_LOOKUP_EVENT = "grading_lookup";
/** Paid certificate lookups one member may run. */
export const LOOKUPS_PER_HOUR = 10;
export const LOOKUPS_PER_DAY = 30;

export function isGrader(value: string): value is Grader {
  return (GRADERS as readonly string[]).includes(value);
}

/** Refuses anything that is not a plausible certificate number before any paid lookup. */
export function certProblem(grader: Grader, cert: string): string | null {
  const ok = grader === "psa" ? /^\d{5,12}$/.test(cert) : /^[A-Za-z0-9-]{4,20}$/.test(cert);
  return ok ? null : "That doesn't look like a valid certificate number.";
}

/** Counts include the lookup being attempted, so the limit can never be passed by simultaneous requests. */
export function lookupQuotaProblem(counts: { lastHour: number; lastDay: number }): string | null {
  if (!Number.isFinite(counts.lastHour) || !Number.isFinite(counts.lastDay)) return "Certificate lookups are temporarily unavailable.";
  if (counts.lastDay > LOOKUPS_PER_DAY) return `You've reached today's limit of ${LOOKUPS_PER_DAY} certificate lookups. Try again tomorrow.`;
  if (counts.lastHour > LOOKUPS_PER_HOUR) return `You've reached the limit of ${LOOKUPS_PER_HOUR} certificate lookups per hour. Try again later.`;
  return null;
}

export type CertFields = { grade: string | null; pop_data: Record<string, unknown>; slab_image_url: string | null; raw: unknown; verified_at: string };
export type CertRow = CertFields & { vault_card_id: string; user_id: string; grader: Grader; cert_number: string };

/** Storage the registration needs; the real one is backed by the unique (grader, cert_number) rule. */
export interface CertStore {
  ownerOf(grader: Grader, cert: string): Promise<string | null>;
  /** Plain insert, never an upsert: "conflict" means the certificate already has a row. */
  insert(row: CertRow): Promise<"inserted" | "conflict" | "error">;
  /** Updates only a row already owned by userId; returns how many rows changed. */
  refreshOwn(userId: string, grader: Grader, cert: string, fields: CertFields & { vault_card_id: string }): Promise<number>;
}

export type RegisterOutcome = "registered" | "refreshed" | "taken" | "failed";

/**
 * A certificate belongs to the first member who registers it. Later members are refused, and the
 * existing row is only ever refreshed by its own owner, so no path can hand it to someone else.
 */
export async function registerCertificate(store: CertStore, row: CertRow): Promise<RegisterOutcome> {
  const { user_id, grader, cert_number, vault_card_id, ...fields } = row;
  const inserted = await store.insert(row);
  if (inserted === "inserted") return "registered";
  if (inserted === "error") return "failed";
  const owner = await store.ownerOf(grader, cert_number);
  if (owner !== user_id) return owner ? "taken" : "failed";
  return (await store.refreshOwn(user_id, grader, cert_number, { ...fields, vault_card_id })) === 1 ? "refreshed" : "failed";
}
