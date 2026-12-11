import { useState } from 'react';
import { Search } from 'lucide-react';
import { staffTier } from '@/lib/staffPortal';
import { trainingFor } from '@/lib/staffTraining';
import { MGMT_DEPARTMENTS, toolVisible } from '@/lib/managementCenter';
import { ToolLink } from './ManagementShell';

/** Searchable step-by-step guides for the signed-in staff member's role. */
export function StaffTrainingCenter({ roles }: { roles: readonly string[] }) {
  const [words, setWords] = useState('');
  const guides = trainingFor(staffTier(roles), words);
  const tools = new Map(MGMT_DEPARTMENTS.flatMap((d) => d.tools.map((t) => [t.key, t] as const)));
  return (
    <div className="space-y-4" data-testid="staff-training">
      <label className="relative block max-w-md">
        <span className="sr-only">Search the training guides</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Search guides, for example “appeal” or “clock in”" className="h-11 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm outline-hidden focus-visible:border-primary" />
      </label>
      {guides.length === 0 && <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No guide matches “{words.trim()}”.</p>}
      <div className="space-y-2">
        {guides.map((g) => {
          const tool = g.tool ? tools.get(g.tool) : undefined;
          return (
            <details key={g.key} className="group rounded-lg border border-border bg-card">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0"><span className="block font-semibold">{g.title}</span><span className="block text-sm text-muted-foreground">{g.summary}</span></span>
                <span className="shrink-0 text-xs font-semibold text-primary group-open:hidden">Open</span><span className="hidden shrink-0 text-xs font-semibold text-primary group-open:inline">Close</span>
              </summary>
              <div className="space-y-3 border-t border-border px-4 py-4 text-sm">
                <ol className="list-decimal space-y-1.5 pl-5">{g.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                <div><p className="font-semibold">Remember</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{g.remember.map((r) => <li key={r}>{r}</li>)}</ul></div>
                {tool && toolVisible(tool, roles) && <ToolLink tool={tool} className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 font-semibold text-primary hover:border-primary/60">Open {tool.label}</ToolLink>}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
