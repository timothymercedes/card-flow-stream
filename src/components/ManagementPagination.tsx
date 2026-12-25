import { tx, useTxLanguage } from '@/lib/phase2Text';
export function ManagementPagination({ page, pages, onPage }: { page: number; pages: number; onPage: (n: number) => void }) {
  useTxLanguage();
  if (pages <= 1) return null;
  return <nav aria-label={tx("Record pages")} className="my-3 flex items-center justify-between gap-3 text-xs"><button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} className="min-h-11 rounded-lg border border-border px-4 disabled:opacity-40">{tx("Previous page")}</button><span>{tx("Page {{page}} of {{pages}}", { page, pages })}</span><button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} className="min-h-11 rounded-lg border border-border px-4 disabled:opacity-40">{tx("Next page")}</button></nav>;
}
