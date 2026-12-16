import { useRouterState } from "@tanstack/react-router";
import { safeReturnTo } from "@/lib/returnTo";

/** The page the visitor is on (path, search and anchor, never a sign-in token), so a sign-in link can bring them back to it. */
export function useReturnTo(): string {
  return useRouterState({ select: (s) => safeReturnTo(s.location.href) });
}
