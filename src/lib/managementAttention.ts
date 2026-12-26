import { toolVisible, type MgmtTool } from './managementCenter';
import { badgeOf, type BadgeCount, type Count } from './memberAttention';
export type AttentionItem = { key: string; label: string; count: number | null; tool: MgmtTool };
/** Distinct queues are counted once, even when a tool has several placements in the menu. */
export function attentionTotal(items: readonly AttentionItem[]): number | null {
  const unique = new Map(items.map(i => [i.key, i.count]));
  return [...unique.values()].some(n => n == null) ? null : [...unique.values()].reduce<number>((s, n) => s + (n ?? 0), 0);
}
/** Each distinct queue's count once, for adding into a parent badge. */
export function attentionParts(items: readonly AttentionItem[]): Count[] {
  return [...new Map(items.map(i => [i.key, i.count])).values()];
}
/** The badge for a group of queues: the known work still shows as "at least" when one queue cannot be read. */
export function attentionBadge(items: readonly AttentionItem[]): BadgeCount {
  return badgeOf(attentionParts(items));
}
export function attentionForTools(items: readonly AttentionItem[], tools: readonly MgmtTool[], roles: readonly string[]) {
  const keys = new Set(tools.filter(t => toolVisible(t, roles)).map(t => t.key));
  return items.filter(i => keys.has(i.tool.key));
}
/** Queues with work waiting, largest first; a queue whose count could not be read stays listed after them, never hidden. */
export function attentionOrder(items: readonly AttentionItem[]): AttentionItem[] {
  return items.filter(i => i.count == null || i.count > 0).map((i, n) => [i, n] as const)
    .sort((a, b) => (b[0].count ?? -1) - (a[0].count ?? -1) || a[1] - b[1]).map(([i]) => i);
}
