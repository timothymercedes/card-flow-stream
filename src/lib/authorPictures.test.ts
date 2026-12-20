import { describe, expect, it } from "vitest";
import { createAuthorPictureBatcher } from "./authorPictures";

describe("author pictures are asked for together", () => {
  it("makes one request for every author asked for in the same moment, once per name", async () => {
    const calls: string[][] = [];
    let run: (() => void) | null = null;
    const ask = createAuthorPictureBatcher(async (names) => { calls.push(names); return Object.fromEntries(names.map((n) => [n, { avatar_url: `${n}.jpg`, mediaId: null }])); }, (r) => { run = r; });
    const all = Promise.all([ask("me", "ann"), ask("me", "bob"), ask("me", "ann")]);
    run!();
    expect(await all).toEqual([{ avatar_url: "ann.jpg", mediaId: null }, { avatar_url: "bob.jpg", mediaId: null }, { avatar_url: "ann.jpg", mediaId: null }]);
    expect(calls).toEqual([["ann", "bob"]]);
  });
  it("never mixes two viewers into one request and gives an unknown author no picture", async () => {
    const calls: string[][] = [];
    const runs: (() => void)[] = [];
    const ask = createAuthorPictureBatcher(async (names) => { calls.push(names); return {}; }, (r) => { runs.push(r); });
    const all = Promise.all([ask("me", "ann"), ask("guest", "ann")]);
    for (const r of runs) r();
    expect(await all).toEqual([{ avatar_url: null, mediaId: null }, { avatar_url: null, mediaId: null }]);
    expect(calls).toEqual([["ann"], ["ann"]]);
  });
  it("passes a failed request on to everyone waiting, so nothing is remembered as 'no picture'", async () => {
    let run: (() => void) | null = null;
    const ask = createAuthorPictureBatcher(async () => { throw new Error("offline"); }, (r) => { run = r; });
    const one = ask("me", "ann");
    run!();
    await expect(one).rejects.toThrow("offline");
  });
});
