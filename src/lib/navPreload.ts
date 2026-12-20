// Which pages to get ready ahead of a tap, and when not to. Only the page's own code is fetched: these pages read
// their content after they open, with the viewer's own permissions, so nothing is requested on anyone's behalf early.
import { BOTTOM_TABS } from "./navConfig";

export type ConnectionHint = { saveData?: boolean; effectiveType?: string } | undefined;
/** False on a data-saving or very slow connection: there, nothing is fetched before the member asks for it. */
export function preloadAllowed(connection: ConnectionHint): boolean {
  if (!connection) return true;
  return !connection.saveData && !["slow-2g", "2g"].includes(connection.effectiveType ?? "");
}
/** The main destinations other than the page already open, in menu order. */
export function preloadTargets(currentPath: string): string[] {
  const here = currentPath.replace(/\/+$/, "") || "/";
  return BOTTOM_TABS.map((t) => t.to).filter((to) => to !== here);
}
