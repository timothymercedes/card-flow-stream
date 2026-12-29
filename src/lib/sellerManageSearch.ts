// The address of the seller's management lists after the seller changes a tab, search, filter, sort or page.
// "View Order" links carry one order; that order is released as soon as the seller picks another tab or edits the
// search, otherwise the list kept snapping back to it.
export type ManageSearchPatch = { q?: string; page?: number; src?: string; sort?: string; tab?: string };
const KEPT = ["q", "tab", "src", "sort", "show", "order"] as const;

export function manageSearchAfter(current: URLSearchParams, patch: ManageSearchPatch): { q?: string; tab?: string; src?: string; sort?: string; show?: string; order?: string; page?: number } {
  const next: { q?: string; tab?: string; src?: string; sort?: string; show?: string; order?: string; page?: number } = {};
  const releaseOrder = "tab" in patch || "q" in patch;
  for (const key of KEPT) {
    const value = current.get(key);
    if (value && !(key === "order" && releaseOrder)) next[key] = value;
  }
  next["page"] = 1;
  for (const key of ["q", "tab", "src", "sort"] as const) {
    if (!(key in patch)) continue;
    const value = patch[key];
    if (!value) delete next[key]; else next[key] = value;
  }
  if (patch.page !== undefined) next.page = patch.page;
  return next;
}
