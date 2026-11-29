import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STORE_BANNER_BUCKET, brandingImageExtension, storefrontSocialUrl } from "@/lib/storefrontPresentation";
import { OwnerDesignStudio, studioDraft } from './OwnerDesignStudio';
import { croppedImageFile } from '@/lib/designStudio';
import {storeBrandingPatch,assertStoreReadback} from '@/lib/storeStudio';
import {validateProfileImage} from '@/lib/profileImageValidation';

const ACCENT_PRESETS = ["#6366f1", "#ec4899", "#f59e0b", "#10b981", "#3b82f6", "#ef4444", "#8b5cf6", "#14b8a6"];

type Social = { twitter?: string; instagram?: string; tiktok?: string; youtube?: string; website?: string };

export function StorefrontBrandingEditor({ onSaved, branding }: { onSaved?: () => void | Promise<void>; branding?: Record<string, any> }) {
  const { user, profile } = useAuth();
  const p = branding ?? profile as any;
  const [bio, setBio] = useState<string>(p?.bio || "");
  const [bannerUrl, setBannerUrl] = useState<string>(p?.banner_url || "");
  const [accent, setAccent] = useState<string>(p?.accent_color || "#6366f1");
  const [social, setSocial] = useState<Social>((p?.social_links as Social) || {});
  const [featuredText, setFeaturedText] = useState<string>(((p?.featured_listing_ids as string[]) || []).join(", "));
  const [myListings, setMyListings] = useState<any[]>([]);
  const [listingsError,setListingsError]=useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [logoUrl,setLogoUrl] = useState<string|null>(p?.store_logo_url??null);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data,error } = await supabase
        .from("listings")
        .select("id, title, image_url")
        .eq("seller_id", user.id)
        .eq("visibility", "public").eq("channel", "marketplace").eq("is_demo",false).is("closed_at",null).gt("expires_at",new Date().toISOString()).not("auction_status","in","(draft,private,cancelled)")
        .order("created_at", { ascending: false })
        .limit(40);
      setListingsError(error?'Eligible listings unavailable. Featured selection cannot be saved until the read succeeds.':'');
      setMyListings(error?[]:data || []);
    })();
  }, [user?.id]);

  async function uploadBanner(file: File) {
    if (!user || p?.id!==user.id) return;
    let ext: string;
    try { ext = brandingImageExtension(file); } catch (e) { return toast.error(e instanceof Error ? e.message : 'Invalid image.'); }
    setUploading(true);
    try {
      await validateProfileImage(file);
      const path = `${user.id}/banner-${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(STORE_BANNER_BUCKET).upload(path, file, { upsert: false, cacheControl: "3600", contentType: file.type });
      if (error) throw error;
      setBannerUrl(supabase.storage.from(STORE_BANNER_BUCKET).getPublicUrl(path).data.publicUrl);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Banner upload failed.'); }
    finally { setUploading(false); }
  }

  async function save() {
    if (!user || p?.id!==user.id) return;
    setBusy(true);
    const featured = featuredText
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(id=>myListings.some(l=>l.id===id))
      .slice(0, 6);
    const normalized: Social = {};
    for (const [platform, value] of Object.entries(social)) {
      if (!value.trim()) continue;
      const url = storefrontSocialUrl(platform, value);
      if (!url) { setBusy(false); return toast.error(`Check your ${platform} link.`); }
      normalized[platform as keyof Social] = url;
    }
    const { data: saved, error } = await (supabase.from("profiles") as any)
      .update({
        bio: bio.slice(0, 280) || null,
        banner_url: bannerUrl || null,
        accent_color: accent || null,
        social_links: normalized,
        featured_listing_ids: featured,
      })
      .eq("id", user.id).select('bio,banner_url,accent_color,social_links,featured_listing_ids').single();
    setBusy(false);
    if (error) return toast.error(error.message);
    if(saved.bio!==(bio.slice(0,280)||null)||saved.banner_url!==(bannerUrl||null)) return toast.error('Saved branding could not be verified.');
    await onSaved?.();
    toast.success("Storefront updated");
  }

  function setSocialField(key: keyof Social, v: string) {
    setSocial((s) => ({ ...s, [key]: v }));
  }

  if(!user||p?.id!==user.id)return <p role="status" className="text-sm text-muted-foreground">Store customization is available only to its signed-in owner.</p>;
  return (
    <div className="min-w-0 space-y-5 py-2 [&_input:not([type=color]):not([type=file])]:min-h-11 [&_input:not([type=color]):not([type=file])]:min-w-0 [&_input:not([type=color]):not([type=file])]:w-full [&_input:not([type=color]):not([type=file])]:text-base [&_textarea]:text-base sm:[&_input]:text-sm sm:[&_textarea]:text-sm">
      <div>
        <p className="text-sm font-bold">Storefront branding</p>
        <p className="text-xs text-muted-foreground">Customize your public store at /seller/{p?.username || "username"}.</p>
      </div>
      <Button variant="outline" onClick={()=>setStudioOpen(v=>!v)}>{studioOpen?'Close design controls':'Open Store Design Studio'}</Button>
      {listingsError&&<p role="alert" className="text-sm text-destructive">{listingsError}</p>}
      {studioOpen&&user&&p?.id===user.id&&<OwnerDesignStudio kind="store" name={p?.shop_name||`${p?.username}’s Shop`} username={p?.username||''} initial={{...studioDraft(logoUrl,[bannerUrl||null]),shape:'square',background:'image',store:{title:p?.shop_name||`${p?.username}’s Shop`,bio,accent,social:{...social},featuredIds:featuredText.split(/[,\s]+/).filter(id=>myListings.some(l=>l.id===id)),showFeatured:true,sectionOrder:'featured-first',spacing:20}}} listings={myListings} onCancel={()=>setStudioOpen(false)} onSave={async draft=>{
        if(!draft.store||p?.id!==user.id)throw new Error('Only the authenticated store owner can save branding.');
        const {data:eligible,error:listingError}=await supabase.from('listings').select('id').eq('seller_id',user.id).eq('visibility','public').eq('channel','marketplace').eq('is_demo',false).is('closed_at',null).gt('expires_at',new Date().toISOString()).not('auction_status','in','(draft,private,cancelled)');
        if(listingError)throw new Error('Eligible listings could not be checked. No branding was saved.');
        const brandingPatch=storeBrandingPatch(draft.store,(eligible??[]).map(l=>l.id));
        const updates:{store_logo_url?:string|null;banner_url?:string|null}={};
        if(draft.avatar.changed){
          if(draft.avatar.src){const file=await croppedImageFile(draft.avatar.src,draft.avatar.crop,1,'store-logo',1000);const path=`${user.id}/store-logo-${crypto.randomUUID()}.jpg`;const {error}=await supabase.storage.from('avatars').upload(path,file,{contentType:'image/jpeg',upsert:false});if(error)throw error;updates['store_logo_url']=supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;}else updates['store_logo_url']=null;
        }
        const banner=draft.panels[0];
        if(banner?.changed){if(banner.src){const file=await croppedImageFile(banner.src,banner.crop,3,'store-banner');const path=`${user.id}/banner-${crypto.randomUUID()}.jpg`;const {error}=await supabase.storage.from(STORE_BANNER_BUCKET).upload(path,file,{contentType:'image/jpeg',upsert:false});if(error)throw error;updates['banner_url']=supabase.storage.from(STORE_BANNER_BUCKET).getPublicUrl(path).data.publicUrl;}else updates['banner_url']=null;}
        const patch={...brandingPatch,...updates};
        const {error:writeError}=await supabase.from('profiles').update(patch).eq('id',user.id);if(writeError)throw writeError;
        const {data,error:readError}=await supabase.from('profiles').select('store_logo_url,banner_url,bio,accent_color,social_links,featured_listing_ids').eq('id',user.id).single();if(readError)throw readError;
        assertStoreReadback(patch,data);
        setLogoUrl(data.store_logo_url);setBannerUrl(data.banner_url??'');setBio(data.bio??'');setAccent(data.accent_color??accent);setSocial((data.social_links??{}) as Social);setFeaturedText((data.featured_listing_ids??[]).join(', '));
        await onSaved?.();
        return {...studioDraft(data.store_logo_url,[data.banner_url]),shape:'square',background:'image',store:{...draft.store,title:p?.shop_name||`${p?.username}’s Shop`,showFeatured:true,sectionOrder:'featured-first' as const,spacing:20}};
      }} />}

      {/* Banner */}
      <div className="space-y-2">
        <label className="text-xs font-bold">Banner</label>
        <div className="aspect-[3/1] w-full overflow-hidden rounded-lg bg-muted ring-1 ring-border">
          {bannerUrl ? (
            <img src={bannerUrl} alt="Banner preview" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">No banner</div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-muted px-3 py-1.5 text-xs font-bold hover:bg-muted/70 focus-within:ring-2 focus-within:ring-ring">
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Upload image
            <input type="file" aria-label="Upload banner image" accept="image/png,image/jpeg,image/webp" disabled={uploading} className="sr-only" onChange={(e) => e.target.files?.[0] && uploadBanner(e.target.files[0])} />
          </label>
          {bannerUrl && (
            <Button variant="secondary" type="button" onClick={() => setBannerUrl("")} className="min-h-11">
              Remove
            </Button>
          )}
        </div>
      </div>

      {/* Bio */}
      <div className="space-y-1">
        <label className="text-xs font-bold">Storefront bio</label>
        <textarea
          aria-label="Store bio"
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          maxLength={280}
          rows={3}
          placeholder="What you sell, your specialties, return policy highlights…"
          className="w-full rounded-lg bg-input px-3 py-2 text-sm"
        />
        <p className="text-[10px] text-muted-foreground">{bio.length}/280</p>
      </div>

      {/* Accent */}
      <div className="space-y-2">
        <label className="text-xs font-bold">Accent color</label>
        <div className="flex flex-wrap items-center gap-2">
          {ACCENT_PRESETS.map((c) => (
            <Button variant="ghost"
              key={c}
              type="button"
              onClick={() => setAccent(c)}
              style={{ background: c }}
              className={`h-11 w-11 shrink-0 rounded-full p-0 ring-2 ${accent === c ? "ring-foreground" : "ring-transparent"}`}
              aria-pressed={accent === c}
              aria-label={c}
            />
          ))}
          <input
            type="color"
            value={accent}
            onChange={(e) => setAccent(e.target.value)}
            aria-label="Custom accent color"
            className="h-11 w-12 cursor-pointer rounded bg-transparent"
          />
        </div>
      </div>

      {/* Social */}
      <div className="space-y-2">
        <label className="text-xs font-bold">Social links</label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(["website", "instagram", "twitter", "tiktok", "youtube"] as (keyof Social)[]).map((k) => (
            <input
              key={k}
              aria-label={`${k} link`}
              value={social[k] || ""}
              onChange={(e) => setSocialField(k, e.target.value)}
              placeholder={k === "website" ? "https://yoursite.com" : `${k} URL or handle`}
              className="rounded-lg bg-input px-3 py-2 text-xs"
            />
          ))}
        </div>
      </div>

      {/* Featured */}
      <div className="space-y-2">
        <label className="text-xs font-bold">Featured items (up to 6)</label>
        <p className="text-[10px] text-muted-foreground">Tap your listings to feature them at the top of your storefront.</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {myListings.map((l) => {
            const ids = featuredText.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
            const on = ids.includes(l.id);
            return (
              <Button variant="ghost"
                aria-pressed={on}
                aria-label={`Feature ${l.title}`}
                key={l.id}
                type="button"
                onClick={() => {
                  let next = ids.filter((x) => x !== l.id);
                  if (!on) {
                    if (next.length >= 6) return toast.error("Max 6 featured items");
                    next = [...next, l.id];
                  }
                  setFeaturedText(next.join(", "));
                }}
                className={`relative h-auto p-0 aspect-square overflow-hidden rounded-lg ring-2 ${on ? "ring-primary" : "ring-transparent"}`}
                title={l.title}
              >
                {l.image_url ? (
                  <img src={l.image_url} alt={l.title} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-muted text-[10px]">{l.title?.slice(0, 14)}</div>
                )}
                {on && <span className="absolute right-1 top-1 rounded-full bg-primary px-1.5 py-0.5 text-[9px] font-bold text-primary-foreground">★</span>}
              </Button>
            );
          })}
          {myListings.length === 0 && <p className="col-span-full text-xs text-muted-foreground">You have no listings yet.</p>}
        </div>
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={busy} className="min-h-11 w-full sm:w-auto">
          {busy ? "Saving…" : "Save storefront"}
        </Button>
      </div>
    </div>
  );
}
