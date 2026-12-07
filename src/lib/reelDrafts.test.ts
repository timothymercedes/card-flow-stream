import { describe, expect, it } from "vitest";
import { MAX_REEL_DRAFTS, createReelDraftStore, isEmptyReelDraft, memoryReelDraftBackend, newReelDraft } from "./reelDrafts";

function setup() {
  let clock = 1000, changes = 0;
  const store = createReelDraftStore(memoryReelDraftBackend(), () => ++clock, () => { changes++; });
  return { store, changes: () => changes };
}
const video = () => new Blob(["video-bytes"], { type: "video/mp4" });

describe("Reel drafts on this device", () => {
  it("brings back the video and every setting after the page is closed", async () => {
    const { store } = setup();
    const draft = { ...newReelDraft("alice", "d1", 1), caption: "Pulls", tags: "#pulls", categories: ["comedy"], rating: "r" as const, audience: "followers" as const, comments: false, step: 2, video: video(), videoName: "clip.mp4", seconds: 12 };
    await store.save("alice", draft);
    const back = await store.get("alice", "d1");
    expect(back).toMatchObject({ caption: "Pulls", tags: "#pulls", categories: ["comedy"], rating: "r", audience: "followers", comments: false, step: 2, videoName: "clip.mp4", seconds: 12 });
    expect(back?.video?.size).toBe(11);
  });
  it("keeps drafts private to the member who made them", async () => {
    const { store } = setup();
    await store.save("alice", { ...newReelDraft("alice", "d1", 1), caption: "Private" });
    expect(await store.list("bob")).toEqual([]);
    expect(await store.get("bob", "d1")).toBeNull();
    expect(await store.remove("bob", "d1")).toBe(false);
    await expect(store.save("bob", { ...newReelDraft("alice", "d1", 1), caption: "Taken over" })).rejects.toThrow(/another account/);
    expect((await store.get("alice", "d1"))?.caption).toBe("Private");
  });
  it("saving the same Reel again never makes a second draft", async () => {
    const { store } = setup();
    const d = newReelDraft("alice", "d1", 1);
    await store.save("alice", { ...d, caption: "One" });
    await store.save("alice", { ...d, caption: "Two" });
    const list = await store.list("alice");
    expect(list).toHaveLength(1); expect(list[0]?.caption).toBe("Two");
  });
  it("lists the most recently saved draft first and records when each was saved", async () => {
    const { store } = setup();
    await store.save("alice", { ...newReelDraft("alice", "old", 1), caption: "Old" });
    const newer = await store.save("alice", { ...newReelDraft("alice", "new", 1), caption: "New" });
    expect((await store.list("alice")).map((d) => d.id)).toEqual(["new", "old"]);
    expect(newer.updatedAt).toBeGreaterThan(1000);
  });
  it("deletes only the draft asked for, and tells the rest of the app", async () => {
    const { store, changes } = setup();
    await store.save("alice", { ...newReelDraft("alice", "a", 1), caption: "A" });
    await store.save("alice", { ...newReelDraft("alice", "b", 1), caption: "B" });
    expect(await store.remove("alice", "a")).toBe(true);
    expect((await store.list("alice")).map((d) => d.id)).toEqual(["b"]);
    expect(changes()).toBe(3);
  });
  it("refuses a draft beyond the limit with a clear reason, without touching existing drafts", async () => {
    const { store } = setup();
    for (let i = 0; i < MAX_REEL_DRAFTS; i++) await store.save("alice", { ...newReelDraft("alice", `d${i}`, 1), caption: "x" });
    await expect(store.save("alice", { ...newReelDraft("alice", "extra", 1), caption: "x" })).rejects.toThrow(/Delete one/);
    await store.save("alice", { ...newReelDraft("alice", "d0", 1), caption: "still editable" });
    expect(await store.list("alice")).toHaveLength(MAX_REEL_DRAFTS);
  });
  it("says so when the browser cannot keep drafts, instead of pretending to save", async () => {
    const store = createReelDraftStore(null);
    expect(store.available).toBe(false);
    await expect(store.save("alice", { ...newReelDraft("alice", "d1", 1), caption: "x" })).rejects.toThrow(/can't keep drafts/);
  });
  it("does not keep a Reel nobody started", () => {
    expect(isEmptyReelDraft(newReelDraft("alice", "d1", 1))).toBe(true);
    expect(isEmptyReelDraft({ ...newReelDraft("alice", "d1", 1), tags: "#a" })).toBe(false);
    expect(isEmptyReelDraft({ ...newReelDraft("alice", "d1", 1), video: video() })).toBe(false);
  });
});
