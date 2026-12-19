// Address slip for an untracked letter envelope. Pure and client-safe.
// It is an address sheet, not postage: the seller still needs a stamp. Every value is escaped before it is printed.
export type SlipAddress = { name?: string | null; line1?: string | null; line2?: string | null; city?: string | null; state?: string | null; zip?: string | null; country?: string | null };
export type EnvelopeSlip = { orderNumber: string; item: string; quantity: number; to: SlipAddress; from: SlipAddress };

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
export function addressLines(a: SlipAddress): string[] {
  const cityLine = [a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const country = a.country && a.country.toUpperCase() !== "US" ? a.country.toUpperCase() : "";
  return [a.name, a.line1, a.line2, cityLine, country].map((v) => String(v ?? "").trim()).filter(Boolean);
}
/** A slip can only be printed with a complete destination. */
export function slipReady(s: Pick<EnvelopeSlip, "to">): boolean {
  return !!(s.to.name && s.to.line1 && s.to.city && s.to.zip);
}
export const slipFileName = (orderNumber: string) => `PullBid-envelope-${orderNumber.replace(/[^A-Za-z0-9-]/g, "") || "order"}.html`;

export function envelopeSlipHtml(s: EnvelopeSlip): string {
  const block = (lines: string[]) => lines.map((l) => `<div>${esc(l)}</div>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(`Envelope ${s.orderNumber}`)}</title>
<style>
@page{size:6in 4in;margin:0.25in}
*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff}
.sheet{width:5.5in;min-height:3.5in;padding:0.1in;display:flex;flex-direction:column;justify-content:space-between}
.from{font-size:9pt;line-height:1.25}.to{font-size:14pt;font-weight:700;line-height:1.3;margin:0.35in 0 0.25in 1.4in}
.stamp{position:absolute;top:0.35in;right:0.35in;width:0.9in;height:1in;border:1px dashed #666;font-size:7pt;display:flex;align-items:center;justify-content:center;text-align:center;padding:4px}
.foot{font-size:8pt;border-top:1px solid #999;padding-top:4px}.note{font-size:7pt;color:#333;margin-top:2px}
@media print{.noprint{display:none}}
</style></head><body>
<div class="sheet">
<div class="from">${block(addressLines(s.from))}</div>
<div class="stamp">Place a USPS stamp here</div>
<div class="to">${block(addressLines(s.to))}</div>
<div class="foot">Order ${esc(s.orderNumber)} · ${esc(s.item)} × ${esc(Math.max(1, Math.floor(s.quantity)))}
<div class="note">Address sheet only — this is not postage and has no tracking. Add a stamp before mailing.</div></div>
</div></body></html>`;
}
