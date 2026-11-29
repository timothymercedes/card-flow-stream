import { isApprovedPublicStore } from '@/lib/storeSharing';
import { canonicalStoreUrl } from '@/lib/designStudio';
import { StoreLinkActions } from './StoreLinkActions';
import { StoreShareSheet } from './StoreShareQR';

export function OwnerStoreSharing({profile}:{profile:{id:string;username:string;shop_name?:string|null;is_seller?:boolean;seller_status?:string}|null|undefined}) {
  if (!profile || !isApprovedPublicStore(profile)) return <p role="status" className="py-3 text-sm text-muted-foreground">Public store sharing is available after seller approval.</p>;
  const storeName=profile.shop_name||`${profile.username}’s Shop`;
  return <section aria-label="Your public store link" className="min-w-0 space-y-3 border-y border-border py-4">
    <h2 className="text-sm font-semibold text-primary">Your public Marketplace store</h2>
    <p className="select-all break-all text-sm">{canonicalStoreUrl(profile.username)}</p>
    <div className="flex flex-wrap gap-2 [&_button]:min-h-11"><StoreLinkActions username={profile.username} storeName={storeName}/><StoreShareSheet username={profile.username} storeName={storeName}/></div>
  </section>;
}