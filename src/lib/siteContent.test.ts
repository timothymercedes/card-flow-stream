import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_CONTENT, PAGE_ACTIONS, PAGE_SLUGS, REQUIRED_LINK_KEYS, copyrightLine, moveItem, normalizeSiteContent, pageBlocks, safeLink, safeLogo, safeSocial } from "./siteContent";

const shown = (c: ReturnType<typeof normalizeSiteContent>) => c.footer.columns.filter((col) => col.show).flatMap((col) => col.links.filter((l) => l.show).map((l) => l.key));

describe("company website content", () => {
  it("has the Owner's five footer sections and every page", () => {
    expect(DEFAULT_SITE_CONTENT.footer.columns.map((c) => c.title)).toEqual(["Our Company", "Explore", "Buy & Sell", "Help & Support", "Legal"]);
    expect(PAGE_SLUGS).toHaveLength(27);
    for (const slug of PAGE_SLUGS) expect(DEFAULT_SITE_CONTENT.pages[slug]?.body.length).toBeGreaterThan(20);
    for (const slug of Object.keys(PAGE_ACTIONS)) expect(PAGE_SLUGS).toContain(slug);
  });
  it("accepts its own defaults unchanged", () => { expect(normalizeSiteContent(DEFAULT_SITE_CONTENT)).toEqual(DEFAULT_SITE_CONTENT); expect(normalizeSiteContent(null)).toEqual(DEFAULT_SITE_CONTENT); });
  it("never lets a legal or safety link be hidden, removed or redirected", () => {
    const edited = structuredClone(DEFAULT_SITE_CONTENT);
    for (const col of edited.footer.columns) { col.show = false; for (const l of col.links) { l.show = false; l.to = "https://example.com/elsewhere"; } }
    const hidden = normalizeSiteContent(edited);
    for (const key of REQUIRED_LINK_KEYS) expect(shown(hidden)).toContain(key);
    expect(hidden.footer.columns.flatMap((c) => c.links).find((l) => l.key === "terms-of-service")?.to).toBe("/info/terms-of-service");
    const removed = normalizeSiteContent({ footer: { columns: [{ key: "x", title: "Only", links: [{ key: "about-us", label: "About" }] }] } });
    for (const key of REQUIRED_LINK_KEYS) expect(shown(removed)).toContain(key);
    expect(shown(normalizeSiteContent({ footer: { columns: [] } }))).toEqual(expect.arrayContaining([...REQUIRED_LINK_KEYS]));
  });
  it("lets optional links be hidden, renamed and reordered", () => {
    const edited = structuredClone(DEFAULT_SITE_CONTENT);
    const company = edited.footer.columns[0]!;
    company.links = moveItem(company.links, 0, 2);
    company.links.find((l) => l.key === "careers")!.show = false;
    company.links.find((l) => l.key === "about-us")!.label = "  Who we are  ";
    const out = normalizeSiteContent(edited);
    expect(out.footer.columns[0]!.links.map((l) => l.key).slice(0, 3)).toEqual(["our-mission", "why-pullbid-live", "about-us"]);
    expect(shown(out)).not.toContain("careers");
    expect(out.footer.columns[0]!.links.find((l) => l.key === "about-us")?.label).toBe("Who we are");
  });
  it("accepts only safe links", () => {
    expect(safeLink("/market")).toBe("/market");
    expect(safeLink("https://example.com/a")).toBe("https://example.com/a");
    expect(safeLink("mailto:support@pullbidlive.com")).toBe("mailto:support@pullbidlive.com");
    for (const bad of ["javascript:alert(1)", "//evil.example", "http://example.com", "data:text/html,x", "/a b", "https://user:pw@example.com", ""]) expect(safeLink(bad)).toBeNull();
    const custom = normalizeSiteContent({ footer: { columns: [{ key: "more", title: "More", links: [{ key: "custom-a", label: "Blog", to: "https://blog.example.com/" }, { key: "custom-b", label: "Bad", to: "javascript:alert(1)" }] }] } });
    const labels = custom.footer.columns[0]!.links.map((l) => l.label);
    expect(labels).toContain("Blog");
    expect(labels).not.toContain("Bad");
  });
  it("accepts a social account only on that network's own website", () => {
    expect(safeSocial("instagram", "https://www.instagram.com/pullbidlive")?.platform).toBe("instagram");
    expect(safeSocial("instagram", "https://instagram.com.evil.example/pullbidlive")).toBeNull();
    expect(safeSocial("instagram", "https://tiktok.com/@pullbidlive")).toBeNull();
    expect(safeSocial("instagram", "https://instagram.com/")).toBeNull();
    expect(safeSocial("myspace", "https://myspace.com/x")).toBeNull();
    expect(normalizeSiteContent({ social: [{ platform: "x", url: "https://x.com/pullbidlive" }, { platform: "x", url: "https://x.com/other" }] }).social).toHaveLength(1);
  });
  it("accepts a logo only from this website's own storage", () => {
    const ok = "https://abc.supabase.co/storage/v1/object/public/store-banners/u/logo.png";
    expect(safeLogo(ok, "abc.supabase.co")).toBe(ok);
    expect(safeLogo(ok, "other.supabase.co")).toBeNull();
    expect(safeLogo("https://evil.example/logo.png")).toBeNull();
    expect(safeLogo("https://abc.supabase.co/storage/v1/object/public/x/file.svg")).toBeNull();
  });
  it("shows an announcement only when it has text, and keeps a blank page from replacing the approved one", () => {
    expect(normalizeSiteContent({ announcement: { show: true, text: "  " } }).announcement.show).toBe(false);
    expect(normalizeSiteContent({ announcement: { show: true, text: "Grand opening soon", to: "/shop" } }).announcement).toEqual({ show: true, text: "Grand opening soon", to: "/shop" });
    expect(normalizeSiteContent({ pages: { "about-us": { title: "", body: "" } } }).pages["about-us"]).toEqual(DEFAULT_SITE_CONTENT.pages["about-us"]);
    expect(normalizeSiteContent({ pages: { "made-up": { title: "X", body: "Y" } } }).pages["made-up"]).toBeUndefined();
  });
  it("reads page text as paragraphs, headings, lists and highlighted lines", () => {
    expect(pageBlocks("One.\n\n- a\n- b\n\n## Head\n\n> Shine")).toEqual([{ kind: "p", text: "One." }, { kind: "list", items: ["a", "b"] }, { kind: "h", text: "Head" }, { kind: "quote", text: "Shine" }]);
    expect(pageBlocks("<script>alert(1)</script>")).toEqual([{ kind: "p", text: "<script>alert(1)</script>" }]);
  });
  it("updates the copyright year by itself", () => { expect(copyrightLine(DEFAULT_SITE_CONTENT.footer.copyright, 2027)).toBe("© 2027 PullBid Live. All rights reserved."); });
});
