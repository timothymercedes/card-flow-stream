import { queryOptions, useQuery } from "@tanstack/react-query";
import { getSiteContentFn } from "@/lib/siteContent.functions";
import { DEFAULT_SITE_CONTENT, type SiteContent } from "@/lib/siteContent";

/** The published company content, shared by the footer, the announcement and the company pages. */
export const siteContentQuery = queryOptions({ queryKey: ["site-content"], queryFn: () => getSiteContentFn(), staleTime: 5 * 60_000 });
/** The approved built-in text is shown until the published copy arrives, so the footer never appears empty. */
export function useSiteContent(): SiteContent {
  const q = useQuery({ ...siteContentQuery, retry: 1 });
  return q.data?.content ?? DEFAULT_SITE_CONTENT;
}
