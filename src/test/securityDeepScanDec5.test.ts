import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ownStoragePhotoRef } from "@/lib/listingScreening";

const BASE = "https://proj.supabase.co";
const read = (p: string) => readFileSync(p, "utf8");

describe("listing photo screening never opens a seller-chosen address", () => {
  it("accepts only photos kept in our own photo storage", () => {
    expect(ownStoragePhotoRef(`${BASE}/storage/v1/object/public/listing-images/u1/a%20b.jpg`, BASE)).toEqual({ bucket: "listing-images", key: "u1/a b.jpg" });
    expect(ownStoragePhotoRef(`${BASE}/storage/v1/object/public/vault-images/u1/x.png`, BASE)).toEqual({ bucket: "vault-images", key: "u1/x.png" });
  });
  it.each([
    "https://169.254.169.254/latest/meta-data/",
    "https://localhost/storage/v1/object/public/listing-images/a.jpg",
    "https://proj.supabase.co.evil.com/storage/v1/object/public/listing-images/a.jpg",
    "https://evil.com@proj.supabase.co/storage/v1/object/public/listing-images/a.jpg",
    "https://proj.supabase.co:8443/storage/v1/object/public/listing-images/a.jpg",
    "http://proj.supabase.co/storage/v1/object/public/listing-images/a.jpg",
    "https://proj.supabase.co/storage/v1/object/public/id-documents/a.jpg",
    "https://proj.supabase.co/storage/v1/object/sign/listing-images/a.jpg",
    "https://proj.supabase.co/storage/v1/object/public/listing-images/%2e%2e/id-documents/a.jpg",
    "https://proj.supabase.co/storage/v1/object/public/listing-images/a%2Fb.jpg",
    "https://proj.supabase.co/rest/v1/profiles",
    "https://images.example.com/card.jpg",
    "not a url",
  ])("refuses %s", (u) => expect(ownStoragePhotoRef(u, BASE)).toBeNull());
  it("refuses when the storage address is unknown or the value is not text", () => {
    expect(ownStoragePhotoRef(`${BASE}/storage/v1/object/public/listing-images/a.jpg`, undefined)).toBeNull();
    expect(ownStoragePhotoRef(null, BASE)).toBeNull();
  });
  it("the screening has no direct web fetch", () => {
    const src = read("src/lib/trustAppeals.server.ts");
    expect(src).not.toMatch(/\bfetch\(/);
    expect(src).toContain("ownStoragePhotoRef(listing.image_url");
  });
});

describe("member catalog lookups are tied to the member's own cards", () => {
  it("price history takes only a Vault card id and reads that card with the member's access", () => {
    const src = read("src/lib/catalogReads.functions.ts");
    const fn = src.slice(src.indexOf("export const getCardPriceHistory"));
    expect(fn).toContain("z.object({ vaultCardId: z.string().uuid() })");
    expect(fn).not.toMatch(/data\.(keys|name|tcgSet|tcgNumber)/);
    expect(fn.indexOf("context.supabase")).toBeGreaterThan(-1);
    expect(fn.indexOf("context.supabase")).toBeLessThan(fn.indexOf("supabaseAdmin"));
    expect(fn).toContain("if (!card) return empty;");
  });
  it("collection books use a catalog entry only when its name matches the member's card", () => {
    const src = read("src/lib/collection.functions.ts");
    expect(src).toContain("filter(isUuid)");
    expect(src).toContain("sameName(linked.name, c.name) ? linked : null");
  });
});

describe("case evidence is delivered without a shareable link", () => {
  it("checks staff access on every request and issues no signed link", () => {
    const src = read("src/lib/moderation.functions.ts");
    expect(src).not.toContain("createSignedUrl");
    const fn = src.slice(src.indexOf("export const getEvidenceFileFn"));
    expect(fn.indexOf("assertAdmin(context.userId)")).toBeLessThan(fn.indexOf(".download("));
    expect(fn).toContain("evidenceId: z.string().uuid()");
  });
});
