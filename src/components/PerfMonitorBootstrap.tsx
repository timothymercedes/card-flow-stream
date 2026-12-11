"use client";
import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { installGlobalPerfHandlers, noteRouteChangeDone, noteRouteChangeStart } from "@/lib/perfMonitor";

export function PerfMonitorBootstrap() {
  const router = useRouter();
  useEffect(() => {
    installGlobalPerfHandlers();
    // Moving between pages inside the app is timed apart from the first page load: from the tap until the new page is drawn.
    const offStart = router.subscribe("onBeforeNavigate", (e) => { if (e.pathChanged) noteRouteChangeStart(e.toLocation.pathname); });
    const offDone = router.subscribe("onRendered", (e) => { if (e.pathChanged) noteRouteChangeDone(e.toLocation.pathname); });
    return () => { offStart(); offDone(); };
  }, [router]);
  return null;
}
