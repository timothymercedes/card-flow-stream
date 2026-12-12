import { useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronLeft, ChevronRight, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DepartmentPhoto } from "@/components/DepartmentPhoto";
import { useAuth } from "@/hooks/useAuth";
import { orderedDepartments } from "@/lib/departmentInterests";
import { departmentDisplayLabel } from "@/lib/departmentPhotography";
import { tx, useTxLanguage } from "@/lib/phase2Text";

/** Department shortcuts above Stories. Chosen interests change the order, never which departments are offered. */
export function HomeQuickAccess() {
  useTxLanguage();
  const { profile } = useAuth();
  const rail = useRef<HTMLElement>(null);
  const departments = orderedDepartments(profile?.interests);
  const move = (direction: -1 | 1) => rail.current?.scrollBy({
    left: direction * Math.max(240, (rail.current?.clientWidth ?? 480) * 0.75),
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });

  return (
    <section aria-labelledby="home-quick-access" className="mx-auto w-full max-w-7xl px-4 pb-4 pt-1 lg:px-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/25"><LayoutGrid className="h-4 w-4" aria-hidden="true" /></span>
          <div className="min-w-0">
            <h2 id="home-quick-access" className="text-base font-black tracking-tight">{tx("Quick Access")}</h2>
            <p className="text-xs text-muted-foreground">{tx("Shop by department")}</p>
          </div>
        </div>
        <div className="hidden shrink-0 gap-1 md:flex">
          <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" aria-label={tx("Previous departments")} title={tx("Previous departments")} onClick={() => move(-1)}><ChevronLeft className="h-5 w-5" /></Button>
          <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" aria-label={tx("More departments")} title={tx("More departments")} onClick={() => move(1)}><ChevronRight className="h-5 w-5" /></Button>
        </div>
      </div>
      <nav ref={rail} aria-label={tx("Quick Access departments")} className="home-rail no-scrollbar flex snap-x gap-2 overflow-x-auto overscroll-x-contain pb-1">
        {departments.map((department, index) => (
          <Link key={department.value} to="/marketplace/$department" params={{ department: department.slug }} search={{}}
            className="group flex h-16 w-44 shrink-0 snap-start items-center gap-2 overflow-hidden rounded-xl border border-border bg-card text-left transition-colors hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <DepartmentPhoto value={department.value} eager={index < 4} className="h-16 w-20 shrink-0 motion-safe:transition-transform motion-safe:group-hover:scale-105" />
            <span className="min-w-0 pr-2 text-xs font-bold leading-4">{tx(departmentDisplayLabel(department))}</span>
          </Link>
        ))}
        <Link to="/market" search={{ department: "all" }} className="flex h-16 w-32 shrink-0 snap-start items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/5 px-3 text-center text-xs font-bold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {tx("All departments")}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </Link>
      </nav>
    </section>
  );
}
