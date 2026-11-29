import { Copy,Share2 } from 'lucide-react';
import { Button } from './ui/button';
import { canonicalStoreUrl } from '@/lib/designStudio';
import { shareStoreLink } from '@/lib/storeSharing';
import { toast } from 'sonner';
export function StoreLinkActions({username,storeName}:{username:string;storeName:string}){
  const url=canonicalStoreUrl(username);
  return <><Button variant="outline" onClick={async()=>{try{await navigator.clipboard.writeText(url);toast.success('Store link copied');}catch{toast.error('Could not copy. Open the QR panel to select your public link.');}}}><Copy/>Copy Store Link</Button><Button variant="outline" onClick={async()=>{try{const outcome=await shareStoreLink({...(navigator.share?{share:(data:ShareData)=>navigator.share(data)}:{}),copy:text=>navigator.clipboard.writeText(text)},storeName,url);if(outcome!=='cancelled')toast.success(outcome==='shared'?'Store shared':'Store link copied');}catch{toast.error('Could not share. Open the QR panel to download or select your public link.');}}}><Share2/>Share Store</Button></>;
}