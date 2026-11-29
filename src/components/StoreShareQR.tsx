import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Printer, Share2, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { canonicalStoreUrl, safePrintText } from '@/lib/designStudio';
import { toast } from 'sonner';
import { Sheet, SheetTrigger, SheetContent, SheetTitle, SheetDescription } from './ui/sheet';
import { shareStoreLink } from '@/lib/storeSharing';
import { Link } from '@tanstack/react-router';

export function StoreShareSheet(props: { username:string;storeName:string }) {
  return <Sheet><SheetTrigger asChild><Button variant="outline"><QrCode />Store QR &amp; share</Button></SheetTrigger><SheetContent side="bottom" className="max-h-[90dvh] overflow-auto"><SheetTitle>{props.storeName}</SheetTitle><SheetDescription>Public storefront link</SheetDescription><StoreShareQR {...props} /></SheetContent></Sheet>;
}

export function StoreShareQR({ username, storeName }: { username: string; storeName: string }) {
  const url = canonicalStoreUrl(username);
  const [png, setPng] = useState(''); const [svg, setSvg] = useState(''); const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false; setPng(''); setSvg(''); setError('');
    void Promise.all([QRCode.toDataURL(url, { width: 1200, margin: 4, errorCorrectionLevel: 'M' }), QRCode.toString(url, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' })]).then(([p,s]) => { if (!cancelled) { setPng(p); setSvg(s); } }).catch(() => { if (!cancelled) setError('QR code unavailable. Please reopen sharing.'); });
    return () => { cancelled = true; };
  }, [url]);
  const download = (format: 'svg' | 'png') => {
    if (!png || !svg) return;
    const href = format === 'png' ? png : URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const a = document.createElement('a'); a.href = href; a.download = `${username}-store-qr.${format}`; a.click();
    if (format === 'svg') window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  const print = () => {
    if (!png) return;
    const win = window.open('', '_blank', 'width=640,height=780');
    if (!win) return toast.error('Allow pop-ups to print your store card.');
    // All user text escaped. Fixed print document has no account data or remote QR service.
    win.document.write(`<!doctype html><html><head><title>${safePrintText(storeName)} — Store card</title><style>body{font-family:Georgia,serif;max-width:420px;margin:40px auto;text-align:center;color:#202623;background:#fff}small{font-family:Arial,sans-serif}img{width:300px;height:300px}h1{overflow-wrap:anywhere}p{overflow-wrap:anywhere;font-family:Arial,sans-serif}@media print{body{margin:20mm auto}}</style></head><body><small>PULLBID LIVE · MARKETPLACE STORE</small><h1>${safePrintText(storeName)}</h1><img alt="Store QR" src="${png}"><p>${safePrintText(url)}</p></body></html>`);
    win.document.close(); win.onload = () => { win.focus(); win.print(); };
  };
  const copy=async()=>{try{await navigator.clipboard.writeText(url);toast.success('Store link copied');}catch{toast.error('Could not copy. Select the public store link and copy it manually.');}};
  const share=async()=>{try{const result=await shareStoreLink({...(navigator.share?{share:(data:ShareData)=>navigator.share(data)}:{}),copy:text=>navigator.clipboard.writeText(text)},storeName,url);if(result!=='cancelled')toast.success(result==='shared'?'Store shared':'Store link copied');}catch{toast.error('Sharing unavailable. Download the QR or copy the public link manually.');}};
  const shareImage=async()=>{
    if(!png)return;
    try{
      const blob=await (await fetch(png)).blob();const file=new File([blob],`${username}-store-qr.png`,{type:'image/png'});
      if(navigator.share&&navigator.canShare?.({files:[file]})){await navigator.share({title:storeName,files:[file]});toast.success('Store QR shared');}
      else{download('png');toast.success('Store QR downloaded');}
    }catch(error){if(!(error instanceof Error&&error.name==='AbortError'))toast.error('Could not share the QR image. Try Download PNG.');}
  };
  return <section className="store-qr-panel" aria-label="Store QR sharing">
    <div className="flex items-center gap-2"><QrCode className="size-5 text-primary" /><h3 className="font-semibold">Share your store</h3></div>
    <p className="mt-2 break-words font-serif text-lg">{storeName}</p><span className="text-xs font-semibold text-muted-foreground">PULLBID LIVE · MARKETPLACE STORE</span>
    {png ? <img src={png} width={180} height={180} alt={`QR code for ${storeName}`} className="store-qr-image" data-qr-payload={url} /> : <p role="status" className="py-4 text-sm text-muted-foreground">{error || 'Generating QR…'}</p>}
    <p className="select-all break-all text-xs text-muted-foreground">{url}</p>
    <nav aria-label="Store and personal destinations" className="mt-2 flex flex-wrap gap-2"><Button variant="link" asChild><Link to="/seller/$username" params={{username}}>Visit store</Link></Button><Button variant="link" asChild><Link to="/@{$username}" params={{username}}>Visit personal profile</Link></Button></nav>
    <div className="mt-3 flex flex-wrap gap-2 [&_button]:min-h-11"><Button variant="outline" size="sm" aria-label="Copy Store Link" onClick={()=>void copy()}><Copy />Copy Store Link</Button><Button variant="outline" size="sm" onClick={()=>void share()}><Share2 />Share Store</Button><Button variant="outline" size="sm" disabled={!png} onClick={()=>void shareImage()}><Share2 />Share QR image</Button><Button variant="outline" size="sm" disabled={!svg} onClick={() => download('svg')}><Download />Download SVG</Button><Button variant="outline" size="sm" disabled={!png} onClick={() => download('png')}><Download />Download PNG</Button><Button variant="outline" size="sm" disabled={!png} onClick={print}><Printer />Print store card</Button></div>
  </section>;
}