import type { ReactNode } from "react";
import { useMemberActivity } from "@/hooks/useMemberActivity";
import type { ActivityState } from "@/lib/memberActivity";
import { tx } from "@/lib/phase2Text";

const COLOR: Record<Exclude<ActivityState, "none">, string> = {
  live: "bg-live",
  active: "bg-activity-active",
  recent: "bg-activity-recent",
  offline: "bg-activity-offline",
};

function label(state: Exclude<ActivityState, "none">): string {
  if (state === "live") return tx("Live now");
  if (state === "active") return tx("Active now");
  if (state === "recent") return tx("Recently active");
  return tx("Offline");
}

/**
 * The small activity indicator at the bottom-right of a profile picture. The parent must be `relative`.
 * Draws nothing for a member whose activity the viewer may not see. The ring takes the surface colour of the
 * page (or --activity-ring where a personal theme sets one), so it sits cleanly on any background.
 */
export function ActivityDot({ userId, className = "", inline = false }: { userId: string | null | undefined; className?: string; /** Beside a name where no picture is shown. */ inline?: boolean }) {
  const { state } = useMemberActivity(userId);
  if (state === "none") return null;
  return (
    <span
      role="img"
      data-activity={state}
      aria-label={label(state)}
      title={label(state)}
      className={`${inline ? "inline-block size-2 shrink-0 align-middle" : "pointer-events-none absolute bottom-0 right-0 z-[1] block aspect-square w-[28%] min-w-[7px] max-w-[14px]"} rounded-full ${COLOR[state]} ${className}`}
      style={inline ? undefined : { boxShadow: "0 0 0 2px var(--activity-ring, var(--background))" }}
    />
  );
}

/** Wraps any picture so it carries the indicator without changing the picture itself, its badges or its click. */
export function WithActivity({ userId, children, className = "" }: { userId: string | null | undefined; children: ReactNode; className?: string }) {
  if (!userId) return <>{children}</>;
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      {children}
      <ActivityDot userId={userId} />
    </span>
  );
}

