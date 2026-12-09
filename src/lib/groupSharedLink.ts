/** Only first-party listing links become cards; other links never trigger an internal read. */
export function groupSharedListing(content: string, currentHost: string | null): string | null {
  for (const match of content.matchAll(/https?:\/\/[^\s<>]+/g)) {
    try {
      const url = new URL(match[0]);
      if (!['pullbidlive.com', 'www.pullbidlive.com', 'card-flow-stream.lovable.app', currentHost].includes(url.host)) continue;
      const id = /^\/market\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i.exec(url.pathname)?.[1];
      if (id) return id.toLowerCase();
    } catch { /* not a first-party link */ }
  }
  return null;
}
