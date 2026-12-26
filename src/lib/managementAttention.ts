import { toolVisible, type MgmtTool } from './managementCenter';
export type AttentionItem = { key: string; label: string; count: number | null; tool: MgmtTool };
/** Distinct queues are counted once, even when a tool has several placements in the menu. */
export function attentionTotal(items: readonly AttentionItem[]): number | null {
  const unique = new Map(items.map(i => [i.key, i.count]));
  return [...unique.values()].some(n => n == null) ? null : [...unique.values()].reduce<number>((s, n) => s + (n ?? 0), 0);
}
export function attentionForTools(items: readonly AttentionItem[], tools: readonly MgmtTool[], roles: readonly string[]) {
  const keys = new Set(tools.filter(t => toolVisible(t, roles)).map(t => t.key));
  return items.filter(i => keys.has(i.tool.key));
}
