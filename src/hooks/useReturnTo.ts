import { useRouterState } from "@tanstack/react-router";

/** The page the visitor is on (path, search and hash), so a sign-in link can bring them back to it. */
export function useReturnTo(): string {
  return useRouterState({ select: (s) => s.location.href });
}
