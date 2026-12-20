import { recordMediaReference } from '@/lib/storageMedia';
import { ActivityDot, WithActivity } from "@/components/ActivityDot";
import { StorageImage } from '@/components/StorageMedia';
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { recordViewed } from "@/hooks/useActivityHistory";
import { fetchMutualFollowIds } from "@/lib/inbox";
import { useAuthGate } from "@/hooks/useAuthGate";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Star, Package, ArrowLeft, ArrowLeftRight, Users, BadgeCheck, UserPlus, UserCheck, MessageCircle, Radio, Share2, Instagram, Youtube, Globe2, MessageSquare } from "lucide-react";
import { ReportDialog } from "@/components/ReportDialog";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { notifyMessageRequestFn } from "@/lib/commNotify.functions";
import { ensurePushSubscribed, pushSupported } from "@/lib/push";
import { getListingPriceDisplay, isPublicListingVisible } from "@/lib/listingDisplay";
import { useRealtimeTable } from "@/hooks/useRealtimeTable";
import { SellerTrustBadges } from "@/components/SellerTrustBadges";
import { ProfileBadges } from "@/components/ProfileBadges";
import { SellerResponseBadges } from "@/components/SellerResponseBadges";
import { SellerReviewsPanel } from "@/components/SellerReviewsPanel";
import { BuyerTrustBadges } from "@/components/BuyerTrustBadges";
import { getProfileLook } from "@/lib/profileLook.functions";
import { StorefrontListingsBrowser } from "@/components/StorefrontListingsBrowser";
import { EmptyStoreSuggestions } from "@/components/EmptyStoreSuggestions";
import { UpcomingShowsSection } from "@/components/UpcomingShowsSection";
import { FollowNotificationPrefs } from "@/components/FollowNotificationPrefs";
import { StoreLayoutRating } from "@/components/StoreLayoutRating";
import { ShareButton } from "@/components/ShareButton";
import { readIdentityLogFilters } from "@/lib/identityAuditFilters";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";
import { Button } from '@/components/ui/button';
import { StorefrontSections } from "@/components/StorefrontSections";
import { LOGO_PX, logoRadius, lookStyle, normalizeDraft, type StoreDraft, type StoreLook } from "@/lib/storeAppearance";
import { wallpaperCss } from "@/lib/pageWallpaper";
import { WallpaperBackdrop } from "@/components/WallpaperBackdrop";
import { getMyStoreDesign } from "@/lib/storeAppearance.functions";
import { STORE_BANNER_BUCKET } from "@/lib/storefrontPresentation";
import { Paintbrush, Eye, Store } from "lucide-react";
import { storefrontPath, storefrontSocialUrl } from '@/lib/storefrontPresentation';
import { StoreShareQR, StoreShareSheet } from '@/components/StoreShareQR';
import { canonicalStoreUrl } from '@/lib/designStudio';
import { verifiedStoreAlias, isApprovedPublicStore } from '@/lib/storeSharing';
import { StoreLinkActions } from '@/components/StoreLinkActions';
import { getVaultDiscovery } from '@/lib/vaultPublic.functions';
import { StorefrontTradeItem } from '@/components/StorefrontTradeItem';
import { listingBuyable } from '@/lib/listingAvailability';

export const Route = createFileRoute("/seller/$username")({
  validateSearch: zodValidator(z.object({ logFp: z.string().optional(), logUser: z.string().optional(), logFrom: z.string().optional(), logTo: z.string().optional(), fromIdentityAudit: z.boolean().optional(), preview: z.string().optional() })),
  head: ({ params }) => {
    const handle = params.username;
    const title = `@${handle} on PullBid Live — marketplace storefront & live shows`;
    const description = `Browse listings, auctions, and live streams from @${handle}. Follow for new listings and live alerts on PullBid Live.`;
    const url = `https://pullbidlive.com${storefrontPath(handle)}`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:type", content: "profile" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: PublicStore,
});


function Stars({ n, size = 14 }: { n: number; size?: number }) {
  return (
    <span className="inline-flex">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} style={{ width: size, height: size }} className={i <= Math.round(n) ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"} />
      ))}
    </span>
  );
}

function PublicStore() {
  const { username } = Route.useParams();
  const { user } = useAuth();
  return <StoreContent key={`${username}:${user?.id ?? "guest"}`} />;
}

function StoreContent() {
  const { username } = Route.useParams();
  const { fromIdentityAudit, preview, ...auditFilters } = Route.useSearch();
  const nav = useNavigate();
  const { user, profile: myProfile } = useAuth();
  const { requireAuth } = useAuthGate();
  const readVersion = useRef(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [seller, setSeller] = useState<any>(null);
  const [storeLogo, setStoreLogo] = useState<string | null>(null);
  const [listings, setListings] = useState<any[]>([]);
  const [soldOrders, setSoldOrders] = useState<any[]>([]);
  const [soldReady, setSoldReady] = useState(false);
  const [soldFailed, setSoldFailed] = useState(false);
  const [reviews, setReviews] = useState<any[]>([]);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [sellerCompleted, setSellerCompleted] = useState(0);
  const [buyerCompleted, setBuyerCompleted] = useState(0);
  // The owner's progress figure appears only once the real count has arrived, never as a placeholder zero.
  const [completedReady, setCompletedReady] = useState(false);
  const [followersList, setFollowersList] = useState<any[] | null>(null);
  const [followingList, setFollowingList] = useState<any[] | null>(null);
  const [listOpen, setListOpen] = useState<null | "followers" | "following">(null);
  const [tab, setTab] = useState<"shop" | "trade" | "live" | "reviews" | "sold" | "about">("shop");
  const [buyerViewChosen, setBuyerView] = useState(false);
  const [publishedLook, setPublishedLook] = useState<StoreLook | null>(null);
  const [previewDraft, setPreviewDraft] = useState<StoreDraft | null>(null);

  const [vaultCards, setVaultCards] = useState<any[]>([]);
  const [vaultReadFailed, setVaultReadFailed] = useState(false);
  const [vaultLoading, setVaultLoading] = useState(true);
  const [sellerStats, setSellerStats] = useState<any>(null);
  const [liveStreamId, setLiveStreamId] = useState<string | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followPrefs, setFollowPrefs] = useState({ notify_on_live: true, notify_new_listing: true, notify_auction_start: true, notify_promotions: true, notify_price_drop: true, notify_store_update: true });

  useEffect(() => {
    if (!user || !seller) { setIsFollowing(false); return; }
    (supabase.from("follows") as any).select("follower_id, notify_on_live, notify_new_listing, notify_auction_start, notify_promotions, notify_price_drop, notify_store_update").eq("follower_id", user.id).eq("followee_id", seller.id).maybeSingle()
      .then(({ data }: any) => {
        setIsFollowing(!!data);
        if (data) setFollowPrefs({
          notify_on_live: data.notify_on_live ?? true,
          notify_new_listing: data.notify_new_listing ?? true,
          notify_auction_start: data.notify_auction_start ?? true,
          notify_promotions: data.notify_promotions ?? true,
          notify_price_drop: data.notify_price_drop ?? true,
          notify_store_update: data.notify_store_update ?? true,
        });
      });
  }, [user, seller]);

  async function toggleFollow() {
    if (!user || !myProfile) { requireAuth("follow this store"); return; }
    if (!seller || seller.id === user.id) return;
    if (isFollowing) {
      await supabase.from("follows").delete().eq("follower_id", user.id).eq("followee_id", seller.id);
      setIsFollowing(false);
      setFollowers((c) => Math.max(0, c - 1));
    } else {
      const { error } = await supabase.from("follows").insert({ follower_id: user.id, followee_id: seller.id });
      if (error) { toast.error(error.message); return; }
      setIsFollowing(true);
      setFollowPrefs({ notify_on_live: true, notify_new_listing: true, notify_auction_start: true, notify_promotions: true, notify_price_drop: true, notify_store_update: true });
      setFollowers((c) => c + 1);
      if (pushSupported()) {
        ensurePushSubscribed(user.id).then((r) => {
          if (r.ok) toast.success(`You'll get a ping when @${seller.username} goes live`);
        }).catch(() => {});
      }
    }
  }


  const notifyRequest = useServerFn(notifyMessageRequestFn);
  async function startMessage() {
    if (!user || !myProfile) { toast.error("Sign in to message"); return; }
    if (!seller || seller.id === user.id) return;
    const { data: existing } = await supabase.from("message_requests").select("*")
      .or(`and(sender_id.eq.${user.id},recipient_id.eq.${seller.id}),and(sender_id.eq.${seller.id},recipient_id.eq.${user.id})`)
      .maybeSingle();
    // Members who follow each other go straight to the conversation without a request.
    if (!existing && !(await fetchMutualFollowIds(user.id, [seller.id])).has(seller.id)) {
      await supabase.from("message_requests").insert({
        sender_id: user.id, sender_username: myProfile.username, recipient_id: seller.id,
      });
      void notifyRequest({ data: { otherId: seller.id } }).catch(() => {});
      toast.success("Message request sent");
    }
    nav({ to: "/messages/$userId", params: { userId: seller.id } });
  }

  async function loadSeller() {
    const version = ++readVersion.current;
    setLoadError("");
    try {
    const { data: profRows, error: profileError } = await (supabase.rpc as any)("public_profile_by_username", { _username: username });
    if (profileError) throw profileError;
    if (version !== readVersion.current) return;
    const prof = Array.isArray(profRows) ? profRows[0] : null;
    if (!prof) {
      const { data: current, error: aliasError } = await (supabase.rpc as any)("resolve_former_username", { _username: username });
      if(aliasError)throw aliasError;
      const resolved=typeof current==='string'&&current!==username?await (supabase.rpc as any)('public_profile_by_username',{_username:current}):{data:[],error:null};
      if(resolved.error)throw resolved.error;
      if(version!==readVersion.current)return;
      const target=verifiedStoreAlias(username,current,resolved.data);
      if (target) {
        toast.message(`Redirected from @${username}`);
        nav({ to: "/seller/$username", params: { username: target }, replace: true });
      }
      return;
    }
    if (!isApprovedPublicStore(prof)) { setSeller(null); return; }
    if (prof.username !== username) { await nav({to:'/seller/$username',params:{username:prof.username},replace:true}); return; }
    setSeller(prof);
    recordViewed(user?.id, { kind: "store", id: String(prof.username), title: String(prof.shop_name || prof.username), image: null });
    void getProfileLook({ data: { userId: prof.id } }).then(l => { if (version === readVersion.current) { setStoreLogo(l.store_logo_url); setPublishedLook(l.look); } }).catch(() => {});
    // What the store needs to appear (its listings, reviews and follower figures) is awaited; everything else
    // (trade items, statistics, sold items, the live-show link) arrives by itself and never holds the store back.
    const current = () => version === readVersion.current;
    setVaultLoading(true); setCompletedReady(false); setSoldReady(false); setSoldFailed(false); setSoldOrders([]);
    void Promise.resolve((user?.id === prof.id ? supabase.from("orders").select("id,title,amount,item_image_url,created_at,status").eq("seller_id", prof.id).in("status", ["shipped", "delivered"]).order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [] as any[] }))).then((o: any) => { if (current()) { setSoldOrders(o.data || []); setSoldFailed(!!o.error); setSoldReady(true); } }, () => { if (current()) { setSoldFailed(true); setSoldReady(true); } });
    void Promise.all([(supabase.rpc as any)("get_seller_completed_count", { _user: prof.id }), (supabase.rpc as any)("get_buyer_completed_count", { _user: prof.id })]).then(([sc, bc]: any[]) => { if (current() && !sc?.error && !bc?.error) { setSellerCompleted(Number(sc?.data ?? 0)); setBuyerCompleted(Number(bc?.data ?? 0)); setCompletedReady(true); } }, () => {});
    void getVaultDiscovery({ data: { owner: prof.username, full: true } }).then((vc) => {
      if (!current()) return;
      const publicItems = [...vc.discovery.recent, ...vc.discovery.acceptingOffers];
      setVaultCards([...new Map(publicItems.map(item => [item.id, item])).values()].filter(item => item.acceptsTrades));
      setVaultReadFailed(!vc.ok);
    }, () => { if (current()) setVaultReadFailed(true); }).finally(() => { if (current()) setVaultLoading(false); });
    void Promise.resolve((supabase.rpc as any)("get_seller_stats", { _seller_id: prof.id })).then((statsRes: any) => { if (!current()) return; const ss = statsRes?.data; setSellerStats(Array.isArray(ss) ? ss[0] : ss); }, () => {});
    void Promise.resolve(supabase.from("live_streams").select("id").eq("seller_id", prof.id).eq("status", "live").order("started_at", { ascending: false }).limit(1).maybeSingle()).then((liveRes: any) => { if (current()) setLiveStreamId(liveRes.data?.id ?? null); }, () => {});
    const [l, r, fr] = await Promise.all([
      supabase.from("listings").select("id,title,description,image_url,category,department,product_details,price,buy_now_price,current_bid,starting_bid,is_auction,listing_type,accepts_offers,accepts_trades,condition,auction_ends_at,created_at,expires_at,quantity,sold_count,closed_by,closed_winner_id,closed_at,auction_status").eq("seller_id", prof.id).eq("visibility", "public").eq("channel", "marketplace").eq("is_demo", false).is("closed_at", null).gt("expires_at", new Date().toISOString()).not("auction_status", "in", "(draft,private,cancelled)").order("created_at", { ascending: false }).limit(200),
      supabase.from("seller_reviews").select("*").eq("seller_id", prof.id).order("created_at", { ascending: false }),
      supabase.rpc("get_follow_counts", { _user: prof.id }),
    ]);
    if (!current()) return;
    if (l.error || r.error || fr.error) throw new Error("Store details could not load. Please try again.");
    setListings((l.data || []).filter((item: any) => isPublicListingVisible(item) && (!item.expires_at || new Date(item.expires_at).getTime() > Date.now()) && (!(item.is_auction || item.listing_type === "auction") || !item.auction_ends_at || new Date(item.auction_ends_at).getTime() > Date.now())));
    setReviews(r.data || []);
    const fc: any = Array.isArray(fr.data) ? fr.data[0] : fr.data;
    setFollowers(Number(fc?.followers ?? 0));
    setFollowing(Number(fc?.following ?? 0));
    } catch { if (version === readVersion.current) setLoadError("Store details could not load. Please try again."); }
    finally { if (version === readVersion.current) setLoading(false); }
  }
  useEffect(() => { loadSeller(); }, [username]);
  // Owner-only draft preview: the editor sends the unsaved design to this page, which checks it like any stored value.
  const previewing = preview === "draft" && !!user && !!seller && user.id === seller.id;
  const readDraft = useServerFn(getMyStoreDesign);
  // Counts draft saves reported by the editor, so the preview re-reads a background picture stored with the draft.
  const [draftSaves, setDraftSaves] = useState(0);
  useEffect(() => {
    if (!previewing || !user) return;
    const prefix = supabase.storage.from(STORE_BANNER_BUCKET).getPublicUrl(`${user.id}/`).data.publicUrl;
    let live = true, received = false;
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.source === window.parent && (e.data as { type?: string } | null)?.type === "pb-store-draft-saved") { setDraftSaves(n => n + 1); return; }
      if (e.origin !== window.location.origin || e.source !== window.parent || (e.data as { type?: string } | null)?.type !== "pb-store-draft") return;
      const next = normalizeDraft((e.data as { draft?: unknown }).draft, prefix);
      if (next) { received = true; setPreviewDraft(next); }
    };
    window.addEventListener("message", onMessage);
    if (window.parent !== window) window.parent.postMessage({ type: "pb-store-ready" }, window.location.origin);
    void readDraft().then(d => { if (live && !received && d.draft) setPreviewDraft(d.draft); }).catch(() => {});
    return () => { live = false; window.removeEventListener("message", onMessage); };
  }, [previewing, user?.id]);
  const buyerView = buyerViewChosen || previewing;
  const embedded = previewing && typeof window !== "undefined" && window.parent !== window;

  // Realtime: listings/sold/reviews/follows update profile instantly
  const sellerId = seller?.id as string | undefined;
  useRealtimeTable({ name: `seller-listings-${sellerId ?? "none"}`, table: "listings", filter: sellerId ? `seller_id=eq.${sellerId}` : undefined, enabled: !!sellerId, debounceMs: 400 }, () => loadSeller());
  useRealtimeTable({ name: `seller-orders-${sellerId ?? "none"}`, table: "orders", filter: sellerId ? `seller_id=eq.${sellerId}` : undefined, enabled: !!sellerId, debounceMs: 400 }, () => loadSeller());
  useRealtimeTable({ name: `seller-reviews-${sellerId ?? "none"}`, table: "seller_reviews", filter: sellerId ? `seller_id=eq.${sellerId}` : undefined, enabled: !!sellerId, debounceMs: 200 }, () => loadSeller());
  useRealtimeTable({ name: `seller-follows-${sellerId ?? "none"}`, table: "follows", filter: sellerId ? `followee_id=eq.${sellerId}` : undefined, enabled: !!sellerId, debounceMs: 500 }, () => loadSeller());
  useRealtimeTable({ name: `seller-live-${sellerId ?? "none"}`, table: "live_streams", filter: sellerId ? `seller_id=eq.${sellerId}` : undefined, enabled: !!sellerId, debounceMs: 300 }, () => loadSeller());

  const stats = useMemo(() => {
    if (!reviews.length) return { count: 0, avg: 0, ship: 0 };
    const avg = reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / reviews.length;
    const ship = reviews.reduce((s, r) => s + Number(r.shipping_rating || 0), 0) / reviews.length;
    return { count: reviews.length, avg, ship };
  }, [reviews]);

  if (loading || loadError) return <AppShell><main className="mx-auto max-w-7xl px-4 py-16" role={loadError ? "alert" : "status"}><h1 className="text-xl font-bold">{loadError ? "Store unavailable" : "Opening store…"}</h1>{loadError && <><p className="mt-2 text-sm text-muted-foreground">{loadError}</p><Button className="mt-4" onClick={() => { setLoading(true); void loadSeller(); }}>Retry</Button></>}</main></AppShell>;

  if (!seller) return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">Store unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">This store is not approved or is no longer available.</p>
        <Link to="/market" className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">Browse Market</Link>
      </div>
    </AppShell>
  );

  const look = previewDraft?.look ?? publishedLook;
  const shown = previewDraft ? { ...seller, bio: previewDraft.identity.bio || null, social_links: previewDraft.identity.social, featured_listing_ids: previewDraft.identity.featured, banner_url: previewDraft.identity.banner } : seller;
  const shownLogo = previewDraft ? previewDraft.identity.logo : storeLogo;
  const logoStyle = look ? { width: `min(${LOGO_PX[look.logo.size]}px, 30vw)`, height: `min(${LOGO_PX[look.logo.size]}px, 30vw)`, borderRadius: logoRadius(look.logo.shape) } : undefined;

  return (
    <AppShell>
      <main className={`seller-boutique wallpaper-page mx-auto w-full max-w-7xl min-w-0 px-3 py-4 sm:px-6${look ? " store-themed" : ""}`} style={look ? { ...lookStyle(look), ...(look.wallpaper ? wallpaperCss(look.wallpaper) : {}) } as React.CSSProperties : undefined} data-buttons={look?.buttons} data-cards={look?.cards} data-font={look?.font} data-logo={look?.logo.placement} data-align={look?.align}>
        <WallpaperBackdrop design={look?.wallpaper ?? null} ownerId={seller.id} scope="store" draft={previewing} refreshKey={draftSaves} />
        {user?.id === seller.id && buyerView && !embedded && (
          <div className="mb-4 grid min-w-0 gap-3 rounded-lg bg-primary p-3 text-primary-foreground shadow-lg sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <strong className="min-w-0 text-sm">{previewing && previewDraft ? "Previewing your unpublished design — only you can see this" : "Previewing as Buyer — this is how shoppers see your store"}</strong>
            {previewing ? <Button variant="secondary" className="min-h-11 whitespace-normal sm:min-h-9" asChild><Link to="/store-editor">Back to the editor</Link></Button> : <Button variant="secondary" className="min-h-11 whitespace-normal sm:min-h-9" onClick={() => setBuyerView(false)}>Return to Owner View</Button>}
          </div>
        )}
        {user?.id === seller.id && !buyerView && (
          <div className="store-owner-toolbar pb-panel mb-4 p-3" data-profile-component="PublicStore">
            <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"><strong className="text-primary">OWNER VIEW · YOUR STORE</strong><span className="text-xs text-muted-foreground">Only you see these controls.</span></div>
            <div className="no-scrollbar -mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible [&>*]:shrink-0">
              <Button size="sm" className="min-h-11 sm:min-h-9" asChild><Link to="/store-editor"><Paintbrush /> Customize Store</Link></Button>
              <Button size="sm" className="min-h-11 sm:min-h-9" variant="outline" onClick={() => setBuyerView(true)}><Eye /> Preview as Buyer</Button>
              <Button size="sm" className="min-h-11 sm:min-h-9" asChild variant="outline"><Link to="/store">Seller Hub</Link></Button>
              <Button size="sm" className="min-h-11 sm:min-h-9" asChild variant="outline"><Link to="/my-listings"><Package />Manage listings</Link></Button>
              <Button size="sm" className="min-h-11 sm:min-h-9" asChild variant="outline"><Link to="/vault"><ArrowLeftRight />Manage trade items</Link></Button>
              <Button size="sm" className="min-h-11 sm:min-h-9" asChild variant="ghost"><Link to="/@{$username}" params={{ username: seller.username }}>My Personal Profile</Link></Button>
              <StoreShareSheet username={seller.username} storeName={seller.shop_name||`${seller.username}’s Shop`} />
              <StoreLinkActions username={seller.username} storeName={seller.shop_name||`${seller.username}’s Shop`} />
            </div>
            <details className="mt-2 border-t border-border/60 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary sm:min-h-9">Store QR · download &amp; print</summary><StoreShareQR username={seller.username} storeName={seller.shop_name||`${seller.username}’s Shop`} /></details>
          </div>
        )}
        {fromIdentityAudit ? (
          <Link to="/admin/identity-audit" search={readIdentityLogFilters(auditFilters)} className="mb-3 inline-flex items-center gap-1 text-xs text-primary"><ArrowLeft className="h-3.5 w-3.5" /> Back to action log</Link>
        ) : (
          <Link to="/market" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Back</Link>
        )}

        {liveStreamId && (
          <Link
            to="/live/$id"
            params={{ id: liveStreamId }}
            className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-live to-live/70 px-4 py-2.5 text-live-foreground shadow-lg"
          >
            <span className="inline-flex items-center gap-2 text-sm font-bold">
              <Radio className="h-4 w-4 animate-pulse" />
              @{seller.username} is live now
            </span>
            <span className="rounded-full bg-live-foreground/20 px-3 py-1 text-[11px] font-bold">Join →</span>
          </Link>
        )}

        {!(user?.id===seller.id&&!buyerView)&&<div className="mb-4 flex flex-wrap gap-2"><StoreLinkActions username={seller.username} storeName={seller.shop_name||`${seller.username}’s Shop`}/></div>}
        <div className="store-brand-cover relative mb-3 overflow-hidden rounded-lg ring-1 ring-border">
          {shown.banner_url ? (
            <StorageImage src={shown.banner_url} alt="" className={look ? "store-banner-img w-full object-cover" : "h-40 w-full object-cover sm:h-64"} style={look ? { objectPosition: `50% ${look.banner.focal}%` } : undefined} />
          ) : (
            <div className="store-cover-empty w-full bg-linear-to-r from-primary/25 via-card to-highlight/25" style={seller.accent_color ? { backgroundImage: `linear-gradient(90deg, ${seller.accent_color}55, transparent 70%)` } : undefined}>
              <div className="flex h-full flex-col justify-end p-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Marketplace storefront</p>
              </div>
            </div>
          )}
          <div className="absolute right-3 top-3 flex max-w-[calc(100%-1.5rem)] flex-wrap justify-end gap-2">
            <Button size="sm"
              type="button"
              onClick={async () => {
                const url = canonicalStoreUrl(seller.username);
                try { await navigator.clipboard.writeText(url); toast.success("Store link copied — share it anywhere!"); }
                catch { toast.error('Copy unavailable. Open Store QR & share to select the public link.'); }
              }}
              className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground shadow-sm"
            ><Share2 className="h-3 w-3" /> Copy store link</Button>
            <Link to="/@{$username}" params={{ username: seller.username }} className="rounded-full bg-background/80 px-3 py-1.5 text-[11px] font-bold backdrop-blur hover:text-primary">Visit personal profile</Link>
          </div>
        </div>

        <div className="store-brand-identity mb-4 border-b border-border p-4" style={seller.accent_color ? { boxShadow: `inset 0 2px 0 0 ${seller.accent_color}` } : undefined}>

          <div className="store-id-row grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:flex">
            <div className="relative z-10 -mt-12 shrink-0">
            {shownLogo ? (
              <StorageImage src={shownLogo} alt={`${seller.shop_name || seller.username} store logo`} style={logoStyle} className="h-20 w-20 rounded-2xl bg-card object-cover ring-4 ring-background sm:h-24 sm:w-24" />
            ) : (
            <span aria-label="Store logo not set" style={logoStyle} className="flex h-20 w-20 items-center justify-center rounded-2xl bg-muted text-muted-foreground ring-4 ring-background sm:h-24 sm:w-24"><Store className="size-8" /></span>
            )}
            {user && seller.id === user.id && !buyerView && (
              <Button variant="ghost" size="sm" className="mt-1 min-h-11 px-0 text-xs" asChild><Link to="/store-editor">{shownLogo ? "Edit logo" : "Add logo"}</Link></Button>
            )}
            </div>

            <div className="col-span-2 min-w-0 sm:flex-1">
              <div className="grid min-w-0 gap-3 sm:flex sm:flex-wrap sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <div className="min-w-0"><h1 className="break-words text-2xl font-bold sm:text-3xl">{seller.shop_name || `${seller.username}’s Shop`}</h1><Link to="/@{$username}" params={{ username: seller.username }} className="text-sm text-muted-foreground hover:text-primary">Seller @{seller.username} <ActivityDot inline userId={seller.id} /></Link></div>
                  {sellerCompleted >= 100 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary"><BadgeCheck className="h-3 w-3" /> Verified Seller</span>
                  )}
                  {buyerCompleted >= 35 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-500"><BadgeCheck className="h-3 w-3" /> Verified Buyer</span>
                  )}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2 [&>button]:min-h-11 [&>button]:min-w-11">
                  {!previewing && <div className="basis-full"><StoreLayoutRating sellerId={seller.id} userId={user?.id ?? null} compact /></div>}
                  {seller.id !== user?.id && (
                    <>
                      <Button size="sm"
                        onClick={toggleFollow}
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold ${isFollowing ? "bg-muted text-foreground" : "bg-primary text-primary-foreground"}`}
                      >
                        {isFollowing ? <><UserCheck className="h-3 w-3" /> Following</> : <><UserPlus className="h-3 w-3" /> Follow</>}
                      </Button>
                      {isFollowing && user && (
                        <FollowNotificationPrefs
                          userId={user.id}
                          sellerId={seller.id}
                          initial={followPrefs}
                          onChange={setFollowPrefs}
                        />
                      )}
                      <Button size="sm" variant="outline"
                        onClick={startMessage}
                        className="inline-flex items-center gap-1 rounded-full bg-card px-3 py-1 text-[11px] font-bold ring-1 ring-border"
                      >
                        <MessageCircle className="h-3 w-3" /> Message
                      </Button>
                      <Button size="sm" variant="outline"
                        onClick={() => { if (!user) { requireAuth("trade with this seller"); return; } nav({ to: "/trades", search: { to: seller.id } }); }}
                        className="inline-flex items-center gap-1 rounded-full bg-card px-3 py-1 text-[11px] font-bold ring-1 ring-border"
                      >
                        <ArrowLeftRight className="h-3 w-3" /> Trade
                      </Button>
                    </>
                  )}
                  <ShareButton
                    entity={{ kind: "storefront", username: seller.username, displayName: seller.display_name, avatar: seller.avatar_url }}
                    variant="icon"
                    className="!h-11 !w-11 shrink-0 ring-1 ring-border"
                  />
                  <ReportDialog targetType="user" targetId={seller.id} targetLabel={`@${seller.username}`} />
                </div>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground [&>button]:min-h-11">
                <button
                  onClick={async () => {
                    setListOpen("followers");
                    if (!followersList) {
                      const { data } = await (supabase.rpc as any)("list_followers", { _user: seller.id });
                      setFollowersList(data || []);
                    }
                  }}
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  <Users className="h-3 w-3" /> <span className="font-semibold text-foreground">{followers}</span> followers
                </button>
                <button
                  onClick={async () => {
                    setListOpen("following");
                    if (!followingList) {
                      const { data } = await (supabase.rpc as any)("list_following", { _user: seller.id });
                      setFollowingList(data || []);
                    }
                  }}
                  className="hover:text-foreground"
                >
                  <span className="font-semibold text-foreground">{following}</span> following
                </button>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <Stars n={stats.avg} size={12} />
                <span className="text-muted-foreground">{stats.count ? `${stats.avg.toFixed(1)} · ${stats.count} review${stats.count === 1 ? "" : "s"}` : "No reviews yet"}</span>
              </div>
              {stats.count > 0 && (
                <p className="mt-0.5 text-[10px] text-muted-foreground">📦 Shipping rating <span className="font-semibold text-foreground">{stats.ship.toFixed(1)}</span> / 5</p>
              )}

              {completedReady && sellerCompleted < 100 && user && seller.id === user.id && !buyerView && (
                <div className="mt-2">
                  <div className="mb-0.5 flex justify-between text-[10px] text-muted-foreground">
                    <span>Verified Seller progress (only you see this)</span>
                    <span className="font-semibold text-foreground">{sellerCompleted} / 100</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary" style={{ width: `${Math.min(100, (sellerCompleted / 100) * 100)}%` }} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {sellerStats && Number(sellerStats.completed_sales || 0) > 0 && (
          <div className="mb-4 space-y-2">
            <div className="flex flex-wrap items-center gap-1">
              <ProfileBadges userId={seller.id} className="mt-1" />
              <SellerTrustBadges sellerId={seller.id} exclude={["verified", "trusted"]} />
              <SellerResponseBadges sellerId={seller.id} />
              <BuyerTrustBadges userId={seller.id} compact />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="pb-panel p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Completed sales</p>
                <p className="mt-1 text-lg font-bold text-primary">{sellerStats.completed_sales ?? 0}</p>
                <p className="text-[9px] text-muted-foreground">of {sellerStats.total_sales ?? 0} paid</p>
              </div>
              <div className="pb-panel p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Avg rating</p>
                <p className="mt-1 text-lg font-bold text-amber-400">
                  {sellerStats.avg_rating ? `${Number(sellerStats.avg_rating).toFixed(1)}★` : "—"}
                </p>
                <p className="text-[9px] text-muted-foreground">{sellerStats.review_count ?? 0} review{sellerStats.review_count === 1 ? "" : "s"}</p>
              </div>
              <div className="pb-panel p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Ship speed</p>
                <p className="mt-1 text-lg font-bold text-emerald-400">
                  {sellerStats.avg_shipping_days != null ? `${Number(sellerStats.avg_shipping_days).toFixed(1)}d` : "—"}
                </p>
                <p className="text-[9px] text-muted-foreground">avg paid → shipped</p>
              </div>
              <div className="pb-panel p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">On-time</p>
                <p className="mt-1 text-lg font-bold text-primary">
                  {sellerStats.on_time_rate != null ? `${Number(sellerStats.on_time_rate).toFixed(0)}%` : "—"}
                </p>
                <p className="text-[9px] text-muted-foreground">within 3-day SLA</p>
              </div>
              <div className="pb-panel p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Success rate</p>
                <p className="mt-1 text-lg font-bold text-primary">
                  {sellerStats.success_rate != null ? `${Number(sellerStats.success_rate).toFixed(0)}%` : "—"}
                </p>
                <p className="text-[9px] text-muted-foreground">delivered / paid</p>
              </div>
              <div className="pb-panel p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Refund rate</p>
                <p className={`mt-1 text-lg font-bold ${Number(sellerStats.refund_rate || 0) > 5 ? "text-amber-400" : "text-foreground"}`}>
                  {sellerStats.refund_rate != null ? `${Number(sellerStats.refund_rate).toFixed(0)}%` : "—"}
                </p>
                <p className="text-[9px] text-muted-foreground">refunded orders</p>
              </div>
              <div className="pb-panel p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Cancel rate</p>
                <p className={`mt-1 text-lg font-bold ${Number(sellerStats.cancel_rate || 0) > 5 ? "text-amber-400" : "text-foreground"}`}>
                  {sellerStats.cancel_rate != null ? `${Number(sellerStats.cancel_rate).toFixed(0)}%` : "—"}
                </p>
                <p className="text-[9px] text-muted-foreground">cancelled orders</p>
              </div>
              <div className="pb-panel p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Response</p>
                <p className="mt-1 text-lg font-bold text-foreground">
                  {sellerStats.avg_response_minutes != null ? `${Math.max(1, Math.round(Number(sellerStats.avg_response_minutes) / 60))}h` : "—"}
                </p>
                <p className="text-[9px] text-muted-foreground">avg reply time</p>
              </div>
            </div>
          </div>
        )}

        {listOpen && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => setListOpen(null)}>
            <div onClick={(e) => e.stopPropagation()} className="max-h-[70dvh] w-full max-w-md overflow-y-auto pb-panel p-4">
              <p className="mb-3 text-sm font-bold capitalize">{listOpen}</p>
              {(listOpen === "followers" ? followersList : followingList)?.length === 0 && (
                <p className="py-8 text-center text-xs text-muted-foreground">{(listOpen === "followers" ? seller?.show_followers_list === false || (followers > 0) : seller?.show_following_list === false || (following > 0)) ? `@${seller?.username}'s ${listOpen} list is private.` : "No users yet."}</p>
              )}
              <div className="space-y-2">
                {(listOpen === "followers" ? followersList : followingList)?.map((u: any) => (
                  <Link key={u.id} to="/@{$username}" params={{ username: u.username }} onClick={() => setListOpen(null)} className="flex items-center gap-2 rounded-lg bg-muted p-2 hover:bg-muted/70">
                    <WithActivity userId={u.id}><div className="h-8 w-8 overflow-hidden rounded-full bg-card">
                      {u.avatar_url ? <StorageImage src={u.avatar_url} className="h-full w-full object-cover" alt="" /> : <div className="flex h-full w-full items-center justify-center text-xs font-bold">{u.username[0]?.toUpperCase()}</div>}
                    </div></WithActivity>
                    <span className="text-xs font-semibold">@{u.username}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}

        {look && <StorefrontSections look={look} listings={listings} featuredIds={shown.featured_listing_ids ?? []} reviews={reviews} sold={user?.id === seller.id && !buyerView ? soldOrders : []} bio={shown.bio} social={(shown.social_links ?? {}) as Record<string, string>} sellerId={seller.id} liveStreamId={liveStreamId} username={seller.username} editing={user?.id === seller.id && !buyerView} />}
        {!look && (seller.bio || (seller.social_links && Object.keys(seller.social_links).length > 0)) && (
          <div className="store-biography mb-3 py-4 text-sm">
            {seller.bio && <p className="whitespace-pre-wrap text-foreground">{seller.bio}</p>}
            {seller.social_links && Object.keys(seller.social_links).length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                {Object.entries(seller.social_links as Record<string, string>).filter(([, v]) => !!v).map(([k, v]) => {
                  const Icon = k === "instagram" ? Instagram : k === "youtube" ? Youtube : k === "discord" ? MessageSquare : Globe2;
                  const href = storefrontSocialUrl(k, v);
                  if (!href) return null;
                  return (
                    <a key={k} href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 font-semibold text-foreground hover:bg-muted/70">
                      <Icon className="h-3 w-3" /> {k}
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        )}


        <nav aria-label="Store sections" className="store-section-tabs mb-3 flex max-w-full gap-1 overflow-x-auto overscroll-x-contain border-b border-border pb-1 text-xs">

          {([["shop", `Shop (${listings.length})`], ["trade", "Trade"], ["live", "Live"], ["reviews", `Reviews (${reviews.length})`], ["sold", "Sold"], ["about", "About"]] as const).map(([t, label]) => (
            <Button variant="ghost" aria-current={tab === t ? "page" : undefined} key={t} onClick={(e) => { setTab(t); const button = e.currentTarget; const rail = button.parentElement; if (rail) { const buttonBounds = button.getBoundingClientRect(); const railBounds = rail.getBoundingClientRect(); if (buttonBounds.left < railBounds.left) rail.scrollLeft -= railBounds.left - buttonBounds.left; else if (buttonBounds.right > railBounds.right) rail.scrollLeft += buttonBounds.right - railBounds.right; } }} className={`h-11 shrink-0 rounded-none border-b-2 px-3 py-2 text-xs ${tab === t ? "border-primary font-bold text-primary" : "border-transparent text-muted-foreground"}`}>
              {label}
            </Button>
          ))}
        </nav>

        {tab === "shop" && <StorefrontListingsBrowser listings={listings} featuredIds={look ? [] : seller.featured_listing_ids ?? []} sellerId={seller.id} isOwner={!!user && user.id === seller.id} />}
        {tab === "trade" && vaultReadFailed && <p role="alert" className="py-10 text-center text-sm text-muted-foreground">Trade items are unavailable. Please try again later.</p>}
        {tab === "trade" && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {vaultCards.map(c => <StorefrontTradeItem key={`vault:${c.id}`} ownerId={seller.id} ownerName={seller.username} viewerId={user?.id} item={{ id: c.id, name: c.name, image: c.imageUrl, category: c.category, condition: c.condition, description: c.description, details: { tcg_set: c.set, tcg_number: c.number, tcg_year: c.year, rarity: c.rarity }, listingId: c.listingId, vaultId: c.id, available: c.acceptsTrades }} />)}
            {listings.filter(l => l.accepts_trades && listingBuyable(l) && !vaultCards.some(c => c.listingId === l.id)).map(l => <StorefrontTradeItem key={`listing:${l.id}`} ownerId={seller.id} ownerName={seller.username} viewerId={user?.id} item={{ id: l.id, name: l.title, image: l.image_url, category: l.department ?? l.category, condition: l.condition, description: l.description, details: l.product_details, listingId: l.id, vaultId: null, available: true }} />)}
            {vaultLoading && !vaultCards.length && <p role="status" className="col-span-full py-6 text-center text-sm text-muted-foreground">Loading trade items…</p>}
            {!vaultLoading && !vaultReadFailed && !vaultCards.length && !listings.some(l => l.accepts_trades && listingBuyable(l)) && <div className="col-span-full"><div className="store-empty"><ArrowLeftRight /><h2>Nothing open to trade.</h2><p>No items open to trade right now.</p></div>{(!user || user.id !== seller.id) && <EmptyStoreSuggestions excludeSellerId={seller.id} mode="trade" />}</div>}
          </div>
        )}
        {tab === "live" && seller?.id && (
          <>
            {liveStreamId && <Link to="/live/$id" params={{ id: liveStreamId }} className="mb-3 block pb-panel p-3 text-sm font-bold text-live">● Live now — join the show</Link>}
            <UpcomingShowsSection sellerId={seller.id} />
          </>
        )}
        {tab === "about" && (
          <div className="store-about space-y-3 py-6 text-sm">
            <h2 className="font-bold">About @{seller.username}</h2>
            {shown.bio ? <p className="whitespace-pre-wrap">{shown.bio}</p> : <p className="text-muted-foreground">This seller hasn't added a store description yet.</p>}
            <p className="text-xs text-muted-foreground">{completedReady ? `${sellerCompleted} completed sales` : "Sales count unavailable"}{seller.created_at ? ` · member since ${new Date(seller.created_at).toLocaleDateString()}` : ""}</p>
          </div>
        )}

        {tab === "sold" && (
          <>
            {(user?.id !== seller.id || buyerView) ? <div className="store-empty"><Package /><h2>Sold history is private.</h2><p>Public sold-item history is unavailable.</p></div> : !soldReady ? <p role="status">Loading sold items…</p> : soldFailed ? <p role="status">Sold items could not be loaded. Please try again.</p> : soldOrders.length === 0 && <div className="store-empty"><Package /><h2>A new chapter for your shop.</h2><p>No sold items yet.</p></div>}
            <div className="space-y-2">
              {(user?.id === seller.id && !buyerView ? soldOrders : []).map((o) => (
                <div key={o.id} className="flex gap-3 pb-panel p-2">
                  <div className="h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-muted">
                    {o.item_image_url ? <StorageImage src={recordMediaReference("order",o.id,"item_image_url")} alt="" className="h-full w-full object-cover" /> : <Package className="h-5 w-5 m-auto text-muted-foreground" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-xs font-semibold">{o.title}</p>
                    <p className="text-xs text-primary">${Number(o.amount).toFixed(2)}</p>
                    <p className="text-[10px] text-muted-foreground capitalize">{o.status} · {new Date(o.created_at).toLocaleDateString()}</p>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === "reviews" && seller && (
          <SellerReviewsPanel sellerId={seller.id} currentUserId={user?.id ?? null} />
        )}
      </main>
    </AppShell>
  );
}
