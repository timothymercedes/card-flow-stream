/** Opens the browser's print dialog (print or "Save as PDF") for a plain-text document. Returns false when the browser blocked it. */
export function printPlainText(title: string, body: string, footer?: string): boolean {
  if (typeof window === "undefined") return false;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const w = window.open("", "_blank", "width=800,height=900");
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:14px/1.5 system-ui,sans-serif;margin:32px;color:#111}h1{font-size:20px}pre{white-space:pre-wrap;font:inherit}footer{margin-top:24px;font-size:12px;color:#555}</style></head><body><h1>${esc(title)}</h1><pre>${esc(body)}</pre>${footer ? `<footer>${esc(footer)}</footer>` : ""}</body></html>`);
  w.document.close(); w.focus(); w.print();
  return true;
}
