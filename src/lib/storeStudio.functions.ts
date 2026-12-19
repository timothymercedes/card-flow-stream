import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { assertOwnedStoreImage, assertStoreReadback, storeBrandingPatch, storeSaveInput, isActiveFeaturedListing } from './storeStudio';
import { STORE_BANNER_BUCKET } from './storefrontPresentation';

export const saveStoreBranding=createServerFn({method:'POST'})
  .middleware([requireSupabaseAuth])
  .inputValidator(input=>storeSaveInput.parse(input))
  .handler(async({data,context})=>{
    if(!context.userId)throw new Error('Sign in to customize your own store.');
    const input=storeSaveInput.parse(data),db=context.supabase,owner=context.userId;
    // No caller-selected seller IDs, service-role client or reputation fields.
    const current=await db.from('profiles').select('id,shop_name').eq('id',owner).single();
    if(current.error||!current.data)throw new Error('Your store could not be verified. Nothing was saved.');
    for(const [key,bucket] of [['store_logo_url',STORE_BANNER_BUCKET],['banner_url',STORE_BANNER_BUCKET]] as const){
      const prefix=db.storage.from(bucket).getPublicUrl(`${owner}/`).data.publicUrl;
      assertOwnedStoreImage(input[key],prefix);
    }
    const ids=input.featured_listing_ids;
    const now=Date.now();
    const eligible=ids.length?await db.from('listings').select('id,auction_status,is_auction,listing_type,auction_ends_at').in('id',ids)
      .eq('seller_id',owner).eq('visibility','public').eq('channel','marketplace').eq('is_demo',false)
      .is('closed_at',null).gt('expires_at',new Date(now).toISOString()).eq('auction_status','active'):{data:[],error:null};
    if(eligible.error)throw new Error('Featured listings could not be checked. Nothing was saved.');
    const normalized=storeBrandingPatch({title:'',bio:input.bio??'',accent:input.accent_color,social:input.social_links,featuredIds:ids,showFeatured:true,sectionOrder:'featured-first',spacing:20},(eligible.data??[]).filter(row=>isActiveFeaturedListing(row,now)).map(row=>row.id));
    const patch={...normalized,...('store_logo_url' in input?{store_logo_url:input.store_logo_url??null}:{}),...('banner_url' in input?{banner_url:input.banner_url??null}:{})};
    const requestedName=input.shop_name?.trim();
    const nameChanged=!!requestedName&&requestedName!==current.data.shop_name;
    // Use the existing audited rename RPC; never bypass its one-change/order rules with a profile update.
    if(nameChanged){
      const renamed=await db.rpc('change_shop_name',{_new_name:requestedName});
      if(renamed.error)throw new Error(renamed.error.message);
    }
    const write=await db.from('profiles').update(patch).eq('id',owner);
    if(write.error)throw new Error(nameChanged?'Shop name was saved, but the remaining branding failed. Reload before retrying.':'Store save failed. Please try again.');
    const read=await db.from('profiles').select('store_logo_url,banner_url,bio,accent_color,social_links,featured_listing_ids,shop_name').eq('id',owner).single();
    if(read.error)throw new Error('Store was submitted, but readback failed. Reload before trying again.');
    assertStoreReadback(patch,read.data);
    // A replaced logo or banner stays in the seller's Photos. The store is already saved, so this never fails the save.
    try{const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const {syncCurrentPicture}=await import('./memberPhotoAlbum.server');await syncCurrentPicture(supabaseAdmin,owner);}catch{/* Photos repeats this the next time it is opened */}
    if(nameChanged&&read.data.shop_name!==requestedName)throw new Error('Saved shop name could not be verified.');
    return read.data;
  });