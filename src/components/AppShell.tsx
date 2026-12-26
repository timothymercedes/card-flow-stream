import { SafeExitGuard } from "@/components/pickup/SafeExit";
import { safeReturnTo } from "@/lib/returnTo";
import { StorageImage } from '@/components/StorageMedia';
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { noteVisit } from "@/lib/onboardingBanner";
import { usePresenceHeartbeat } from "@/hooks/useConversationSignals";
import {
  Home, Radio, Store, Lock, MessageCircle, User, Package, Newspaper, Sparkles,
  Menu, ShoppingBag, Settings, MessageCircleHeart, LogOut, ChevronDown,
  Bell, Wallet, TrendingUp, BarChart3, Gift, Video, CalendarDays, Crown, Swords, ShieldCheck,
  ArrowLeftRight, BookOpen, Heart, Users, Trophy, UserCircle, Clapperboard,
  Pin, GalleryHorizontalEnd, ShoppingCart, MapPin,
} from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { HeaderSearch } from "@/components/HeaderSearch";
import { PageBack } from '@/components/NavigationBack';
import { useAuth } from "@/hooks/useAuth";
import { moreMenuGroups } from "@/lib/navConfig";
import { usePbStoreOpen } from "@/hooks/usePbStoreOpen";
import { bottomTabs, DESKTOP_LINK_TO, orderGroups, pinnedItems, type NavLayout } from "@/lib/navLayout";
import { useAccountSync } from "@/hooks/useAccountSync";
import { useNavLayout } from "@/hooks/useNavLayout";
import { sendWelcomeEmail } from "@/lib/welcome.functions";
import { memberRoles } from "@/lib/memberRoles";
import { NotificationBell } from "@/components/NotificationBell";
import { ManagementCount } from "@/components/ManagementCount";
import { CountBadge } from "@/components/CountBadge";
import { useMemberAttention, useMemberAttentionLive } from "@/hooks/useMemberAttention";
import { useManagementAttention } from "@/hooks/useManagementAttention";
import { attentionParts } from "@/lib/managementAttention";
import { destinationBadge, parentBadge, type BadgeCount, type Count, type MemberCounts } from "@/lib/memberAttention";
import { AdminAlertBadge } from "@/components/AdminAlertBadge";
import { NotifyPrompt } from "@/components/NotifyPrompt";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

import { AdminAlertBanner } from "@/components/AdminAlertBanner";
import { PromoMarquee } from "@/components/PromoMarquee";
import { AccountHoldBanner } from "@/components/AccountHoldBanner";
import { HelpBubble, openHelp } from "@/components/HelpBubble";
import { MessagesBubble } from "@/components/MessagesBubble";
import { useInbox } from "@/hooks/useInbox";
import { useChatAlerts, useMessageSound } from "@/hooks/useChatAlerts";
import { SaleAlerts } from "@/components/SaleAlerts";
import { ReturnToLiveBadge } from "@/components/ReturnToLiveBadge";
import { FeedbackWidget, openFeedback } from "@/components/FeedbackWidget";
import { SellMenu } from "@/components/SellMenu";
import { CreateMenu } from "@/components/CreateMenu";
import { createHiddenOn } from "@/lib/createMenu";
import { DailyLoginRewardModal } from "@/components/DailyLoginRewardModal";
import { CollabInviteBanner } from "@/components/CollabInviteBanner";
import { AchievementToastListener, LevelUpListener } from "@/components/AchievementToastListener";
import { LanguageToggle } from "@/components/LanguageToggle";
import { useTutorialMode } from "@/lib/tutorialMode";
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { SignOutDialog } from "@/components/SignOutDialog";
import { Button } from "@/components/ui/button";
import { brandHeaderLogo as logo, BRAND_HEADER_LOGO_SIZE } from "@/lib/brand";
import { staffPortalTitle } from '@/lib/staffPortal';
import { ManagementShell } from '@/components/admin/ManagementShell';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SiteAnnouncement } from '@/components/site/SiteAnnouncement';
import { useSiteContent } from '@/components/site/useSiteContent';
import { tx } from "@/lib/phase2Text";

// Primary nav — shown on desktop top bar AND in mobile bottom bar (trimmed)
const PRIMARY = [
  { to: "/", labelKey: "nav.home", icon: Home, mobile: true },
  { to: "/live", labelKey: "nav.live", icon: Radio, mobile: true },
  { to: "/market", labelKey: "nav.market", icon: Store, mobile: true },
  { to: "/shop", labelKey: "nav.shop", icon: Store, mobile: false },
  { to: "/pb-hub", labelKey: "nav.hub", icon: GalleryHorizontalEnd, mobile: false },
  { to: "/bazaar", labelKey: "nav.bazaar", icon: ShoppingBag, mobile: false },
  { to: "/vault", labelKey: "nav.vault", icon: Lock, mobile: false },
  { to: "/feed", labelKey: "nav.community", icon: Users, mobile: true },
  { to: "/messages", labelKey: "nav.chat", icon: MessageCircle, mobile: true },
] as const;

const NAV_FALLBACK: Record<string, string> = { "nav.bazaar": "PB Bazaar", "nav.community": "Community", "nav.hub": "PB Hub", "nav.shop": "PB Store" };

const NO_FOOTER = ["/live", "/reels", "/messages", "/stories", "/studio", "/store-editor", "/customize", "/checkout", "/cart", "/bazaar/cart", "/bazaar/checkout", "/auth", "/onboarding", "/pickup", "/join-cam", "/obs-hub", "/reset-password"] as const;

export function AppShell({ children, fullBleed = false }: { children: ReactNode; fullBleed?: boolean }) {
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // The header scrolls away with the page, so this tracks only the part still on screen.
    const set = () => document.documentElement.style.setProperty("--app-header-h", `${Math.max(0, el.getBoundingClientRect().bottom)}px`);
    set();
    let frame = 0;
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; set(); }); };
    const ro = new ResizeObserver(set);
    ro.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { ro.disconnect(); window.removeEventListener("scroll", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, []);
  const loc = useLocation();
  const nav = useNavigate();
  const { user, profile, signOut } = useAuth();
  usePresenceHeartbeat(user?.id);
  useEffect(() => { noteVisit(loc.pathname); }, [loc.pathname]); // feeds the optional Home banner's "has explored" rule
  const onMessages = loc.pathname.startsWith("/messages");
  const onReels = loc.pathname === "/reels";
  // The cart's totals sit at the right edge; the floating buttons would cover the amounts on phones.
  const onCart = loc.pathname === "/cart";
  const tutorial = useTutorialMode();
  const site = useSiteContent();
  const { t } = useTranslation();
  const inbox = useInbox(user?.id, "dm-shell", !tutorial);
  // Chat has its own count, apart from the notification bell: private and group messages, group invitations and message reactions.
  const chat = useChatAlerts(tutorial ? undefined : user?.id, inbox.unread, "shell", inbox.requests.length);
  // The number on every Messages button is unread private + group messages, the same figure as the Chats tab.
  const chatUnread = chat.chats;
  // Requests and invitations have no unread messages yet; they show as a dot so a waiting request is never invisible.
  const chatWaiting = chatUnread === 0 && chat.requests > 0;
  useMessageSound(tutorial ? undefined : user?.id, chat.total);
  // The profile the header already loaded carries the seller status; no second read.
  const isSeller = tutorial || (!!user && (profile as { seller_status?: string } | null)?.seller_status === "approved");
  const [isStaff, setIsStaff] = useState(false);
  // Unknown until the roles are read: no portal name is shown before the role is confirmed.
  const [staffTitle, setStaffTitle] = useState<string | null>(null);
  // One shared set of counts for every badge in the top bar, the menus and the phone bar (src/lib/memberAttention.ts).
  const attention = useMemberAttention(!tutorial);
  useMemberAttentionLive(tutorial ? undefined : user?.id, isSeller && !tutorial);
  const counts: MemberCounts = tutorial ? { cart: 2 } : attention.counts;
  const management = useManagementAttention();
  // The portal's own queues join a parent badge once they have been read, each queue once.
  const portalCounts: Count[] = management.staff ? attentionParts(management.items) : [];
  const sellerOrders = counts.toShip ?? 0;
  const [moreOpen, setMoreOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);

  useEffect(() => {
    if (!user || tutorial) return;
    const key = `pb-welcome-${user.id}`;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { return; }
    void sendWelcomeEmail().catch(() => {});
  }, [user?.id, tutorial]);

  useEffect(() => {
    if (tutorial || !user) return;
    void memberRoles(user.id).then((roles) => { const staff = roles.filter((r) => ["owner","admin","moderator","support"].includes(r)); setIsStaff(staff.length > 0); setStaffTitle(staffPortalTitle(staff)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, tutorial]);

  const isActive = (to: string) =>
    loc.pathname === to || (to !== "/" && loc.pathname.startsWith(to));

  // Phone bottom tabs: Home, Live, Market, Community, Chat, then More. Vault and Profile live in More.
  // The four shortcuts between Home and More are the member's own choice (Appearance & Layout); Home and More always stay.
  const { layout: navLayout } = useNavLayout(tutorial ? undefined : user?.id);
  useAccountSync(tutorial ? undefined : user?.id);
  // PB Store has its tab only once the Owner has opened it; until then it is not in the bar or in More.
  const pbStoreOpen = usePbStoreOpen();
  const mobileTabs = bottomTabs(navLayout, { signedIn: !!user, username: (profile as { username?: string | null } | null)?.username, pbStoreOpen }).map((tab) => {
    const known = PRIMARY.find((p) => p.to === tab.to);
    return { to: tab.to, icon: known?.icon ?? SHORTCUT_ICONS[tab.key] ?? Menu, label: known ? (t(known.labelKey as string, { defaultValue: NAV_FALLBACK[known.labelKey] ?? "" }) || t(known.labelKey as string)) : tab.label };
  });

  // Desktop nav: all primary + seller hub when applicable
  // Home always leads; the links after it are the member's own choice and order (Appearance & Layout). A link left out moves into More.
  const DESKTOP_VISIBLE: string[] = ["/", ...navLayout.desktop.filter((k) => k !== "pbstore" || pbStoreOpen).map((k) => DESKTOP_LINK_TO[k])];
  // The homepage hero carries the one Sign Up button, so the top bar keeps only Sign In there.
  const onHome = loc.pathname === "/";
  const desktopNav = PRIMARY.filter((t) => DESKTOP_VISIBLE.includes(t.to)).sort((a, b) => DESKTOP_VISIBLE.indexOf(a.to) - DESKTOP_VISIBLE.indexOf(b.to));
  const chatInBar = DESKTOP_VISIBLE.includes("/messages");
  // The phone More button adds up what its own menu holds and the bar does not already show.
  const moreCount = parentBadge(counts, moreMenuGroups({ signedIn: !!user, username: profile?.username ?? null, isSeller, pbStoreOpen }).flatMap((g) => g.items.map((i) => i.to)).filter((to) => !mobileTabs.some((tab) => tab.to === to)), portalCounts);
  const desktopMore = [
    ...PRIMARY.filter((t) => !DESKTOP_VISIBLE.includes(t.to) && (t.to !== "/shop" || pbStoreOpen)),
    ...(isSeller ? [{ to: "/store", labelKey: "nav.sellerHub", icon: Package }] : []),
  ];

  // Screens that fill the phone (live rooms, Reels, chat, editors, checkout) keep their own layout without the company footer.
  const showFooter = !tutorial && !NO_FOOTER.some((prefix) => loc.pathname === prefix || loc.pathname.startsWith(`${prefix}/`));
  if (loc.pathname === '/admin' || loc.pathname.startsWith('/admin/')) {
    return <ManagementShell>{children}</ManagementShell>;
  }

  return (
    <div data-app-surface className="flex min-h-dvh w-full flex-col bg-background">
      <a href="#main-content" className="skip-link">{t("common.skipToContent", "Skip to content")}</a>
      {!tutorial && !loc.pathname.startsWith("/support") && !loc.pathname.startsWith("/pickup") && <SafeExitGuard />}
      {!tutorial && isSeller && <SaleAlerts userId={user?.id} />}
      {!tutorial && <AccountHoldBanner />}
      {!tutorial && <AdminAlertBanner />}
      {!tutorial && <PromoMarquee />}
      {!tutorial && <SiteAnnouncement />}

      {/* ========== Header ========== */}
      <header ref={headerRef} className="app-header relative z-30 border-b border-border/70 bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
        {/* Top row — logo + (desktop nav) + actions */}
        <div className="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 sm:flex sm:px-4 sm:py-2.5">
          <Link to="/" className="flex shrink-0 items-center gap-2" aria-label="PullBid Live home">
            {site.brand.logoUrl
              ? <img src={site.brand.logoUrl} alt="" aria-hidden="true" className="h-11 w-auto max-w-[10rem] object-contain lg:h-14.5" />
              : <StorageImage src={logo} alt="" aria-hidden="true" {...BRAND_HEADER_LOGO_SIZE} className="h-11 w-auto object-contain lg:h-14.5" />}
          </Link>

          {/* Desktop nav links */}
          <nav aria-label={t("nav.primary", "Primary")} className="ml-2 hidden min-w-0 flex-1 flex-nowrap items-center gap-0.5 lg:flex xl:gap-1.5" data-testid="desktop-nav">
            {desktopNav.map((tab) => {
              const active = isActive(tab.to);
              const Icon = tab.icon;
              const label = t(tab.labelKey as string, { defaultValue: NAV_FALLBACK[tab.labelKey] ?? "" }) || t(tab.labelKey as string);
              return (
                <Link
                  key={tab.to}
                  to={tab.to}
                  aria-label={tab.to === "/messages" && chatUnread > 0 ? tx("Chat, {{label}} unread", { label: chatUnread }) : label}
                  title={label}
                  aria-current={active ? "page" : undefined}
                  className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-2 text-[13px] font-medium leading-none transition-colors xl:px-3 xl:text-sm ${
                    active
                      ? "bg-gold/15 text-gold"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {/* Every link shows its name beside its icon at every computer width (owner rule). */}
                  <span className="whitespace-nowrap">{label}</span>
                  {tab.to === "/messages" ? <CountBadge count={chatUnread} testId="chat-unread" label={tx("Chat, {{label}} unread", { label: chatUnread })} /> : <CountBadge {...destinationBadge(counts, tab.to)} />}
                  {tab.to === "/messages" && chatWaiting && <span data-testid="chat-waiting" className="h-2 w-2 rounded-full bg-live"><span className="sr-only">{tx("Requests waiting")}</span></span>}
                </Link>
              );
            })}
            {desktopMore.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-2 text-[13px] font-medium leading-none text-muted-foreground hover:bg-muted hover:text-foreground xl:px-3 xl:text-sm">
                  {t("nav.more", "More")} <CountBadge {...parentBadge(counts, desktopMore.map((x) => x.to))} testId="desktop-more-count" /> <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-52">
                  {desktopMore.map((tab) => { const Icon = tab.icon; return (
                    <DropdownMenuItem key={tab.to} asChild>
                      <Link to={tab.to}><Icon className="mr-2 h-4 w-4" />{t(tab.labelKey as string)}<CountBadge {...destinationBadge(counts, tab.to)} className="ml-auto" /></Link>
                    </DropdownMenuItem>
                  ); })}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </nav>

          {/* Spacer for mobile/tablet */}
          <div className="hidden flex-1 sm:block lg:hidden" />

          {/* Right cluster */}
          <div className="flex shrink-0 items-center gap-1">
            {user && !tutorial ? (!createHiddenOn(loc.pathname) && <CreateMenu isSeller={isSeller} />) : <SellMenu />}
            {!tutorial && user && isStaff && <AdminAlertBadge />}
            {!tutorial && user && (
              <Link to="/messages" aria-label={chatUnread > 0 ? tx("Messages, {{label}} unread", { label: chatUnread }) : "Messages"} title="Messages" aria-current={onMessages ? "page" : undefined} className={`relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-muted hover:text-foreground sm:h-9 sm:w-9 ${chatInBar ? "lg:hidden" : ""} ${onMessages ? "text-primary" : "text-muted-foreground"}`}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                <CountBadge count={chatUnread} className="pointer-events-none absolute right-0 top-0" />
                {chatWaiting && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-live sm:right-1 sm:top-1"><span className="sr-only">{tx("Requests waiting")}</span></span>}
              </Link>
            )}
            {!tutorial && user && <NotificationBell />}
            {/* Desktop-only quick actions */}
            {/* Saved Center stays in More on narrower computers so the named division links always fit. */}
            <Button asChild variant="ghost" size="icon" className="hidden md:inline-flex lg:hidden xl:inline-flex" title="Saved Center"><Link to="/favorites" aria-label="Saved Center"><Heart className="size-4" /></Link></Button>
            <Link to="/cart" aria-label={t("nav.cart", "Cart")} className="relative hidden h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex">
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              <CountBadge count={counts.cart} testId="cart-count" className="pointer-events-none absolute right-0 top-0" />
            </Link>
            {/* Account menu — mobile opens a sheet, desktop opens a dropdown.
                Trigger is the user's avatar/profile icon (replaces old hamburger). */}
            {!user && !tutorial ? (
              <div className="flex items-center gap-1">
                <Button asChild variant="ghost" size="sm" className="h-11 px-2 sm:h-9 sm:px-3"><Link to="/auth" search={{ returnTo: safeReturnTo(loc.href), mode: "signin" } as any}>{t("auth.signIn", "Sign In")}</Link></Button>
                {!onHome && <Button asChild size="sm" className="hidden h-9 sm:inline-flex"><Link to="/auth" search={{ returnTo: safeReturnTo(loc.href), mode: "signup" } as any}>{t("home.cta_sign_up", "Sign Up")}</Link></Button>}
              </div>
            ) : (<>
            <Sheet open={accountOpen} onOpenChange={setAccountOpen}>
              <span className="relative shrink-0 lg:hidden">
              <SheetTrigger
                aria-label={t("nav.account", "Account")}
                className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted ring-1 ring-border hover:bg-accent lg:hidden"
              >
                {profile?.avatar_url ? (
                  <StorageImage src={profile.avatar_url} alt="" aria-hidden="true" className="h-full w-full object-cover" />
                ) : (
                  <User className="h-4 w-4" aria-hidden="true" />
                )}
              </SheetTrigger>
              {/* The account menu's own entries, each counted once; Chat, the bell and More keep their own badges. */}
              <CountBadge {...parentBadge(counts, ["/orders", ...(isSeller ? ["/store"] : [])], portalCounts)} testId="account-count" className="pointer-events-none absolute -right-0.5 -top-0.5" />
              </span>
              <SheetContent side="right" className="w-[90vw] max-w-sm overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))] [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center">
                <SheetHeader>
                  <SheetTitle>{t("nav.account", "Account")}</SheetTitle>
                </SheetHeader>
                <AccountSheet
                  counts={counts}
                  onNavigate={() => setAccountOpen(false)}
                  email={user?.email ?? null}
                  signedIn={!!user}
                  username={profile?.username ?? null}
                  isSeller={isSeller}
                  isStaff={isStaff} portalTitle={staffTitle}
                  onSignOut={() => { setAccountOpen(false); setSignOutOpen(true); }}
                />
              </SheetContent>
            </Sheet>

            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t("nav.account", "Account")}
                className="hidden h-8 items-center gap-1 rounded-full bg-muted px-1.5 pr-2 ring-1 ring-border hover:bg-accent lg:inline-flex"
              >
                <span className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-background">
                  {profile?.avatar_url ? (
                    <StorageImage src={profile.avatar_url} alt="" aria-hidden="true" className="h-full w-full object-cover" />
                  ) : (
                    <User className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </span>
                <CountBadge {...parentBadge(counts, ["/orders", "/trades", ...(isSeller ? ["/store"] : [])], portalCounts)} testId="account-count-desktop" />
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72 overflow-hidden rounded-2xl p-0">
                <div className="flex items-center gap-3 bg-gradient-to-br from-primary/20 via-primary/5 to-transparent p-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-base font-black text-primary-foreground ring-2 ring-primary/40">
                    {profile?.avatar_url ? <StorageImage src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : (profile?.username?.[0] || "U").toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold">{profile?.username ? `@${profile.username}` : t("nav.account", "Account")}</p>
                    <p className="truncate text-[11px] text-muted-foreground" title={user?.email ?? ""}>{user?.email}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {isStaff && <span className="rounded-full bg-warning/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-warning">Staff</span>}
                      {isSeller && <span className="rounded-full bg-primary/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-primary">Seller</span>}
                      {!isSeller && !isStaff && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-bold uppercase text-muted-foreground">Collector</span>}
                    </div>
                  </div>
                </div>
                <div className="p-1.5">
                <DropdownMenuLabel className="px-2 pt-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Collecting</DropdownMenuLabel>
                {profile?.username && (
                  <DropdownMenuItem asChild>
                    <Link to="/@{$username}" params={{ username: profile.username }}><UserCircle className="mr-2 h-4 w-4 text-primary" />{t("nav.personalProfile", "My Profile")}</Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/messages"><MessageCircle className="mr-2 h-4 w-4 text-primary" />{t("nav.chat", "Messages")}<CountBadge count={chatUnread} className="ml-auto" /></Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/vault"><Lock className="mr-2 h-4 w-4 text-primary" />{t("nav.myVault", "My Vault")}</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/orders"><Package className="mr-2 h-4 w-4 text-primary" />{t("nav.myOrders", "Purchases & Orders")}<CountBadge {...destinationBadge(counts, "/orders")} className="ml-auto" /></Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/trades"><ArrowLeftRight className="mr-2 h-4 w-4 text-primary" />PB Trade<CountBadge {...destinationBadge(counts, "/trades")} className="ml-auto" /></Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Selling</DropdownMenuLabel>
                {isSeller ? (
                  <>
                    <DropdownMenuItem asChild>
                      <Link to="/store" search={sellerOrders > 0 ? { section: "orders" } : {}}><BarChart3 className="mr-2 h-4 w-4 text-primary" />{t("nav.sellerHub", "Seller Hub")}<CountBadge {...destinationBadge(counts, "/store")} testId="seller-orders-badge" className="ml-auto" /></Link>
                    </DropdownMenuItem>
                    {profile?.username && (
                      <DropdownMenuItem asChild>
                        <Link to="/seller/$username" params={{ username: profile.username }}><Store className="mr-2 h-4 w-4 text-primary" />{t("nav.myStore", "My Storefront")}</Link>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem asChild>
                      <Link to="/payouts"><Wallet className="mr-2 h-4 w-4 text-primary" />{t("nav.salesWallet", "Sales & Wallet")}</Link>
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem asChild>
                    <Link to="/profile"><Sparkles className="mr-2 h-4 w-4 text-primary" />Start selling</Link>
                  </DropdownMenuItem>
                )}
                {isStaff && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link to="/admin" className="font-bold text-warning"><Crown className="mr-2 h-4 w-4" />{staffTitle}<ManagementCount /></Link>
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link to="/profile"><Settings className="mr-2 h-4 w-4" />{t("nav.accountSettings", "Account Settings")}</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/support"><MessageCircleHeart className="mr-2 h-4 w-4" />{t("nav.support", "Help & Support")}</Link>
                </DropdownMenuItem>
                {user && (
                  <DropdownMenuItem onSelect={() => { setSignOutOpen(true); }} className="text-destructive focus:text-destructive">
                    <LogOut className="mr-2 h-4 w-4" />{t("nav.signOut", "Sign out")}
                  </DropdownMenuItem>
                )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
            </>)}

            {/* Platform features — opens sheet from the bottom "More" tab (mobile) */}
            <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
              <SheetContent side="right" className="w-[90vw] max-w-sm overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))] [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center">
                <SheetHeader>
                  <SheetTitle>{t("nav.more", "More")}</SheetTitle>
                </SheetHeader>
                <PlatformSheet
                  navLayout={navLayout} pbStoreOpen={pbStoreOpen}
                  onNavigate={() => setMoreOpen(false)}
                  isSeller={isSeller}
                  isStaff={isStaff} portalTitle={staffTitle}
                  signedIn={!!user}
                  username={profile?.username ?? null}
                  counts={counts}
                />
              </SheetContent>
            </Sheet>
          </div>
        </div>

        {/* Second row — categories + search + Flex (mobile/tablet only) */}
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-2 px-3 pb-2 sm:flex sm:px-4 lg:hidden">
          <HeaderSearch className="min-w-0 flex-1" />
          <div className="flex items-center gap-2 sm:shrink-0 sm:gap-1 [&>a]:flex-1 sm:[&>a]:flex-none">
          {isSeller && profile?.username && (
            <Link
              to="/seller/$username"
              params={{ username: profile.username }}
              aria-label="My Store"
              title="My Store"
              className="flex h-11 w-11 shrink-0 items-center justify-center gap-1 rounded-full bg-primary/15 text-primary ring-1 ring-primary/30 sm:w-auto sm:px-2.5"
            >
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only text-xs font-semibold sm:not-sr-only">My Store</span>
            </Link>
          )}
          <Link
            to="/sell"
            aria-label="Live Auction: host a live show to sell items and take bids"
            title="Live Auction — sell items and take real-time bids"
            className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-live px-3 text-xs font-bold leading-none text-live-foreground shadow-sm sm:h-9"
          >
            <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" /><span className="whitespace-nowrap">Live Auction</span>
          </Link>
          <Link
            to="/showoff"
            aria-label="Flex Live: hang out and show off your collection, no selling"
            title="Flex Live — show off your collection and chat, no selling"
            className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[image:var(--gradient-flex)] px-3 text-xs font-bold leading-none text-primary-foreground shadow-sm sm:h-9"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /><span className="whitespace-nowrap">{t("nav.flexLive")}</span>
          </Link>
          </div>
        </div>

        {/* Desktop search row */}
        <div className="mx-auto hidden w-full max-w-7xl items-center gap-2 px-4 pb-3 lg:flex">
          <HeaderSearch className="min-w-0 max-w-xl flex-1" />
          {isSeller && profile?.username && (
            <Link
              to="/seller/$username"
              params={{ username: profile.username }}
              aria-label="My Store"
              className="ml-auto inline-flex h-8 items-center gap-1 rounded-full bg-primary/15 px-3 text-primary ring-1 ring-primary/30"
            >
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="text-xs font-semibold">My Store</span>
            </Link>
          )}
          <Link
            to="/sell"
            aria-label="Live Auction: host a live show to sell items and take bids"
            title="Live Auction — sell items and take real-time bids"
            className={`${isSeller ? "" : "ml-auto"} inline-flex h-8 items-center gap-1.5 rounded-full bg-live px-2.5 text-live-foreground shadow-sm`} data-testid="live-auction-button"
          >
            <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
            <span className="whitespace-nowrap text-xs font-bold">Live Auction</span>
          </Link>
          <Link
            to="/showoff"
            aria-label="Flex Live: hang out and show off your collection, no selling"
            title="Flex Live — show off your collection and chat, no selling"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[image:var(--gradient-flex)] px-2.5 text-primary-foreground shadow-sm" data-testid="flex-live-button"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="whitespace-nowrap text-xs font-bold">{t("nav.flexLive")}</span>
          </Link>
        </div>
      </header>

      {/* ========== Main ========== */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`mx-auto w-full flex-1 ${showFooter ? "min-h-dvh pb-8" : "pb-24 lg:pb-8"} ${fullBleed ? "" : "max-w-7xl"}`}
      >
        <PageBack />
        {children}
      </main>
      {/* The company footer sits under the page; phones keep room below it for the bottom bar. */}
      {showFooter && <div className="pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0"><SiteFooter /></div>}

      {/* ========== Global widgets ========== */}
      {/* Reels fill the screen and keep their buttons bottom-right, so the floating help and message buttons stay off that page. */}
      {!tutorial && !onReels && !onCart && <HelpBubble />}
      {/* Phones reach chat from the bottom bar, so the floating chat button is for wide screens only. */}
      {!tutorial && user && !onMessages && !onReels && !onCart && <div className="hidden lg:block"><MessagesBubble threads={inbox.threads} groups={chat.groups.rows} unread={chatUnread} requestCount={chat.requests} /></div>}
      {!tutorial && <NotifyPrompt />}
      {!tutorial && <ReturnToLiveBadge />}
      {!tutorial && <FeedbackWidget />}
      {!tutorial && <DailyLoginRewardModal />}
      {!tutorial && <CollabInviteBanner />}
      {!tutorial && <AchievementToastListener />}
      {!tutorial && <LevelUpListener />}

      {/* ========== Mobile bottom nav ========== */}
      <nav
        aria-label={t("nav.primary", "Primary")}
        data-bottom-nav
        className="pb-bottom-nav fixed bottom-0 left-0 right-0 z-30 border-t border-border/70 bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl transition-transform duration-200 lg:hidden"
      >
        <div
          className="mx-auto grid w-full max-w-2xl"
          style={{ gridTemplateColumns: `repeat(${mobileTabs.length + 1}, minmax(0, 1fr))` }}
        >
          {mobileTabs.map((tab) => {
            const active = isActive(tab.to);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-label={tx(tab.label)}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors active:scale-95 ${
                  active ? "text-gold" : "text-muted-foreground"
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  <CountBadge {...(tab.to === "/messages" ? { count: chatUnread } : destinationBadge(counts, tab.to))} {...(tab.to === "/messages" ? { label: `${chatUnread} unread messages` } : {})} className="absolute -right-3 -top-1.5" />
                  {tab.to === "/messages" && chatWaiting && <span className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-live"><span className="sr-only">{tx("Requests waiting")}</span></span>}
                </span>
                <span className="max-w-full truncate px-0.5">{tx(tab.label)}</span>
              </Link>
            );
          })}
          <Button
            variant="ghost"
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label={t("nav.more", "More")}
            className="flex h-auto min-h-12 flex-col items-center justify-center gap-0.5 rounded-none py-2 text-[10px] font-medium text-muted-foreground"
          >
            <span className="relative">
              <Menu className="h-5 w-5" aria-hidden="true" />
              <CountBadge {...moreCount} testId="more-count" className="absolute -right-3 -top-1.5" />
            </span>
            {t("nav.more", "More")}
          </Button>
        </div>
      </nav>
      <SignOutDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        onConfirm={async () => {
          await signOut();
          nav({ to: "/auth" });
        }}
      />
    </div>
  );
}

/* ----------- Shared sheet menu renderer ----------- */
type MenuItem = { to?: string; onClick?: () => void; icon: any; label: string; badge?: BadgeCount };
type MenuSection = { title: string; items: MenuItem[] };

function SheetMenu({ sections, onNavigate }: { sections: MenuSection[]; onNavigate: () => void }) {
  return (
    <div className="mt-2 space-y-5">
      {sections.map((s) => (
        <div key={s.title}>
          <div className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {tx(s.title)}
          </div>
          <div className="overflow-hidden rounded-xl border border-border/70 bg-card">
            {s.items.map((it, i) => {
              const Icon = it.icon;
              const inner = (
                <span className="flex min-h-11 min-w-0 items-center gap-3 px-3 py-3 text-sm">
                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 whitespace-normal break-words">{tx(it.label)}</span>
                  {it.to === "/admin" && <ManagementCount />}
                  {it.badge && <CountBadge {...it.badge} />}
                </span>
              );
              const cls = `block w-full text-left hover:bg-muted/50 ${i !== 0 ? "border-t border-border/60" : ""}`;
              return it.to ? (
                <Link key={`${it.label}-${i}`} to={it.to} onClick={onNavigate} className={cls}>
                  {inner}
                </Link>
              ) : (
                <Button variant="ghost" key={`${it.label}-${i}`} onClick={it.onClick} className={`${cls} h-auto justify-start rounded-none p-0`}>
                  {inner}
                </Button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/* Staff-only shortcuts shared by the phone account and More sheets. */
const adminSection = (portalTitle: string): MenuSection => ({
  title: "Management",
  items: [
    { to: "/admin", icon: Crown, label: portalTitle },
    { to: "/admin-control", icon: ShieldCheck, label: "Command Center" },
    { to: "/admin/bazaar", icon: ShoppingBag, label: "PB Bazaar review" },
    { to: "/admin/bazaar-orders", icon: Package, label: "Bazaar fulfillment" },
    { to: "/admin/finance", icon: Wallet, label: "Finance" },
    { to: "/admin/identity-audit", icon: User, label: "Identity audit" },
  ],
});

/* ----------- Account sheet (top-right avatar menu) ----------- */
function AccountSheet({
  counts,
  onNavigate,
  email,
  signedIn,
  onSignOut,
  username,
  isSeller,
  isStaff = false,
  portalTitle = null,
}: {
  counts: MemberCounts;
  onNavigate: () => void;
  email: string | null;
  signedIn: boolean;
  onSignOut: () => void;
  username: string | null;
  isSeller: boolean;
  isStaff?: boolean;
  portalTitle?: string | null;
}) {
  const { t } = useTranslation();

  const sections: MenuSection[] = [
    ...(isStaff && portalTitle ? [adminSection(portalTitle)] : []),
    {
      title: t("nav.account", "Account"),
      items: [
        ...(username ? [{ to: `/@${username}`, icon: UserCircle, label: t("nav.personalProfile", "My Personal Profile") }] : []),
        { to: "/profile", icon: User, label: t("nav.accountSettings", "Account Settings") },
        ...(isSeller && username ? [{ to: `/seller/${username}`, icon: Store, label: t("nav.myStore", "My Store") }] : []),
        { to: "/vault", icon: Lock, label: t("nav.myVault", "My Vault") },
        { to: "/orders", icon: Package, label: t("nav.myOrders", "My Purchases & Orders") },
        ...(isSeller ? [
          { to: "/store", icon: BarChart3, label: t("nav.sellerHub", "Seller Hub") },
          { to: "/payouts", icon: Wallet, label: t("nav.salesWallet", "Sales & Wallet") },
        ] : []),
        { to: "/settings", icon: Bell, label: t("nav.notifications", "Notifications") },
      ],
    },
    {
      title: t("nav.support", "Support"),
      items: [
        { to: "/support", icon: MessageCircleHeart, label: t("nav.help", "Help") },
        { onClick: () => { openFeedback(); onNavigate(); }, icon: MessageCircleHeart, label: t("nav.feedback", "Send feedback") },
        ...(signedIn ? [{ onClick: () => { onSignOut(); onNavigate(); }, icon: LogOut, label: t("nav.signOut", "Sign out") }] : []),
      ],
    },
  ];

  // Every entry carries the same count as its destination shows elsewhere.
  for (const section of sections) for (const item of section.items) if (item.to) item.badge = destinationBadge(counts, item.to);

  return (
    <>
      {email && (
        <div className="mt-2 truncate px-1 text-sm text-muted-foreground">{email}</div>
      )}
      <SheetMenu sections={sections} onNavigate={onNavigate} />
      <div className="flex items-center justify-between px-1 pt-4">
        <span className="text-xs text-muted-foreground">{t("nav.language", "Language")}</span>
        <LanguageToggle />
      </div>
    </>
  );
}

/* ----------- More menu (bottom "More" tab): grouped destinations from src/lib/navConfig.ts ----------- */
const SHORTCUT_ICONS: Record<string, any> = { vault: Lock, profile: UserCircle, trade: ArrowLeftRight, pbstore: Store, store: GalleryHorizontalEnd, bazaar: ShoppingBag };

const MORE_ICONS: Record<string, any> = {
  pinned: Pin, profile: UserCircle, vault: Lock, trade: ArrowLeftRight, collection: BookOpen, wishlist: Heart,
  pbstore: Store, store: GalleryHorizontalEnd, bazaar: ShoppingBag, cart: ShoppingCart, orders: Package, pickup: MapPin, saved: Heart,
  "seller-hub": BarChart3, "my-store": Store, "future-shows": CalendarDays, "live-tools": Video, analytics: TrendingUp, wallet: Wallet,
  offers: Gift, rewards: Trophy, quests: Gift,
  feed: Users, reels: Clapperboard, communities: Newspaper, flex: Sparkles,
  settings: Settings, appearance: Menu, protection: ShieldCheck, support: MessageCircleHeart,
};

function PlatformSheet({
  onNavigate,
  isSeller,
  isStaff = false,
  portalTitle = null,
  signedIn,
  username,
  counts,
  navLayout,
  pbStoreOpen = false,
}: {
  onNavigate: () => void;
  isSeller: boolean;
  isStaff?: boolean;
  portalTitle?: string | null;
  signedIn: boolean;
  username: string | null;
  counts: MemberCounts;
  navLayout: NavLayout;
  pbStoreOpen?: boolean;
}) {
  const groups = orderGroups(moreMenuGroups({ signedIn, username, isSeller, pbStoreOpen }), navLayout.groups);
  const pins = pinnedItems(navLayout, groups);
  const sections: MenuSection[] = [
    ...(pins.length ? [{ title: "Pinned", items: pins.map((i) => ({ to: i.to, icon: MORE_ICONS[i.key] ?? Menu, label: i.label, badge: destinationBadge(counts, i.to) })) }] : []),
    ...groups.map((g) => ({
      title: g.title,
      items: g.items.map((i) => ({ to: i.to, icon: MORE_ICONS[i.key] ?? Menu, label: i.label, badge: destinationBadge(counts, i.to) })),
    })),
    ...(isStaff && portalTitle ? [adminSection(portalTitle)] : []),
  ];
  // The help assistant and guided tours open from here on phones, where the floating help button is not shown.
  sections.find((x) => x.title === "Account & Support")?.items.push({ onClick: () => { onNavigate(); openHelp(); }, icon: MessageCircleHeart, label: "Help assistant & guided tours" });
  return <SheetMenu sections={sections} onNavigate={onNavigate} />;
}
