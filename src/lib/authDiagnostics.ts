const STORAGE_KEY = "pullbidlive.authDiagnostics";
const MAX_ENTRIES = 120;

type AuthLogLevel = "log" | "warn" | "error";
type AuthLogTag = "auth-oauth" | "native-auth" | "auth-deeplink";

export function sanitizeAuthDiagnostic(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(/https?:\/\/[^\s]+/g, raw => {
    try { const url = new URL(raw); url.search = ''; url.hash = ''; return url.toString(); } catch { return '[redacted-url]'; }
  });
  if (Array.isArray(value)) return value.map(sanitizeAuthDiagnostic);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => {
      const lower = key.toLowerCase();
      if (['token', 'secret', 'code', 'state', 'cookie', 'authorization', 'password', 'credential'].some(word => lower.includes(word))) {
        if (typeof entry === "string") return [key, entry ? `[redacted:${entry.length}]` : ""];
        return [key, "[redacted]"];
      }
      return [key, sanitizeAuthDiagnostic(entry)];
    }),
  );
}

export function authDiagnostic(tag: AuthLogTag, message: string, data?: unknown, level: AuthLogLevel = "log") {
  const safeData = sanitizeAuthDiagnostic(data);
  const entry = { ts: new Date().toISOString(), tag, message, data: safeData };

  if (level === "error") console.error(`[${tag}] ${message}`, safeData ?? "");
  else if (level === "warn") console.warn(`[${tag}] ${message}`, safeData ?? "");
  else console.log(`[${tag}] ${message}`, safeData ?? "");

  if (typeof window === "undefined") return;
  try {
    const existing = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    const next = Array.isArray(existing) ? [...existing.map(sanitizeAuthDiagnostic), entry].slice(-MAX_ENTRIES) : [entry];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    (window as any).__PULLBID_AUTH_DIAGNOSTICS__ = next;
  } catch {
    // Diagnostics must never block login.
  }
}

export function getAuthDiagnostics() {
  if (typeof window === "undefined") return [];
  try {
    const existing = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(existing) ? existing.map(sanitizeAuthDiagnostic) : [];
  } catch {
    return [];
  }
}