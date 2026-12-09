import { useState } from "react";
import { useGroupChatsOn } from "@/hooks/useGroupChat";
import { tx } from "@/lib/phase2Text";
import { useTranslation } from "react-i18next";
import { Link } from "@tanstack/react-router";
import { CalendarDays, Clapperboard, Lock, PenSquare, Plus, Radio, Sparkles, Tag, Users, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { createOptions, type CreateKey, type CreateOption } from "@/lib/createMenu";

const ICON: Record<CreateKey, LucideIcon> = {
  post: PenSquare, reel: Clapperboard, sell: Tag, vault: Lock, flex: Sparkles, auction: Radio, schedule: CalendarDays, group: Users,
};

function Row({ option, onPick }: { option: CreateOption; onPick?: () => void }) {
  const Icon = ICON[option.key];
  const { t } = useTranslation();
  const body = (
    <>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold ring-1 ring-gold/30"><Icon className="h-4 w-4" aria-hidden="true" /></span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{t(`create.${option.key}`, option.label)}</span>
        <span className="block truncate text-xs text-muted-foreground">{option.key === "group" && option.to ? tx(option.hint) : t(`create.${option.key}Hint`, option.hint)}</span>
      </span>
    </>
  );
  if (!option.to) {
    return <div aria-disabled="true" className="flex w-full items-center gap-3 rounded-lg p-2 opacity-55">{body}<span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">{t("create.soon")}</span></div>;
  }
  return (
    <Link to={option.to as never} {...(option.params ? { params: option.params as never } : {})} {...(option.hash ? { hash: option.hash } : {})} {...(option.search ? { search: option.search as never } : {})} preload={false} {...(onPick ? { onClick: onPick } : {})} className="flex w-full items-center gap-3 rounded-lg p-2 hover:bg-muted focus-visible:bg-muted focus-visible:outline-hidden">
      {body}
    </Link>
  );
}

/**
 * The universal Create button: a gold "+ Create" with a dropdown on computers and the same
 * named button with a bottom sheet on phones (owner rule: never a bare plus). Options come from createOptions, so members only see what they may use.
 */
export function CreateMenu({ isSeller }: { isSeller: boolean }) {
  const [sheet, setSheet] = useState(false);
  const { t } = useTranslation();
  const groupChats = useGroupChatsOn();
  const options = createOptions({ signedIn: true, isSeller, groupChats });
  return (
    <>
      <div className="hidden md:block">
        <DropdownMenu>
          <DropdownMenuTrigger className="inline-flex h-9 items-center gap-1 rounded-full bg-gold px-3 text-xs font-bold text-gold-foreground shadow-sm hover:opacity-90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            <Plus className="h-4 w-4" aria-hidden="true" /> {t("create.title")}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72 p-1.5">
            <DropdownMenuLabel className="text-xs uppercase tracking-wider text-muted-foreground">{t("create.title")}</DropdownMenuLabel>
            {options.map((o) => o.to
              ? <DropdownMenuItem key={o.key} asChild className="p-0"><Row option={o} /></DropdownMenuItem>
              : <Row key={o.key} option={o} />)}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="md:hidden">
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetTrigger data-testid="create-button-phone" className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-gold px-3 text-xs font-bold text-gold-foreground shadow-sm">
            <Plus className="h-4 w-4" aria-hidden="true" /> {t("create.title")}
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]">
            <SheetHeader><SheetTitle>{t("create.title")}</SheetTitle></SheetHeader>
            <div className="grid gap-1 px-3 pb-2">
              {options.map((o) => <Row key={o.key} option={o} onPick={() => setSheet(false)} />)}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
