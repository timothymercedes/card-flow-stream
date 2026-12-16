/**
 * Private testing program: which tester accounts a viewer must not see.
 * Testers and staff see everyone; regular members and signed-out visitors see no tester.
 */
export function testerHiddenIds(testerIds: readonly string[], viewerId: string | null, viewerIsStaff: boolean): Set<string> {
  if (viewerIsStaff || (viewerId !== null && testerIds.includes(viewerId))) return new Set();
  return new Set(testerIds);
}
