// Local-time gate for scheduled jobs. The scheduler only understands UTC, so a
// job that must run at a fixed local hour all year is scheduled at both UTC
// hours that can map to it and sends { timeZone, localHour }; the handler runs
// only on the call that lands on that local hour (daylight-saving safe).
export type LocalHourGate = { timeZone: string; localHour: number };

export function localHourIn(now: Date, timeZone: string): number {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now);
  return Number(hour);
}

export function localDayKey(now: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Reads an optional gate from a scheduler body. Anything malformed is "no gate". */
export function parseLocalHourGate(body: unknown): LocalHourGate | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const timeZone = b["timeZone"];
  const localHour = b["localHour"];
  if (typeof timeZone !== "string" || typeof localHour !== "number") return null;
  if (!Number.isInteger(localHour) || localHour < 0 || localHour > 23) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    return null;
  }
  return { timeZone, localHour };
}

export function passesLocalHourGate(now: Date, gate: LocalHourGate | null): boolean {
  return gate === null || localHourIn(now, gate.timeZone) === gate.localHour;
}
