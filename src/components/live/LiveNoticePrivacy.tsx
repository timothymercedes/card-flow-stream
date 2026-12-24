import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useLiveNoticePreference } from "@/hooks/useLiveNoticePreference";

export function LiveNoticeChoice({ userId }: { userId: string }) {
  const choice = useLiveNoticePreference(userId);
  return <div className="space-y-2">
    <button type="button" role="switch" aria-label="Announce my Live joins and departures" aria-checked={choice.on}
      disabled={!choice.ready || choice.saving} onClick={() => void choice.save(!choice.on).catch(() => toast.error("Your Live notice choice could not be saved. Please try again."))}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-border p-3 text-left disabled:opacity-50">
      <span className="min-w-0 text-sm font-semibold">Announce my Live joins and departures</span>
      <span className="shrink-0 text-sm font-bold">{choice.saving ? "Saving…" : choice.on ? "On" : "Off"}</span>
    </button>
    <p className="text-xs text-muted-foreground">Join and departure notices appear to the host and viewers in both Live Auctions and Flex Live. Off keeps your name private: notices say “Someone.” On allows your username in those notices, even when your profile activity is private. This applies to future notices, not notices already seen.</p>
    <p className="text-xs text-muted-foreground">Your profile Activity Status stays unchanged. Turning this off does not hide you from the host’s participant list. Brief reconnections do not create departure notices.</p>
    <p className="text-xs text-muted-foreground">Other already-open devices reload this choice when you return to their window or refresh. Notices already displayed are not removed.</p>
    {choice.failed && <button type="button" onClick={() => void choice.retry()} className="min-h-11 text-sm underline">Retry loading Live notice choice</button>}
  </div>;
}

export function LiveNoticePrivacy({ userId }: { userId?: string }) {
  const [open, setOpen] = useState(false);
  if (!userId) return null;
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><button type="button" className="min-h-11 shrink-0 rounded-full px-2 text-[11px] font-semibold" aria-label="Live notice privacy">My notices</button></DialogTrigger>
    <DialogContent><DialogHeader><DialogTitle>Live notice privacy</DialogTitle><DialogDescription>Choose whether your name appears in participation notices. Showing or hiding notices in your own chat is a separate choice.</DialogDescription></DialogHeader>
      <LiveNoticeChoice userId={userId} />
    </DialogContent>
  </Dialog>;
}