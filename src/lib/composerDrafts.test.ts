import { describe, expect, it } from "vitest";
import { createComposerDraftStore, isEmptyListingDraft, isEmptyPostDraft, isEmptyVaultDraft, vaultDraftFields, listingDraftFields, memoryComposerDraftBackend, postDraftFields } from "./composerDrafts";

const a = "user-a", b = "user-b";
const file = { name: "p.jpg", type: "image/jpeg", blob: new Blob(["x"], { type: "image/jpeg" }) };

describe("composer drafts", () => {
  it("keeps one draft per composer per account and replaces it on every save", async () => {
    let t = 100; let changes = 0;
    const store = createComposerDraftStore(memoryComposerDraftBackend(), () => t++, () => { changes++; });
    await store.save(a, "post", { caption: "first" }, []);
    await store.save(a, "post", { caption: "second" }, [file]);
    const list = await store.list(a);
    expect(list).toHaveLength(1);
    expect(list[0]?.fields).toEqual({ caption: "second" });
    expect(list[0]?.files).toHaveLength(1);
    expect(changes).toBe(2);
  });
  it("never shows or removes another account's draft on the same device", async () => {
    const store = createComposerDraftStore(memoryComposerDraftBackend());
    await store.save(a, "post", { caption: "mine" }, []);
    expect(await store.get(b, "post")).toBeNull();
    expect(await store.list(b)).toEqual([]);
    expect(await store.remove(b, "post")).toBe(false);
    expect((await store.get(a, "post"))?.fields).toEqual({ caption: "mine" });
  });
  it("removes the draft once it is posted or discarded", async () => {
    const store = createComposerDraftStore(memoryComposerDraftBackend());
    await store.save(a, "post", { caption: "x" }, []);
    expect(await store.remove(a, "post")).toBe(true);
    expect(await store.get(a, "post")).toBeNull();
    expect(await store.remove(a, "post")).toBe(false);
  });
  it("says so instead of pretending when the browser cannot keep drafts", async () => {
    const store = createComposerDraftStore(null);
    expect(store.available).toBe(false);
    await expect(store.save(a, "post", { caption: "x" }, [])).rejects.toThrow("This browser can't keep drafts");
    expect(await store.list(a)).toEqual([]);
  });
  it("reads saved fields defensively and knows an empty draft", () => {
    expect(postDraftFields({ caption: "hi", allowComments: false })).toEqual({ caption: "hi", allowComments: false });
    expect(postDraftFields({ caption: 7 })).toEqual({ caption: "", allowComments: true });
    expect(isEmptyPostDraft("  ", [])).toBe(true);
    expect(isEmptyPostDraft("", [file])).toBe(false);
    expect(isEmptyPostDraft("word", [])).toBe(false);
  });
  it("keeps post and listing drafts apart for the same account", async () => {
    const store = createComposerDraftStore(memoryComposerDraftBackend());
    await store.save(a, "post", { caption: "p" }, []);
    await store.save(a, "listing", { title: "Camera" }, []);
    expect((await store.get(a, "post"))?.fields).toEqual({ caption: "p" });
    expect((await store.get(a, "listing"))?.fields).toEqual({ title: "Camera" });
    await store.remove(a, "listing");
    expect((await store.list(a)).map((d) => d.kind)).toEqual(["post"]);
  });
  it("restores only well-formed listing details", () => {
    const f = listingDraftFields({ title: "Camera", buyNowPrice: "25", stock: 3, enableAuction: true, enableOffers: "yes", dims: { l: "1", w: "2", h: "3" }, photos: ["https://x.example/a.jpg", "javascript:alert(1)", 7], productDetails: { brand: "Canon" }, other: "ignored" });
    expect(f.text).toEqual({ title: "Camera", buyNowPrice: "25" });
    expect(f.flags).toEqual({ enableAuction: true });
    expect(f.dims).toEqual({ l: "1", w: "2", h: "3" });
    expect(f.photos).toEqual(["https://x.example/a.jpg"]);
    expect(f.productDetails).toEqual({ brand: "Canon" });
    expect(listingDraftFields({ dims: { l: 1 }, productDetails: [1] })).toEqual({ text: {}, flags: {}, dims: null, photos: [], productDetails: null });
  });
  it("knows an empty listing draft", () => {
    const empty = { title: " ", desc: "", photos: [], buyNowPrice: "", auctionStart: "" };
    expect(isEmptyListingDraft(empty)).toBe(true);
    expect(isEmptyListingDraft({ ...empty, title: "Camera" })).toBe(false);
    expect(isEmptyListingDraft({ ...empty, photos: ["https://x.example/a.jpg"] })).toBe(false);
    expect(isEmptyListingDraft({ ...empty, auctionStart: "5" })).toBe(false);
  });
  it("restores only well-formed Vault entry details", () => {
    const f = vaultDraftFields({ name: "Dyson V15", value: "300", paid: 5, photo: "data:text/html;base64,AAAA", intents: ["keep", 3], category: "Electronics" });
    expect(f).toEqual({ name: "Dyson V15", category: "Electronics", condition: "", value: "300", paid: "", desc: "", photo: null, intents: ["keep"] });
    expect(vaultDraftFields({ photo: "data:image/jpeg;base64,AAAA" }).photo).toBe("data:image/jpeg;base64,AAAA");
    expect(isEmptyVaultDraft({ name: "", desc: " ", photo: null, value: "" })).toBe(true);
    expect(isEmptyVaultDraft({ name: "", desc: "", photo: null, value: "20" })).toBe(false);
  });
});
