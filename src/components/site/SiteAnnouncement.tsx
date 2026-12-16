import { useEffect, useState } from "react";
import { Megaphone, X } from "lucide-react";
import { tx } from "@/lib/phase2Text";
import type { SiteContent } from "@/lib/siteContent";
import { SiteLink } from "./SiteFooter";
import { useSiteContent } from "./useSiteContent";

const KEY = "pb.site-announcement.closed";
/** The Owner's website announcement, shown above the top bar. Closing it hides that announcement for the rest of the visit. */
export function SiteAnnouncement({ content, preview }: { content?: SiteContent; preview?: boolean }) {
  const published = useSiteContent(), a = (content ?? published).announcement;
  const [closed, setClosed] = useState<string | null>(null);
  useEffect(() => { try { setClosed(sessionStorage.getItem(KEY)); } catch { /* private browsing */ } }, []);
  if (!a.show || !a.text || (!preview && closed === a.text)) return null;
  return (
    <div role="status" data-testid="site-announcement" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-gold/40 bg-gold/15 px-3 py-1.5 text-sm">
      <p className="flex min-w-0 items-center justify-center gap-2 text-center"><Megaphone className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" /><span className="min-w-0">{tx(a.text)}{a.to && <> <SiteLink link={{ to: a.to, label: "Learn more" }} {...(preview ? { preview } : {})} className="font-semibold text-gold underline" /></>}</span></p>
      {!preview && <button type="button" aria-label={tx("Close announcement")} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-foreground/10" onClick={() => { try { sessionStorage.setItem(KEY, a.text); } catch { /* private browsing */ } setClosed(a.text); }}><X className="h-4 w-4" aria-hidden="true" /></button>}
    </div>
  );
}
