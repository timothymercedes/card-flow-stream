import { tx, useTxLanguage } from '@/lib/phase2Text';
import { useEffect, useState } from 'react';
import { BatchLabelPrinter } from '@/components/BatchLabelPrinter';
import { csvCell } from '@/lib/managementLists';
export function SellerBulkOrders({ orders }: { orders: any[] }) {
  const [picked, setPicked] = useState<string[]>([]), [open,setOpen] = useState(false), [busy,setBusy] = useState(false);
  useEffect(() => { const ids = new Set(orders.map(o => o.id)); setPicked(p => p.filter(id => ids.has(id))); }, [orders]);
  useTxLanguage();
  const selected = orders.filter(o => picked.includes(o.id));
  function exportOrders() {
    const columns = ['Order number','Item','Buyer username','Division','Payment','Fulfillment','Total','Tracking','Created'];
    const rows = selected.map(o => [o.order_number ?? o.id,o.title,o.buyer_username,o.stream_id ? 'Live Auctions' : o.company_retail ? 'PB Store' : 'Marketplace',o.payment_status,o.status,o.amount,o.tracking_number,o.created_at]);
    const url = URL.createObjectURL(new Blob(["\uFEFF"+[columns,...rows].map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'PullBid-Live-selected-orders.csv'; a.click(); URL.revokeObjectURL(url);
  }
  async function packingSlips() {
    setBusy(true);
    try {
      const { jsPDF } = await import('jspdf'); const doc = new jsPDF();
      selected.forEach((o,i) => {
        if (i) doc.addPage();
        doc.setFontSize(18); doc.text('PullBid Live — Packing Slip', 15,20); doc.setFontSize(11);
        const lines = [`Order: ${o.order_number ?? o.id}`,`Item: ${o.title ?? ''}`,`Quantity: ${o.quantity ?? 1}`,`Buyer: ${o.buyer_username ?? ''}`,`Status: ${o.status ?? ''}`,`Tracking: ${o.tracking_number ?? 'Not recorded'}`,...[o.ship_name,o.ship_address,o.ship_address2,[o.ship_city,o.ship_state,o.ship_zip].filter(Boolean).join(', ')].filter(Boolean).map(String)];
        doc.text(doc.splitTextToSize(lines.join('\n'),180),15,35);
      }); doc.save('PullBid-Live-packing-slips.pdf');
    } finally { setBusy(false); }
  }
  return <section aria-label={tx("Bulk order tools")} className="pb-panel mb-3 p-3"><button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} className="min-h-11 text-sm font-bold text-primary">{tx("Bulk order tools")}{picked.length ? ` · ${tx("{{n}} selected", { n: picked.length })}` : ''}</button>{open && <div className="space-y-3"><p className="text-xs text-muted-foreground">{tx("Selection, exports and printing never buy postage or change an order. Packing slips show only delivery details you are currently allowed to read.")}</p><div className="max-h-60 overflow-y-auto">{orders.map(o => <label key={o.id} className="flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" checked={picked.includes(o.id)} onChange={e => setPicked(p => e.target.checked ? [...p,o.id] : p.filter(id => id !== o.id))}/><span className="min-w-0 truncate">{o.order_number ?? o.id} · {o.title}</span></label>)}</div><div className="flex flex-wrap gap-2"><button type="button" disabled={!selected.length} onClick={exportOrders} className="min-h-11 rounded-lg border border-border px-3 text-xs disabled:opacity-40">{tx("Export selected orders")}</button><button type="button" disabled={!selected.length || busy} onClick={() => void packingSlips()} className="min-h-11 rounded-lg border border-border px-3 text-xs disabled:opacity-40">{busy ? tx("Preparing packing slips…") : tx("Download packing slips")}</button><button onClick={() => setPicked([])} className="min-h-11 px-3 text-xs">{tx("Clear selection")}</button></div><BatchLabelPrinter orders={selected}/></div>}</section>;
}
