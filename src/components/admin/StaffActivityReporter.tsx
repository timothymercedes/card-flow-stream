import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { getTimesheetStatus, reportStaffActivity } from "@/lib/staffTimesheet.functions";

export const TIME_STATUS_KEY = (userId: string | undefined) => ["timesheet-status", userId] as const;

/**
 * Runs only inside the staff area and only while the person is clocked in and not on a break. Once a
 * minute, if the staff area is on screen and connected, it reports one yes/no: was anything clicked,
 * tapped or typed here in the last minute. It never looks at what, and it sends nothing while the tab is
 * in the background or offline, so that time is not mistaken for inactivity.
 */
export function StaffActivityReporter() {
  const { user } = useAuth();
  const status = useQuery({ queryKey: TIME_STATUS_KEY(user?.id), enabled: !!user, queryFn: useServerFn(getTimesheetStatus), staleTime: 30_000, retry: false });
  const report = useServerFn(reportStaffActivity);
  const s = status.data;
  const active = !!s && s.installed && s.is_staff && !!s.shift && !s.shift.break_started_at;
  useEffect(() => {
    if (!active) return;
    let interacted = true; // clocking in or returning from a break was itself an interaction
    const mark = () => { interacted = true; };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, mark, { passive: true });
    const send = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      const value = interacted; interacted = false;
      void report({ data: { interacted: value } }).catch(() => { if (value) interacted = true; });
    };
    send();
    const timer = setInterval(send, 60_000);
    return () => { clearInterval(timer); for (const e of events) window.removeEventListener(e, mark); };
  }, [active, report]);
  return null;
}
