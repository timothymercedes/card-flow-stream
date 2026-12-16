import { createFileRoute, notFound, Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/AppShell";
import { SitePageView } from "@/components/site/SitePageView";
import { siteContentQuery } from "@/components/site/useSiteContent";
import { PAGE_SLUGS } from "@/lib/siteContent";

// Company pages (About Us, Help Center, Seller Fees…). The text is the Owner's published content; the address list is fixed.
export const Route = createFileRoute("/info/$slug")({
  loader: async ({ context, params }) => {
    if (!PAGE_SLUGS.includes(params.slug)) throw notFound();
    const { content } = await context.queryClient.ensureQueryData(siteContentQuery);
    const page = content.pages[params.slug];
    if (!page) throw notFound();
    return { title: page.title, summary: page.summary };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ title: "PullBid Live" }, { name: "robots", content: "noindex" }] };
    const title = `${loaderData.title} — PullBid Live`;
    return { meta: [{ title }, { name: "description", content: loaderData.summary }, { property: "og:title", content: title }, { property: "og:description", content: loaderData.summary }, { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary" }] };
  },
  component: InfoPage,
  notFoundComponent: () => <AppShell><section className="mx-auto max-w-3xl space-y-3 px-4 py-10"><h1 className="text-2xl font-black">Page not found</h1><p className="text-sm text-muted-foreground">This company page does not exist.</p><Link to="/" className="font-semibold text-primary underline">Back to Home</Link></section></AppShell>,
  errorComponent: PageError,
});
function PageError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return <AppShell><section className="mx-auto max-w-3xl space-y-3 px-4 py-10"><h1 className="text-2xl font-black">This page could not load</h1><button type="button" className="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground" onClick={() => { void router.invalidate(); reset(); }}>Try again</button></section></AppShell>;
}
function InfoPage() {
  const { slug } = Route.useParams();
  const { data } = useSuspenseQuery(siteContentQuery);
  return <AppShell><SitePageView slug={slug} content={data.content} /></AppShell>;
}
