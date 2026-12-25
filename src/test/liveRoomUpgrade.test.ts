import { describe, expect, it } from "vitest";
import { audienceHeightLimit, boxesOverlap, chatStripHeight, defaultChatMode, minVideoHeight, roomDevice, sideWidth, stackedRoom, videoInsets, SIDE_MAX, SIDE_MIN } from "@/lib/liveRoomLayout";
import { activityText, LEAVE_GRACE_MS, newActivityState, NOTICE_WINDOW_MS, stepActivity, type Member } from "@/lib/liveActivity";
import { allFeedsDown, cameraHelp, cameraProblem, cameraRows } from "@/lib/liveCameraManager";
import { clampInset, cropRect, mainArea, sanitizeView, SELLER_VIEW, zoomTransform } from "@/lib/liveCameraView";
import { broadcastReport, BROADCAST_DOWN_CONFIRM_MS } from "@/lib/broadcastHealth";
import { liveEstimatedTotalCents, liveShippingCents } from "@/lib/liveEstimate";
import { SHIPPING_PRESETS } from "@/lib/shippingPresets";
import { expireUnpaidWins } from "@/lib/unpaidWinExpiry.server";

const SCREENS: [string, number, number][] = [["iPhone", 390, 844], ["small Android", 360, 740], ["iPhone landscape", 844, 390], ["tablet portrait", 820, 1180], ["tablet landscape", 1180, 820], ["laptop", 1440, 900], ["desktop", 1920, 1080]];

describe("live room sections", () => {
  it.each(SCREENS)("%s: chat receives more space than Watchers", (_name, _w, h) => {
    const audience = audienceHeightLimit(h, true);
    const chat = h - 72 - audience;
    expect(chat).toBeGreaterThan(audience);
    expect(audienceHeightLimit(h, false)).toBe(h - 72);
  });
  it("names the screen from its size, and rotation changes only the layout", () => {
    expect(roomDevice(390, 844)).toBe("phone");
    expect(roomDevice(844, 390)).toBe("phone-landscape");
    expect(roomDevice(820, 1180)).toBe("tablet-portrait");
    expect(roomDevice(1180, 820)).toBe("tablet-landscape");
    expect(roomDevice(1440, 900)).toBe("desktop");
    expect(stackedRoom("tablet-portrait")).toBe(true);
    expect(stackedRoom("tablet-landscape")).toBe(false);
  });
  it("starts compact on phones and upright tablets", () => {
    expect(defaultChatMode("phone")).toBe("compact");
    expect(defaultChatMode("tablet-portrait")).toBe("compact");
    expect(defaultChatMode("tablet-landscape")).toBe("expanded");
    expect(defaultChatMode("desktop")).toBe("expanded");
  });
  it.each(SCREENS)("%s: video, chat and controls never share any area, for buyer and seller panels", (_name, w, h) => {
    const device = roomDevice(w, h), stacked = stackedRoom(device);
    for (const panelH of [200, 300, 380]) for (const mode of ["compact", "expanded", "hidden"] as const) {
      const strip = chatStripHeight({ mode, device, viewportH: h, panelH });
      const side = sideWidth({ mode, device, viewportW: w, preferred: 9999 });
      const v = videoInsets({ boxed: true, stacked, side, strip, panelH });
      const video = { x: v.left, y: v.top, w: w - v.left - v.right, h: h - v.top - v.bottom };
      const panel = { x: 0, y: h - panelH, w: w - side, h: panelH };
      const chat = stacked ? { x: 0, y: h - panelH - strip, w, h: strip } : { x: w - side, y: 0, w: side, h };
      expect(boxesOverlap(video, panel)).toBe(false);
      expect(boxesOverlap(video, chat)).toBe(false);
      expect(boxesOverlap(chat, panel)).toBe(false);
      if (stacked) expect(video.w).toBe(w);
      if (!stacked && mode !== "hidden") { expect(side).toBeGreaterThanOrEqual(240); expect(side).toBeLessThanOrEqual(SIDE_MAX); expect(video.w).toBeGreaterThanOrEqual(w * 0.55); }
    }
  });
  it("keeps the video the largest part on a phone and gives it more room than before", () => {
    const strip = chatStripHeight({ mode: "compact", device: "phone", viewportH: 844, panelH: 205 });
    const video = 844 - 205 - strip;
    expect(strip).toBeLessThanOrEqual(210);
    expect(video).toBeGreaterThan(400); // the buyer's video was about 315 px tall with the old 32% chat
    expect(video).toBeGreaterThan(strip);
    expect(chatStripHeight({ mode: "expanded", device: "phone", viewportH: 844, panelH: 205 })).toBeGreaterThan(strip);
    expect(chatStripHeight({ mode: "hidden", device: "phone", viewportH: 844, panelH: 205 })).toBe(0);
  });
  it("never lets the chat squeeze the video under its floor, even with a tall seller panel", () => {
    const strip = chatStripHeight({ mode: "expanded", device: "phone", viewportH: 740, panelH: 380 });
    expect(740 - 380 - strip).toBeGreaterThanOrEqual(Math.min(minVideoHeight("phone", 740), 740 - 380 - 96));
    expect(strip).toBeGreaterThanOrEqual(96);
  });
  it("lets the viewer resize the chat column within limits", () => {
    expect(sideWidth({ mode: "expanded", device: "desktop", viewportW: 1440, preferred: 100 })).toBe(SIDE_MIN);
    expect(sideWidth({ mode: "expanded", device: "desktop", viewportW: 1440, preferred: 400 })).toBe(400);
    expect(sideWidth({ mode: "compact", device: "desktop", viewportW: 1440, preferred: 400 })).toBe(SIDE_MIN);
    expect(sideWidth({ mode: "hidden", device: "desktop", viewportW: 1440 })).toBe(0);
    expect(sideWidth({ mode: "expanded", device: "phone", viewportW: 390 })).toBe(0);
  });
  it("full-screen video and Flex rooms keep the whole screen", () => {
    expect(videoInsets({ boxed: false, stacked: true, side: 300, strip: 200, panelH: 300 })).toEqual({ top: 0, left: 0, right: 0, bottom: 0 });
  });
});

describe("join and leave notices", () => {
  const m = (key: string, name = key): Member => ({ key, name });
  const run = (rosters: [number, Member[]][], self = "me") => {
    let state = newActivityState(); const out: string[] = [];
    for (const [at, roster] of rosters) { const r = stepActivity(state, roster, at, self); state = r.state; out.push(...r.notices.map((n) => n.text)); }
    return out;
  };
  it("says nothing about people who were already there", () => {
    expect(run([[0, [m("a", "JohnDoe"), m("b", "Jane")]], [10_000, [m("a", "JohnDoe"), m("b", "Jane")]]])).toEqual([]);
  });
  it("does not turn a privacy change into a departure", () => {
    expect(run([[0, [m("a", "JohnDoe")]], [1000, [{ ...m("a", "JohnDoe"), quiet: true }]], [60000, []]])).toEqual([]);
  });
  it("announces a name that loads after presence connects", () => {
    expect(run([[0, [m("a", "viewer")]], [NOTICE_WINDOW_MS, [m("a", "JohnDoe")]]])).toEqual(["JohnDoe joined live"]);
  });
  it("cancels a pending departure when that member is blocked", () => {
    let state = stepActivity(newActivityState(), [m("a", "JohnDoe")], 0, "me").state;
    state = stepActivity(state, [], 1000, "me").state;
    expect(stepActivity(state, [], 60000, "me", new Set(["a"])).notices).toEqual([]);
  });
  it("announces a join and, after the grace time, a leave", () => {
    const t = NOTICE_WINDOW_MS;
    expect(run([[0, []], [t, [m("a", "JohnDoe")]], [2 * t, []], [2 * t + LEAVE_GRACE_MS + t, []]])).toEqual(["JohnDoe joined live", "JohnDoe left live"]);
  });
  it("stays silent for a refresh or a short reconnection", () => {
    const t = NOTICE_WINDOW_MS;
    expect(run([[0, [m("a", "JohnDoe")]], [t, []], [t + 5_000, [m("a", "JohnDoe")]], [t + LEAVE_GRACE_MS + 10_000, [m("a", "JohnDoe")]]])).toEqual([]);
  });
  it("provides one departure notice for Watchers when an existing viewer leaves", () => {
    expect(run([[0, [m("a", "JohnDoe")]], [1_000, []], [1_000 + LEAVE_GRACE_MS, []], [60_000, []]]))
      .toEqual(["JohnDoe left live"]);
  });
  it("counts one account once, whatever number of devices it has open", () => {
    const t = NOTICE_WINDOW_MS;
    expect(run([[0, []], [t, [m("a", "JohnDoe"), m("a", "JohnDoe")]], [2 * t, [m("a", "JohnDoe")]]])).toEqual(["JohnDoe joined live"]);
  });
  it("never announces guests, the viewer themself, quiet members or excluded members", () => {
    let state = newActivityState();
    state = stepActivity(state, [], 0, "me").state;
    const r = stepActivity(state, [m("guest-123", "x"), m("me", "Me"), { key: "q", name: "Quiet", quiet: true }, m("blocked", "Blocked"), m("ok", "Okay")], NOTICE_WINDOW_MS, "me", new Set(["blocked"]));
    expect(r.notices.map((n) => n.text)).toEqual(["Okay joined live"]);
  });
  it("groups a busy show into one line and limits how often lines appear", () => {
    const names = ["A1", "B2", "C3", "D4", "E5"].map((n) => m(n));
    let state = newActivityState();
    state = stepActivity(state, [], 0, "me").state;
    const quick = stepActivity(state, names.slice(0, 2), 1_000, "me"); state = quick.state;
    expect(quick.notices).toEqual([]); // inside the window: held back
    const later = stepActivity(state, names, NOTICE_WINDOW_MS, "me");
    expect(later.notices.map((n) => n.text)).toEqual(["A1, B2 and 3 others joined live"]);
    expect(activityText("leave", ["A", "B"])).toBe("A and B left live");
    expect(activityText("join", ["A", "B", "C"])).toBe("A, B and 1 other joined live");
  });
  it("says nothing when someone joins and leaves within one window", () => {
    let state = newActivityState();
    state = stepActivity(state, [], 0, "me").state;
    state = stepActivity(state, [m("a", "Flash")], NOTICE_WINDOW_MS / 4, "me").state;
    state = stepActivity(state, [], NOTICE_WINDOW_MS / 2, "me").state;
    expect(stepActivity(state, [], NOTICE_WINDOW_MS / 2 + LEAVE_GRACE_MS + NOTICE_WINDOW_MS, "me").notices).toEqual([]);
  });
});

describe("camera manager", () => {
  const cam = (id: string, hasVideo = true, extra = {}) => ({ id, kind: "camera" as const, label: `Camera ${id}`, deviceId: `d${id}`, visible: true, hasVideo, ...extra });
  const rows = (sources: ReturnType<typeof cam>[], lostIds: string[] = [], recoveringIds: string[] = [], paused = false) => cameraRows({ sources, devices: [{ deviceId: "d1", label: "USB Cam" }], lostIds, recoveringIds, paused });
  it("lists each camera with its device, state and actions", () => {
    const r = rows([cam("1"), cam("2", false)], ["2"], ["2"]);
    expect(r[0]).toMatchObject({ name: "Camera 1", device: "USB Cam", state: "live", canReconnect: false, canReplace: true, canRemove: true });
    expect(r[1]).toMatchObject({ state: "reconnecting", stateLabel: "Reconnecting…", canReconnect: true });
    expect(rows([cam("1", false)], ["1"])[0]?.state).toBe("disconnected");
  });
  it("one lost camera is not an outage; all lost cameras are; a deliberate pause is not", () => {
    expect(allFeedsDown(rows([cam("1"), cam("2", false)], ["2"]))).toBe(false);
    expect(allFeedsDown(rows([cam("1", false), cam("2", false)], ["1", "2"]))).toBe(true);
    expect(allFeedsDown(rows([cam("1")], [], [], true))).toBe(false);
    expect(allFeedsDown([])).toBe(false);
  });
  it("explains a camera that did not open without blaming another device", () => {
    expect(cameraProblem({ name: "NotReadableError" })).toBe("busy");
    expect(cameraProblem({ name: "NotAllowedError" })).toBe("blocked");
    expect(cameraProblem({ name: "NotFoundError" })).toBe("not_found");
    const help = cameraHelp("busy");
    expect(help.steps.join(" ")).toMatch(/OBS/);
    expect(help.steps.join(" ")).toMatch(/Reconnect/);
    expect(`${help.title} ${help.steps.join(" ")}`).not.toMatch(/another device/i);
  });
  it("pauses new bids only after every feed has been gone for the confirm time", () => {
    const base = { isHost: true, showLive: true, sellsItems: true, externalEncoder: false, browserBroadcast: true, publishState: "live" as const, reconnectingForMs: 0 };
    expect(broadcastReport(base)).toBe("up");
    expect(broadcastReport({ ...base, noPicture: true, noPictureForMs: 2_000 })).toBeNull();
    expect(broadcastReport({ ...base, noPicture: true, noPictureForMs: BROADCAST_DOWN_CONFIRM_MS })).toBe("down");
    expect(broadcastReport({ ...base, noPicture: false, noPictureForMs: 99_999 })).toBe("up");
    expect(broadcastReport({ ...base, isHost: false, noPicture: true, noPictureForMs: 99_999 })).toBeNull(); // a viewer or companion never reports
  });
});

describe("a buyer's own view", () => {
  const tiles = [{ key: "cam-11111111" }, { key: "cam-22222222" }];
  it("falls back one step when the seller removes a camera", () => {
    const split = { ...SELLER_VIEW, mode: "split" as const, main: "cam-11111111", second: "cam-22222222", pinned: true, zoom: 2 };
    expect(sanitizeView(split, tiles)).toMatchObject({ mode: "split", main: "cam-11111111", second: "cam-22222222", pinned: true, zoom: 2 });
    expect(sanitizeView(split, [tiles[0]!])).toMatchObject({ mode: "single", main: "cam-11111111", second: null });
    expect(sanitizeView(split, [tiles[1]!])).toMatchObject({ mode: "seller", main: null, zoom: 2 });
    expect(sanitizeView(split, [])).toMatchObject({ mode: "seller", main: null });
  });
  it("rejects anything unexpected in a saved view", () => {
    expect(sanitizeView({ mode: "weird", main: "cam-11111111", zoom: 99 }, tiles)).toMatchObject({ mode: "seller", zoom: 4 });
    expect(sanitizeView(null, tiles)).toEqual(SELLER_VIEW);
    expect(sanitizeView({ mode: "pip", main: "cam-11111111", second: "cam-11111111" }, tiles)).toMatchObject({ mode: "pip", second: "cam-22222222" });
  });
  it("keeps zoom and the small window inside the video area", () => {
    const area = { w: 800, h: 450 };
    const z = zoomTransform(area, 2, 9999, -9999);
    expect(z.x).toBe(0); expect(z.y).toBe(-450); // the enlarged picture still covers the whole area
    expect(z.x + area.w * z.scale).toBeGreaterThanOrEqual(area.w);
    expect(zoomTransform(area, 1, 50, 50)).toMatchObject({ scale: 1, x: 0, y: 0 });
    const inset = clampInset({ x: 5, y: 5, w: 3 }, area);
    expect(inset.w).toBe(0.6); expect(inset.x + inset.w).toBeLessThanOrEqual(1); expect(inset.y).toBeLessThanOrEqual(1);
    expect(clampInset({ x: -1, y: -1, w: 0.01 }, area)).toMatchObject({ x: 0, y: 0, w: 0.2 });
    expect(mainArea(area, "split")).toEqual({ w: 400, h: 450 });
    expect(cropRect({ w: 1280, h: 720 }, { x: 0.5, y: 0, w: 0.5, h: 1 })).toEqual({ sx: 640, sy: 0, sw: 640, sh: 720 });
  });
});

describe("live shipping shown to buyers", () => {
  it("shows the card rule the server charges, never the old $0.78", () => {
    expect(liveShippingCents({ showCents: 78, category: "pokemon", title: "Charizard Holo 4/102", bidCents: 1200 })).toBe(80);
    expect(SHIPPING_PRESETS.stamp.flatPriceUsd).toBe(0.8);
    expect(liveShippingCents({ showCents: 78, category: "pokemon", title: "Charizard Holo 4/102", bidCents: 2500 })).toBeGreaterThan(80); // $20 and over ships tracked
  });
  it("keeps the show's shipping for a buyer outside the US, as the server does", () => {
    expect(liveShippingCents({ showCents: 78, category: "pokemon", title: "Charizard Holo 4/102", bidCents: 1200, domestic: false })).toBe(78);
  });
  it("uses the seller's show shipping for everything that is not a raw single card", () => {
    expect(liveShippingCents({ showCents: 650, category: "pokemon", title: "Sealed booster box", bidCents: 1200 })).toBe(650);
    expect(liveShippingCents({ showCents: 900, category: "sneakers", title: "Jordan 1", bidCents: 1200 })).toBe(900);
  });
  it("the estimated total is the sum of its parts", () => {
    const shippingCents = liveShippingCents({ showCents: 78, category: "pokemon", title: "Charizard Holo 4/102", bidCents: 1200 });
    expect(liveEstimatedTotalCents({ bidCents: 1200, shippingCents, fallbackProcessingCents: 35 })).toBe(1200 + 80 + 35);
    expect(liveEstimatedTotalCents({ bidCents: 1200, shippingCents, fallbackProcessingCents: 35, preview: { buyerTotal: 1235, shippingCents: 80, taxCents: 114 } })).toBe(1235 + 80 + 114);
  });
});

describe("unpaid win expiry (review findings 1, 2 and 5)", () => {
  const ENDED = "2026-12-19T00:00:00Z", NOW = Date.parse("2026-12-19T03:45:00Z");
  const order = (id: string, extra: Record<string, unknown> = {}) => ({ id, buyer_id: "b1", seller_id: "a1", stream_id: "s1", title: "Charizard", status: "pending", payment_status: "awaiting_payment", stripe_payment_intent_id: null, ...extra });
  function fakeDb(orders: ReturnType<typeof order>[], rpc?: (name: string, args: Record<string, unknown>) => { data: unknown; error: unknown }) {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const chain = (rows: unknown[]) => { const q: Record<string, unknown> = { data: rows, error: null }; for (const m of ["select", "not", "in", "order", "limit", "eq"]) q[m] = () => q; return q; };
    const db: Record<string, unknown> = { from: (table: string) => chain(table === "orders" ? orders : [{ id: "s1", ended_at: ENDED, title: "Show" }]) };
    if (rpc) db["rpc"] = async (name: string, args: Record<string, unknown>) => { calls.push({ name, args }); return rpc(name, args); };
    return { db: db as never, calls };
  }
  const installed = (name: string, args: Record<string, unknown>) => (args["_provider_clear"] === true ? { data: { ok: true, item_returned: true }, error: null } : { data: { ok: false, why: "provider_unconfirmed" }, error: null });
  const on = { UNPAID_WIN_EXPIRY_RELEASED: "true" };

  it("does nothing while the Owner's switch is off", async () => {
    const { db, calls } = fakeDb([order("o1")], installed);
    const r = await expireUnpaidWins(db, { env: {}, nowMs: NOW, close: async () => ({ ok: true }) });
    expect(r).toMatchObject({ enabled: false, checked: 0, expired: 0 });
    expect(calls).toEqual([]);
  });
  it("closes nothing while the database recovery step is not installed", async () => {
    const { db } = fakeDb([order("o1")], () => ({ data: null, error: { code: "PGRST202" } }));
    const r = await expireUnpaidWins(db, { env: on, nowMs: NOW, close: async () => ({ ok: true }) });
    expect(r).toMatchObject({ installed: false, expired: 0, skipped: [{ orderId: "o1", why: "atomic_recovery_not_installed" }] });
  });
  it("closes nothing without a card-processor check, or when that check is not clear", async () => {
    const a = fakeDb([order("o1")], installed);
    expect(await expireUnpaidWins(a.db, { env: on, nowMs: NOW })).toMatchObject({ installed: true, expired: 0, skipped: [{ orderId: "o1", why: "provider_check_not_configured" }] });
    expect(a.calls.every((c) => c.args["_provider_clear"] === false)).toBe(true);
    const b = fakeDb([order("o1")], installed);
    expect(await expireUnpaidWins(b.db, { env: on, nowMs: NOW, close: async () => ({ ok: false, code: "payment_processing" }) })).toMatchObject({ expired: 0, skipped: [{ orderId: "o1", why: "payment_processing" }] });
    expect(b.calls.some((c) => c.args["_provider_clear"] === true)).toBe(false);
  });
  it("hands the whole closing to the one database step and reports what it answered", async () => {
    const { db, calls } = fakeDb([order("o1"), order("o2")], (name, args) => args["_provider_clear"] !== true ? { data: { ok: false, why: "provider_unconfirmed" }, error: null } : args["_order_id"] === "o1" ? { data: { ok: true, item_returned: true }, error: null } : { data: { ok: false, why: "payment_in_progress" }, error: null });
    const r = await expireUnpaidWins(db, { env: on, nowMs: NOW, close: async () => ({ ok: true }) });
    expect(r).toMatchObject({ checked: 2, expired: 1, itemsReturned: 1, skipped: [{ orderId: "o2", why: "payment_in_progress" }] });
    expect(calls.filter((c) => c.args["_provider_clear"] === true).map((c) => c.args["_order_id"])).toEqual(["o1", "o2"]);
  });
  it("expires an unpaid win without an after-show grace period", async () => {
    const { db } = fakeDb([order("o1")], installed);
    const r = await expireUnpaidWins(db, { env: on, nowMs: Date.parse("2026-12-19T02:20:00Z"), close: async () => ({ ok: true }) });
    expect(r).toMatchObject({ checked: 1, kept: 0, expired: 1 });
  });
});
