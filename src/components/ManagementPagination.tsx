export function ManagementPagination({ page, pages, onPage }: { page: number; pages: number; onPage: (n: number) => void }) {
  if (pages <= 1) return null;
  return <nav aria-label="Record pages" className="my-3 flex items-center justify-between gap-3 text-xs"><button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} className="min-h-11 rounded-lg border border-border px-4 disabled:opacity-40">Previous page</button><span>Page {page} of {pages}</span><button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} className="min-h-11 rounded-lg border border-border px-4 disabled:opacity-40">Next page</button></nav>;
}
