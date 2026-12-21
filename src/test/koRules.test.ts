import { describe, expect, it } from "vitest";
import { koAcceptForShow, koAcceptSaved, preserveLiveChoices, koRequestState, rankKoSuggestions, searchKoHosts, withKoAccept, type KoLiveHost, koCreators, suggestedKoCreators, needsCreatorHandoff } from "@/lib/koRules";

const host = (over: Partial<KoLiveHost>): KoLiveHost => ({
  stream_id: "s", seller_id: "u", username: "name", avatar_url: null, title: "Show", category: "pokemon",
  viewers: 0, accepts_requests: false, is_private: false, ...over,
});

describe("K.O. saved choice", () => {
  it("is unknown until the host chooses, then stays as chosen", () => {
    expect(koAcceptSaved(null)).toBeNull();
    expect(koAcceptSaved({ other: 1 })).toBeNull();
    expect(koAcceptSaved(withKoAccept({}, true))).toBe(true);
    expect(koAcceptSaved(withKoAccept(withKoAccept({}, true), false))).toBe(false);
  });
  it("saving it keeps every other saved setting", () => {
    expect(withKoAccept({ live_participation: { announce: true } }, true)).toEqual({ live_participation: { announce: true }, ko_requests: { accept: true } });
  });
  it("a new show takes the saved choice; a host who never chose keeps the show as it is", () => {
    expect(koAcceptForShow(true, false)).toBe(true);
    expect(koAcceptForShow(false, true)).toBe(false);
    expect(koAcceptForShow(null, false)).toBe(false);
    expect(koAcceptForShow(null, true)).toBe(true);
  });
});

describe("K.O. suggested destinations", () => {
  const hosts = [
    host({ stream_id: "busy", seller_id: "a", username: "busy", category: "sports", viewers: 90 }),
    host({ stream_id: "same", seller_id: "b", username: "same", category: "pokemon", viewers: 5 }),
    host({ stream_id: "friend", seller_id: "c", username: "friend", category: "sports", viewers: 1 }),
    host({ stream_id: "mine", seller_id: "me", username: "me", viewers: 500 }),
    host({ stream_id: "private", seller_id: "d", username: "hidden", is_private: true, viewers: 400 }),
    host({ stream_id: "chosen", seller_id: "e", username: "chosen", viewers: 300 }),
  ];
  const ranked = rankKoSuggestions(hosts, { mySellerId: "me", followed: new Set(["c"]), category: "pokemon", chosen: new Set(["chosen"]) });
  it("puts hosts you follow first, then the same category, then the busiest shows", () => {
    expect(ranked.map((h) => [h.stream_id, h.reason])).toEqual([["friend", "following"], ["same", "category"], ["busy", "popular"]]);
  });
  it("never suggests your own show, a private show or one already picked", () => {
    expect(ranked.some((h) => ["mine", "private", "chosen"].includes(h.stream_id))).toBe(false);
  });
  it("search finds a host by name or show title", () => {
    expect(searchKoHosts(hosts, "@FRIEND", "me").map((h) => h.stream_id)).toEqual(["friend"]);
    expect(searchKoHosts([host({ stream_id: "t", title: "Vintage breaks" })], "vintage", "me")).toHaveLength(1);
    expect(searchKoHosts(hosts, "hidden", "me")).toEqual([]);
  });
});

describe("K.O. requests", () => {
  const target = { stream_id: "t", accepts_requests: true };
  it("any signed-in member can ask a host who accepts requests, once", () => {
    expect(koRequestState({ memberId: "not-streaming-member", target, pendingTo: new Set() })).toBe("can_request");
    expect(koRequestState({ memberId: "mine", target, pendingTo: new Set(["t"]) })).toBe("sent");
  });
  it("a guest cannot ask, and an opted-out host cannot be asked", () => {
    expect(koRequestState({ memberId: null, target, pendingTo: new Set() })).toBe("sign_in");
    expect(koRequestState({ memberId: "mine", target: { stream_id: "t", accepts_requests: false }, pendingTo: new Set() })).toBe("not_accepting");
  });
});

describe("K.O. and live privacy remain independent of alert editing", () => {
  it("keeps the latest accept and privacy choices when another tab edits alerts", () => {
    expect(preserveLiveChoices({ ko_requests: { accept: false }, live_participation: { announce: false }, chat: { sound: true } },
      { ko_requests: { accept: true }, live_participation: { announce: true }, chat: { sound: false } }))
      .toEqual({ ko_requests: { accept: true }, live_participation: { announce: true }, chat: { sound: true } });
  });
  it("does not re-create a removed independent choice from a stale screen", () => {
    expect(preserveLiveChoices({ ko_requests: { accept: true }, live_participation: { announce: true }, chat: { sound: false } }, {})).toEqual({ chat: { sound: false } });
  });
});

describe("offline K.O. destinations", () => {
  const offline = { id: "offline", username: "timmy013120", avatar_url: null };
  it("keeps a searchable member without a live room as a profile destination", () => {
    expect(koCreators([offline], [], "host")).toEqual([{ seller_id: "offline", username: "timmy013120", avatar_url: null, stream_id: null, title: null, viewers: null }]);
  });
  it("upgrades an offline member to the current public live room without duplicating them", () => {
    const list = koCreators([offline], [host({ seller_id: "offline", username: "timmy013120", stream_id: "new-room" })], "host");
    expect(list).toHaveLength(1); expect(list[0]?.stream_id).toBe("new-room");
  });
  it("does not expose a private room, the sending host, or nameless identities", () => {
    expect(koCreators([{ id: "host", username: "me", avatar_url: null }, { id: "empty", username: null, avatar_url: null }], [host({ is_private: true })], "host")).toEqual([]);
  });
  it("suggests followed creators even when offline and excludes selected creators", () => {
    const list = koCreators([offline], [host({ seller_id: "busy", stream_id: "busy-room", viewers: 99 })], "host");
    expect(suggestedKoCreators(list, new Set(["offline"]), new Set()).map((d) => d.seller_id)).toEqual(["offline", "busy"]);
    expect(suggestedKoCreators(list, new Set(["offline"]), new Set(["offline"])).map((d) => d.seller_id)).toEqual(["busy"]);
  });
});

it("an offline pick still uses canonical resolution and recipient notices after going live", () => {
  expect(needsCreatorHandoff([{ stream_id: "new-room", creator_handoff: true }])).toBe(true);
  expect(needsCreatorHandoff([{ stream_id: null }])).toBe(true);
  expect(needsCreatorHandoff([{ stream_id: "legacy-live" }])).toBe(false);
});
