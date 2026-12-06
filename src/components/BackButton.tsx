import { useRouter, useLocation } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from '@/components/ui/button';
import { backFallback, hasPreviousAppPage, internalPath } from '@/lib/backNavigation';
import { navigationLedger } from '@/lib/backNavigationBrowser';

export function BackButton({ to, className = "" }: { to?: string; className?: string }) {
  const router = useRouter();
  const loc = useLocation();
  // Hide on home
  if (loc.pathname === "/") return null;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Back"
      title="Back"
      onClick={() => {
        if (hasPreviousAppPage(navigationLedger(), router.history.location)) router.history.back();
        else void router.navigate({ href: (to && internalPath(to)) || backFallback(loc.href), replace: true });
      }}
      className={`h-11 w-11 shrink-0 text-foreground ${className}`}
    >
      <ArrowLeft className="h-4 w-4" />
    </Button>
  );
}
