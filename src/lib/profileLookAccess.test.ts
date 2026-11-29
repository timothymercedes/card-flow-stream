import { describe, expect, it } from "vitest";
import { publicStoreLogo } from "./profileLookAccess";

const base = { id: "u1", username: "shop", is_seller: true, seller_status: "approved", store_logo_url: "https://x.test/logo.jpg", profile_layout: "compact", profile_cover_position: 20 };

describe("visitor storefront look", () => {
  it("returns the logo for an approved public store", () => expect(publicStoreLogo(base)).toBe(base.store_logo_url));
  it("returns nothing for non-sellers, unapproved stores or missing profiles", () => {
    expect(publicStoreLogo({ ...base, is_seller: false })).toBeNull();
    expect(publicStoreLogo({ ...base, seller_status: "suspended" })).toBeNull();
    expect(publicStoreLogo(null)).toBeNull();
  });
  it("rejects non-https logo values", () => expect(publicStoreLogo({ ...base, store_logo_url: "javascript:alert(1)" })).toBeNull());
});
