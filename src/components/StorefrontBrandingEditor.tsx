import { useEffect, useState } from "react";
import { managedStorageUpload } from "@/lib/uploadTasks";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { saveStoreBranding } from "@/lib/storeStudio.functions";
import { Button } from "@/components/ui/button";
import { STORE_BANNER_BUCKET } from "@/lib/storefrontPresentation";
import { OwnerDesignStudio, studioDraft } from './OwnerDesignStudio';
import { croppedImageFile } from '@/lib/designStudio';
import {storeBrandingPatch,isActiveFeaturedListing} from '@/lib/storeStudio';
import { OwnerStoreSharing } from './OwnerStoreSharing';
import { isApprovedPublicStore } from '@/lib/storeSharing';

type Social = { twitter?: string; instagram?: string; tiktok?: string; youtube?: string; website?: string };

export function StorefrontBrandingEditor({ onSaved, branding }: { onSaved?: () => void | Promise<void>; branding?: Record<string, any> }) {
  const { user, profile } = useAuth();
  const p = branding ?? profile as any;
  const [bio, setBio] = useState<string>(p?.bio || "");
  const [bannerUrl, setBannerUrl] = useState<string>(p?.banner_url || "");
  const [accent, setAccent] = useState<string>(p?.accent_color || "#10b981");
  const [social, setSocial] = useState<Social>((p?.social_links as Social) || {});
  const [featuredText, setFeaturedText] = useState<string>(((p?.featured_listing_ids as string[]) || []).join(", "));
  const [myListings, setMyListings] = useState<any[]>([]);
  const [listingsError,setListingsError]=useState('');
  const persistStore = useServerFn(saveStoreBranding);
  const [studioOpen, setStudioOpen] = useState(false);
  const [logoUrl,setLogoUrl] = useState<string|null>(p?.store_logo_url??null);
  const shopNameLocked=((profile as unknown as {shop_name_changes?:number}|null)?.shop_name_changes??0)>=1&&!!p?.shop_name;

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data,error } = await supabase
        .from("listings")
        .select("id, title, image_url, auction_status, is_auction, listing_type, auction_ends_at")
        .eq("seller_id", user.id)
        .eq("visibility", "public").eq("channel", "marketplace").eq("is_demo",false).is("closed_at",null).gt("expires_at",new Date().toISOString()).eq("auction_status","active")
        .order("created_at", { ascending: false })
        .limit(40);
      setListingsError(error?'Eligible listings unavailable. Featured selection cannot be saved until the read succeeds.':'');
      setMyListings(error?[]:(data||[]).filter(row=>isActiveFeaturedListing(row,Date.now())));
    })();
  }, [user?.id]);

  if(!user||p?.id!==user.id)return <p role="status" className="text-sm text-muted-foreground">Store customization is available only to its signed-in owner.</p>;
  return (
    <div className="min-w-0 space-y-5 py-2 [&_input:not([type=color]):not([type=file])]:min-h-11 [&_input:not([type=color]):not([type=file])]:min-w-0 [&_input:not([type=color]):not([type=file])]:w-full [&_input:not([type=color]):not([type=file])]:text-base [&_textarea]:text-base sm:[&_input]:text-sm sm:[&_textarea]:text-sm">
      <div>
        <p className="text-sm font-bold">Your store, independently branded</p>
        <p className="text-xs text-muted-foreground">Marketplace storefront · @{p?.username || "username"}</p>
      </div>
      <Button asChild variant="ghost"><Link to="/settings">Manage shop name</Link></Button>
      <OwnerStoreSharing profile={p}/>
      <Button variant="outline" onClick={()=>setStudioOpen(v=>!v)}>{studioOpen?'Close design controls':'Open Store Design Studio'}</Button>
      {listingsError&&<p role="alert" className="text-sm text-destructive">{listingsError}</p>}
      {studioOpen&&user&&p?.id===user.id&&<OwnerDesignStudio kind="store" shareStoreApproved={isApprovedPublicStore(p)} storeNameLocked={shopNameLocked} name={p?.shop_name||`${p?.username}’s Shop`} username={p?.username||''} initial={{...studioDraft(logoUrl,[bannerUrl||null]),shape:'square',background:'image',store:{title:p?.shop_name||'',bio,accent,social:{...social},featuredIds:featuredText.split(/[,\s]+/).filter(id=>myListings.some(l=>l.id===id)),showFeatured:true,sectionOrder:'featured-first',spacing:20}}} listings={myListings} onCancel={()=>setStudioOpen(false)} onSave={async draft=>{
        if(!draft.store||p?.id!==user.id)throw new Error('Only the authenticated store owner can save branding.');
        const {data:eligible,error:listingError}=await supabase.from('listings').select('id,auction_status,is_auction,listing_type,auction_ends_at').eq('seller_id',user.id).eq('visibility','public').eq('channel','marketplace').eq('is_demo',false).is('closed_at',null).gt('expires_at',new Date().toISOString()).eq('auction_status','active');
        if(listingError)throw new Error('Eligible listings could not be checked. No branding was saved.');
        const brandingPatch=storeBrandingPatch(draft.store,(eligible??[]).filter(row=>isActiveFeaturedListing(row,Date.now())).map(l=>l.id));
        const updates:{store_logo_url?:string|null;banner_url?:string|null}={};
        if(draft.avatar.changed){
          if(draft.avatar.src){const file=await croppedImageFile(draft.avatar.src,draft.avatar.crop,1,'store-logo',1000);const path=`${user.id}/store-logo-${crypto.randomUUID()}.jpg`;const {error}=await managedStorageUpload(STORE_BANNER_BUCKET,path,file,{contentType:'image/jpeg',label:'Storefront picture'});if(error)throw new Error(error.message);updates['store_logo_url']=supabase.storage.from(STORE_BANNER_BUCKET).getPublicUrl(path).data.publicUrl;}else updates['store_logo_url']=null;
        }
        const banner=draft.panels[0];
        if(banner?.changed){if(banner.src){const file=await croppedImageFile(banner.src,banner.crop,3,'store-banner');const path=`${user.id}/banner-${crypto.randomUUID()}.jpg`;const {error}=await managedStorageUpload(STORE_BANNER_BUCKET,path,file,{contentType:'image/jpeg',label:'Storefront picture'});if(error)throw new Error(error.message);updates['banner_url']=supabase.storage.from(STORE_BANNER_BUCKET).getPublicUrl(path).data.publicUrl;}else updates['banner_url']=null;}
        const requestedName=draft.store.title.trim();
        if(requestedName&&(!/^[A-Za-z0-9_ -]{3,30}$/.test(requestedName)))throw new Error('Shop name must be 3–30 letters, numbers, spaces, underscores or hyphens.');
        const patch={...brandingPatch,...updates,...(requestedName&&requestedName!==(p?.shop_name??'')?{shop_name:requestedName}:{})};
        const data=await persistStore({data:patch});
        if(!data)throw new Error('Saved store branding could not be read back.');
        setLogoUrl(data.store_logo_url);setBannerUrl(data.banner_url??'');setBio(data.bio??'');setAccent(data.accent_color??accent);setSocial((data.social_links??{}) as Social);setFeaturedText((data.featured_listing_ids??[]).join(', '));
        await onSaved?.();
        return {...studioDraft(data.store_logo_url,[data.banner_url]),shape:'square',background:'image',store:{...draft.store,title:data.shop_name??'',accent:data.accent_color??accent,showFeatured:true,sectionOrder:'featured-first' as const,spacing:20}};
      }} />}

    </div>
  );
}
