import { promoAnnouncementQuery } from "@/lib/promoAnnouncement.functions";
import { FounderReferralCapture } from "@/components/founders/FounderReferralCapture";
import { Outlet, createRootRouteWithContext, HeadContent, Scripts, Link, useRouter } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EarlyMemberClaim } from "@/components/EarlyMemberMark";
import { ViewportVars } from "@/components/ViewportVars";
import { useEffect, useState } from "react";
import appCss from "../styles.css?url";
import { AuthProvider } from "@/hooks/useAuth";
import { ProfileChangeSync } from "@/components/ProfileChangeSync";
import { AppearanceSync } from "@/components/AppearanceSync";
import { Toaster } from "@/components/ui/sonner";
import { LiveSessionHost } from "@/components/live/LiveSessionHost";
import { toast } from "sonner";
import { DeactivatedGate } from "@/components/DeactivatedGate";
import { MascotTourProvider } from "@/components/MascotGuide";
import { LegalGate } from "@/components/LegalGate";
import "@/i18n";
import { LanguageSync } from "@/components/LanguageSync";
import { A11yClassSync } from "@/components/A11yClassSync";
import { TutorialModeBootstrap } from "@/components/TutorialModeBootstrap";
import { PerfMonitorBootstrap } from "@/components/PerfMonitorBootstrap";
import { NavPreloader } from "@/components/NavPreloader";
import { RealtimeStatusBadge } from "@/components/RealtimeStatusBadge";
import { BetaGate, BETA_MODE_ENABLED } from "@/components/BetaGate";
import { SessionSignalRecorder } from "@/components/SessionSignalRecorder";
import { KeepSignedInGuard, QuickSignInPrompt } from "@/components/SignInExtras";
import { BidAnnouncer } from "@/components/BidAnnouncer";
import { AuthGateProvider } from "@/hooks/useAuthGate";
import { CapacitorBootstrap } from "@/components/CapacitorBootstrap";
import { supabase } from "@/integrations/supabase/client";
import { OAUTH_RETURN_KEY, safeAuthReturnTo } from "@/lib/authFlow";
import { mustOpenResetForm, moveRecoveryLinkToResetPage, noteRecoveryEvent, recoveryLinkAtStartup } from "@/lib/recoveryLink";
import { NavigationBack } from '@/components/NavigationBack';
import { PreviewViewOnlyNotice } from '@/components/PreviewViewOnlyNotice';
import { UploadManager } from '@/components/UploadManager';
import { PrivateCallProvider } from '@/components/calls/PrivateCallProvider';

// Read a password-reset link before the sign-in client consumes and clears it.
if (!moveRecoveryLinkToResetPage()) recoveryLinkAtStartup();


function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-center">
      <div>
        <h1 className="text-6xl font-bold">404</h1>
        <p className="mt-2 text-muted-foreground">Page not found</p>
        <Link to="/" className="mt-6 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Go home</Link>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "PullBid Live — Live Shopping, Auctions & Marketplace" },
      { name: "description", content: "Your marketplace. Your community. Your opportunity to connect. Live shopping, real-time auctions and a marketplace across many categories." },
      { property: "og:title", content: "PullBid Live — Live Shopping, Auctions & Marketplace" },
      { name: "twitter:title", content: "PullBid Live — Live Shopping, Auctions & Marketplace" },
      { property: "og:description", content: "Your marketplace. Your community. Your opportunity to connect. Live shopping, real-time auctions and a marketplace across many categories." },
      { name: "twitter:description", content: "Your marketplace. Your community. Your opportunity to connect. Live shopping, real-time auctions and a marketplace across many categories." },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
      ...(BETA_MODE_ENABLED
        ? [
            { name: "robots", content: "noindex, nofollow, noarchive, nosnippet" },
            { name: "googlebot", content: "noindex, nofollow" },
          ]
        : []),
      { name: "theme-color", content: "#0a0a0a" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "PullBidLive" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
    ],
  }),
  shellComponent: ({ children }) => (
    <html lang="en" className="dark">
      <head><HeadContent /></head>
      <body>{children}<Scripts /></body>
    </html>
  ),
  // Primes the promotion strip on the server so it never pops in and moves the page; a failed check simply shows no strip.
  loader: ({ context }) => context.queryClient.ensureQueryData(promoAnnouncementQuery).then(() => null, () => null),
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  useEffect(() => {
    // The broker lands on this public origin before its session is hydrated.
    let cancelled = false;
    // A sign-in method that is not set up yet returns here with an error in the address: say so instead of failing silently.
    if (/[#&]error_description=[^&]*not(\+|%20)supported/i.test(window.location.hash)) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      toast.error("That sign-in method isn't available yet. Please use your email and password, Google or a passkey.");
    }
    const finishOAuth = async () => {
      const destination = sessionStorage.getItem(OAUTH_RETURN_KEY);
      if (!destination) return;
      const { data, error } = await supabase.auth.getUser();
      if (cancelled || error || !data.user) return;
      sessionStorage.removeItem(OAUTH_RETURN_KEY);
      const path = safeAuthReturnTo(destination, window.location.origin);
      if (window.location.pathname + window.location.search + window.location.hash !== path) window.location.replace(path);
    };
    // A password-reset link can open on any page: once its session is active, show the new-password form.
    const openResetForm = (sessionToken: string | null | undefined) => {
      if (cancelled || !mustOpenResetForm({ pathname: window.location.pathname, link: recoveryLinkAtStartup(), sessionToken })) return;
      sessionStorage.removeItem(OAUTH_RETURN_KEY);
      void router.navigate({ to: "/reset-password", replace: true });
    };
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") noteRecoveryEvent(session?.access_token);
      openResetForm(session?.access_token);
      if (event === "SIGNED_IN") setTimeout(() => { void finishOAuth(); }, 0);
    });
    void supabase.auth.getSession().then(({ data: current }) => openResetForm(current.session?.access_token)).catch(() => undefined);
    void finishOAuth();
    return () => { cancelled = true; data.subscription.unsubscribe(); };
  }, [router]);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ProfileChangeSync />
        <AppearanceSync />
        <AuthGateProvider>
          <MascotTourProvider>
          <PrivateCallProvider>
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[1000] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-bold focus:text-primary-foreground focus:shadow-lg"
            >
              Skip to main content
            </a>
            <LanguageSync />
            <FounderReferralCapture />
            <A11yClassSync />
            <TutorialModeBootstrap />
            <PerfMonitorBootstrap />
            <NavPreloader />
            <CapacitorBootstrap />
            <ViewportVars />
            <EarlyMemberClaim />
            <SessionSignalRecorder />
            <KeepSignedInGuard />
            <QuickSignInPrompt />
            <PreviewViewOnlyNotice />
            <BetaGate>
              <div data-navigation-root className="contents">
                <NavigationBack />
                <Outlet />
              </div>
              <LegalGate />
            </BetaGate>
            <LiveSessionHost />
            <UploadManager />
            <RealtimeStatusBadge />
            <BidAnnouncer />
            <DeactivatedGate />
            <Toaster position="top-center" />
          </PrivateCallProvider>
          </MascotTourProvider>
        </AuthGateProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

