import { describe, expect, it } from "vitest";
import { createComposerDraftStore, isEmptyPostDraft, memoryComposerDraftBackend, postDraftFields } from "./composerDrafts";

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
});
