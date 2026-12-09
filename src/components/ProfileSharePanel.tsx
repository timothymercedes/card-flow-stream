import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { canonicalProfileUrl } from '@/lib/profileSharing';
import { tx, useTxLanguage } from '@/lib/phase2Text';

export function ProfileSharePanel({ username, owner = false }: { username: string; owner?: boolean }) {
  useTxLanguage();
  const url = canonicalProfileUrl(username);
  const [png, setPng] = useState('');
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false; setPng(''); setError(false);
    void QRCode.toDataURL(url, { width: 1000, margin: 4, errorCorrectionLevel: 'M' }).then(image => {
      if (!cancelled) setPng(image);
    }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [url, retry]);
  async function copy() {
    try { await navigator.clipboard.writeText(url); toast.success(tx('Profile link copied')); }
    catch { toast.error(tx('Copy failed. Select the link to copy it.')); }
  }
  async function share() {
    if (!navigator.share) { await copy(); return; }
    try { await navigator.share({ title: `@${username} — PullBid Live`, url }); }
    catch (failure) { if (!(failure instanceof Error && failure.name === 'AbortError')) toast.error(tx('Sharing is unavailable. Copy the link instead.')); }
  }
  function download() {
    if (!owner || !png) return;
    const anchor = document.createElement('a'); anchor.href = png;
    anchor.download = `${username.toLowerCase()}-profile-qr.png`; anchor.click();
  }
  return <section aria-label={tx('Profile QR and sharing')} className="min-w-0 space-y-4">
    {png ? <img src={png} width={200} height={200} alt={tx('Profile QR code')} data-qr-payload={url} className="mx-auto aspect-square w-48 max-w-full" /> : error ? <div role="alert"><p>{tx('Profile QR could not be generated.')}</p><Button variant="outline" onClick={() => setRetry(value => value + 1)}>{tx('Retry')}</Button></div> : <p role="status">{tx('Generating QR…')}</p>}
    <p className="select-all break-all text-center text-sm text-muted-foreground">{url}</p>
    <div className="flex flex-wrap justify-center gap-2">
      <Button variant="outline" onClick={() => void copy()}><Copy />{tx('Copy profile link')}</Button>
      <Button variant="outline" onClick={() => void share()}><Share2 />{tx('Share profile')}</Button>
      {owner && <Button variant="outline" disabled={!png} onClick={download}><Download />{tx('Download QR')}</Button>}
    </div>
  </section>;
}