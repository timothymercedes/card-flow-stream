import { BACK_HISTORY_KEY, internalPath, rememberLocation, type BackLedger, type BackLocation } from './backNavigation';
let memoryLedger: BackLedger = {};
export function navigationLedger(): BackLedger {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(BACK_HISTORY_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return memoryLedger;
    const ledger: BackLedger = { ...memoryLedger };
    for (const [index, entry] of Object.entries(raw)) {
      if (entry && typeof entry === 'object' && 'key' in entry && 'href' in entry &&
          typeof entry.key === 'string' && typeof entry.href === 'string' && internalPath(entry.href)) {
        ledger[index] = { key: entry.key, href: entry.href };
      }
    }
    return ledger;
  } catch { return memoryLedger; }
}
export function recordBackLocation(location: BackLocation, pushed = false) {
  memoryLedger = rememberLocation(navigationLedger(), location, pushed);
  try { sessionStorage.setItem(BACK_HISTORY_KEY, JSON.stringify(memoryLedger)); } catch { /* memory fallback */ }
}
