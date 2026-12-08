import { describe, expect, it } from "vitest";
import * as engine from "./reelPublish.server";
import { beginReel, cancelReel, deleteReel, finishReel, identityUsername, type ReelPorts } from "./reelPublish.server";
import { reelFinishInput, reelObjectPath, reelPosterPath, type ReelFinishInput } from "./reelCreator";

const USER = "11111111-1111-4111-8111-111111111111", ID = "7f1f2c0e-6c1e-4d9b-9a53-0d3d9d2b8a11";
const MP4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const input = (over: Partial<ReelFinishInput> = {}): ReelFinishInput => ({ caption: "First pull of the day", hashtags: ["pulls"], categories: ["comedy"], rating: "pg13", audience: "public", allow_comments: true, draft_id: ID, extension: "mp4", poster: null, ...over });

/** A member's own records and stored files, as the server sees them. */
function world(over: Partial<ReelPorts> = {}) {
  const posts = new Map<string, { caption: string; audience: string }>(), media = new Map<string, { id: string; object_path: string }>(), files = new Map<string, { size: number; head: Uint8Array }>();
  const log: string[] = [];
  const ports: ReelPorts = {
    async ensureIdentity() { return true; },
    async stored(path) { return files.get(path) ?? null; },
    async findPost(id) { const p = posts.get(id); return p ? { audience: p.audience } : null; },
    async insertPost(row) { if (posts.has(row.id)) return false; posts.set(row.id, { caption: row.caption, audience: "only_me" }); log.push("post"); return true; },
    async findMedia(postId) { return media.get(postId) ?? null; },
    async insertMedia(row) { const m = { id: `media-${row.post_id}`, object_path: row.object_path }; media.set(row.post_id, m); log.push("media"); return m; },
    async setAudience(id, audience) { const p = posts.get(id); if (!p) return false; p.audience = audience; log.push(`audience:${audience}`); return true; },
    async deletePost(id) { posts.delete(id); media.delete(id); log.push("post-deleted"); return true; },
    async removeObjects(paths) { for (const p of paths) if (files.delete(p)) log.push(`file-removed:${p}`); return true; },
    async checkPoster() { return { refused: null }; },
    async storePoster(path) { files.set(path, { size: 1000, head: new Uint8Array([0xff, 0xd8]) }); log.push(`poster:${path}`); return true; },
    ...over,
  };
  return { ports, posts, media, files, log, upload: (i: ReelFinishInput, file = { size: 5_000_000, head: MP4 }) => files.set(reelObjectPath(USER, i), file) };
}

describe("Publishing a Reel", () => {
  it("has no approval step: an ordinary member's Reel is published as soon as its video is stored", async () => {
    // Owner policy (Dec 7 2026): no closed switch and no management approval may exist in the publishing engine.
    expect(Object.keys(engine).filter((k) => /closed|approv|open|pending/i.test(k))).toEqual([]);
    const w = world(); w.upload(input());
    expect(await beginReel(w.ports, USER, input())).toEqual({ ok: true, object_path: `${USER}/reel-pg13-${ID}.mp4` });
    expect(await finishReel(w.ports, USER, input())).toEqual({ ok: true, post_id: ID, media_id: `media-${ID}` });
    expect(w.posts.get(ID)).toEqual({ caption: "First pull of the day\n#comedy #pulls", audience: "public" });
    // Private until the video is attached, then shown to the chosen audience.
    expect(w.log).toEqual(["post", "media", "audience:public"]);
  });
  it("requires a PG-13 or R rating", () => {
    expect(reelFinishInput.safeParse(input()).success).toBe(true);
    expect(reelFinishInput.safeParse({ ...input(), rating: undefined }).success).toBe(false);
    expect(reelFinishInput.safeParse({ ...input(), rating: "nc17" }).success).toBe(false);
  });
  it("never publishes a Reel whose video did not finish uploading", async () => {
    const w = world();
    const res = await finishReel(w.ports, USER, input());
    expect(res).toMatchObject({ ok: false, retry: false });
    expect(w.posts.size).toBe(0); expect(w.media.size).toBe(0);
  });
  it("refuses and removes a file that is not a video, or is over 20 MB", async () => {
    const w = world(); w.upload(input(), { size: 900, head: new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0, 0, 0, 0, 0, 0]) });
    expect(await finishReel(w.ports, USER, input())).toMatchObject({ ok: false, retry: false, reason: expect.stringMatching(/not a video/) });
    expect(w.files.size).toBe(0); expect(w.posts.size).toBe(0);
    w.upload(input(), { size: 20 * 1024 * 1024 + 1, head: MP4 });
    expect(await finishReel(w.ports, USER, input())).toMatchObject({ ok: false, reason: expect.stringMatching(/20 MB/) });
    expect(w.files.size).toBe(0); expect(w.posts.size).toBe(0);
  });
  it("applies the automatic content check: a refused preview frame stops the Reel and removes the upload", async () => {
    const w = world({ async checkPoster() { return { refused: "nudity is not allowed" }; } }); w.upload(input());
    expect(await finishReel(w.ports, USER, input({ poster: "data:image/jpeg;base64,AAAA" }))).toEqual({ ok: false, retry: false, reason: "This video can't be published: nudity is not allowed." });
    expect(w.posts.size).toBe(0); expect(w.files.size).toBe(0);
  });
  it("posts once however often publishing is repeated", async () => {
    const w = world(); w.upload(input());
    await finishReel(w.ports, USER, input());
    expect(await finishReel(w.ports, USER, input())).toMatchObject({ ok: true, post_id: ID });
    expect(w.posts.size).toBe(1); expect(w.log.filter((l) => l === "post")).toHaveLength(1); expect(w.log.filter((l) => l === "media")).toHaveLength(1);
  });
  it("finishes a Reel that was interrupted after the post was saved, and leaves no post behind when the video cannot be attached", async () => {
    let fail = true;
    const w = world(); const insert = w.ports.insertMedia;
    w.ports.insertMedia = async (row) => (fail ? null : insert(row));
    w.upload(input());
    expect(await finishReel(w.ports, USER, input())).toMatchObject({ ok: false, retry: true });
    expect(w.posts.size).toBe(0);
    fail = false;
    expect(await finishReel(w.ports, USER, input())).toMatchObject({ ok: true });
    expect(w.posts.get(ID)?.audience).toBe("public");
  });
  it("does not widen a published Reel's audience when an old upload is repeated", async () => {
    const w = world(); w.upload(input({ audience: "followers" }));
    await finishReel(w.ports, USER, input({ audience: "followers" }));
    await finishReel(w.ports, USER, input({ audience: "public" }));
    expect(w.posts.get(ID)?.audience).toBe("followers");
  });
  it("cancelling removes an unfinished upload but never a published Reel", async () => {
    const w = world(); w.upload(input({ rating: "r" }));
    expect(await cancelReel(w.ports, USER, ID)).toEqual({ ok: true });
    expect(w.files.size).toBe(0);
    w.upload(input()); await finishReel(w.ports, USER, input());
    await cancelReel(w.ports, USER, ID);
    expect(w.files.size).toBe(1); expect(w.posts.size).toBe(1);
  });
  it("deleting a Reel removes its video and then its post", async () => {
    const w = world(); w.upload(input()); await finishReel(w.ports, USER, input());
    expect(await deleteReel(w.ports, ID)).toEqual({ ok: true });
    expect(w.files.size).toBe(0); expect(w.posts.size).toBe(0);
    expect(w.log.slice(-2)).toEqual([`file-removed:${USER}/reel-pg13-${ID}.mp4`, "post-deleted"]);
    expect(await deleteReel(w.ports, ID)).toMatchObject({ ok: false });
  });
  it("does not start when the member's profile cannot be prepared", async () => {
    const w = world({ async ensureIdentity() { return false; } });
    expect(await beginReel(w.ports, USER, input())).toMatchObject({ ok: false });
  });
  it("builds a valid profile name for a member who has none yet", () => {
    expect(identityUsername("TheOnePieceShop", USER, 0)).toBe("theonepieceshop");
    expect(identityUsername("Al", USER, 0)).toBe("al_11111111");
    expect(identityUsername("TheOnePieceShop", USER, 1)).toBe("theonepieceshop_11111111");
    expect(identityUsername(null, USER, 0)).toMatch(/^[a-z0-9_.]{3,40}$/);
  });
  it("stores the checked preview picture beside the video, and a refused picture is never stored", async () => {
    const POSTER = "data:image/jpeg;base64,/9j/4AAQ";
    const w = world(); w.upload(input());
    expect((await finishReel(w.ports, USER, input({ poster: POSTER }))).ok).toBe(true);
    const picture = reelPosterPath(reelObjectPath(USER, input()));
    expect(picture).toMatch(/\.poster\.jpg$/);
    expect(w.files.has(picture!)).toBe(true);
    const refusedWorld = world({ async checkPoster() { return { refused: "nudity is not allowed" }; } }); refusedWorld.upload(input());
    await finishReel(refusedWorld.ports, USER, input({ poster: POSTER }));
    expect(refusedWorld.files.size).toBe(0);
  });
  it("a Reel still publishes when its picture cannot be saved, and deleting a Reel removes the picture too", async () => {
    const POSTER = "data:image/jpeg;base64,/9j/4AAQ";
    const failing = world({ async storePoster() { throw new Error("storage down"); } }); failing.upload(input());
    expect((await finishReel(failing.ports, USER, input({ poster: POSTER }))).ok).toBe(true);
    const w = world(); w.upload(input()); await finishReel(w.ports, USER, input({ poster: POSTER }));
    expect((await deleteReel(w.ports, ID)).ok).toBe(true);
    expect(w.files.size).toBe(0);
  });
  it("a picture path is only ever derived from a real Reel video path", () => {
    expect(reelPosterPath(`${USER}/avatar.jpg`)).toBeNull();
    expect(reelPosterPath(reelPosterPath(reelObjectPath(USER, input())))).toBeNull();
  });
});
