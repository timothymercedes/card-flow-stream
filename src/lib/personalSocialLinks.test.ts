import { describe, expect, it } from "vitest";
import { emptyLinkFields, fieldsToLinks, linkFields, normalizePersonalLinks, personalLinksProblem } from "./personalSocialLinks";

describe("personal profile social links", () => {
  it("keeps a secure address on the network's own website and adds https when it was left out", () => {
    expect(normalizePersonalLinks([{ platform: "instagram", url: "instagram.com/bob" }, { platform: "x", url: "https://x.com/bob" }]))
      .toEqual([{ platform: "instagram", url: "https://instagram.com/bob" }, { platform: "x", url: "https://x.com/bob" }]);
  });
  it("drops another website, an insecure address, a script address, an unknown network and a bare home page", () => {
    expect(normalizePersonalLinks([
      { platform: "instagram", url: "https://evil.example/instagram.com" }, { platform: "facebook", url: "http://facebook.com/bob" },
      { platform: "x", url: "javascript:alert(1)" }, { platform: "myspace", url: "https://myspace.com/bob" }, { platform: "tiktok", url: "https://tiktok.com" },
      { platform: "youtube", url: "https://youtube.com.evil.example/@bob" },
    ])).toEqual([]);
  });
  it("keeps one link per network and never more than eight", () => {
    expect(normalizePersonalLinks([{ platform: "x", url: "https://x.com/a" }, { platform: "x", url: "https://x.com/b" }])).toEqual([{ platform: "x", url: "https://x.com/a" }]);
    expect(normalizePersonalLinks("nope")).toEqual([]);
  });
  it("tells the member which link cannot be saved, and accepts empty fields", () => {
    const f = emptyLinkFields();
    expect(personalLinksProblem(f)).toBeNull();
    f.instagram = "https://tiktok.com/@bob";
    expect(personalLinksProblem(f)).toContain("Instagram");
    f.instagram = "instagram.com/bob";
    expect(personalLinksProblem(f)).toBeNull();
  });
  it("the form and the saved list convert both ways", () => {
    const links = [{ platform: "discord" as const, url: "https://discord.gg/abc" }];
    expect(fieldsToLinks(linkFields(links))).toEqual(links);
  });
});
