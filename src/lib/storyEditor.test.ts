import { describe, expect, it } from "vitest";
import { addOverlay, duplicateOverlay, emptyHistory, extendPath, moveOverlay, pushRecent, redo, remember, reorderOverlay, setBackground, transformOverlay, undo } from "./storyEditor";
import { MAX_STORY_OVERLAYS, normalizeOverlays, storyBackground, type StoryOverlay } from "./stories";
import { storyPublishInput } from "./storyPublish";
import { fitWithin, withRetry } from "./storyUpload";

const sticker = (x = 50, y = 50): StoryOverlay => ({ kind: "sticker", value: "🔥", x, y, s: 1, r: 0 });
const me = "11111111-1111-1111-1111-111111111111";
const base = { path: `${me}/1-0.jpg`, caption: null, visibility: "public", mediaType: "image", sequenceId: null } as const;

describe("story studio editing rules", () => {
  it("places the same sticker repeatedly until the part is full", () => {
    let list: StoryOverlay[] = [];
    for (let i = 0; i < MAX_STORY_OVERLAYS + 5; i++) list = addOverlay(list, sticker(i, i));
    expect(list).toHaveLength(MAX_STORY_OVERLAYS);
  });
  it("undoes and redoes a change", () => {
    const first: StoryOverlay[] = [], second = [sticker()];
    const h = remember(emptyHistory<StoryOverlay[]>(), first);
    const back = undo(h, second)!;
    expect(back.value).toBe(first);
    expect(redo(back.history, back.value)!.value).toBe(second);
    expect(undo(emptyHistory<StoryOverlay[]>(), second)).toBeNull();
  });
  it("a new change clears redo", () => {
    const back = undo(remember(emptyHistory<StoryOverlay[]>(), []), [sticker()])!;
    expect(remember(back.history, back.value).future).toHaveLength(0);
  });
  it("keeps moved, resized and rotated elements inside allowed limits", () => {
    expect(moveOverlay([sticker()], 0, 140, -20)[0]).toMatchObject({ x: 100, y: 0 });
    expect(transformOverlay([sticker()], 0, 50, 30)[0]).toMatchObject({ s: 6, r: 30 });
    expect(transformOverlay([sticker()], 0, 0.01, 190)[0]).toMatchObject({ s: 0.3, r: -170 });
  });
  it("duplicates on top and reorders layers one step", () => {
    const d = duplicateOverlay([sticker(10, 10)], 0);
    expect(d.list).toHaveLength(2); expect(d.index).toBe(1); expect(d.list[1]).toMatchObject({ x: 16, y: 16 });
    const text: StoryOverlay = { kind: "text", value: "hi", x: 1, y: 1 };
    const r = reorderOverlay([sticker(), text], 0, 1);
    expect(r.index).toBe(1); expect(r.list[0]).toBe(text);
    expect(reorderOverlay([sticker()], 0, 1).index).toBe(0);
  });
  it("keeps one background and reads it back", () => {
    const list = setBackground(setBackground([sticker()], "#111111"), "#2dd4bf");
    expect(list.filter((o) => o.kind === "bg")).toHaveLength(1);
    expect(storyBackground(list)).toBe("#2dd4bf");
    expect(storyBackground([])).toBe("#000000");
  });
  it("builds a drawing path and ignores tiny moves", () => {
    const start = extendPath("", 50, 50);
    expect(start).toBe("M450 800");
    expect(extendPath(start, 50.1, 50.1)).toBe(start);
    expect(extendPath(start, 60, 50)).toBe("M450 800L540 800");
  });
  it("keeps recent stickers newest first without repeats", () => {
    expect(pushRecent(["🔥", "💎"], "💎")).toEqual(["💎", "🔥"]);
  });
});

describe("story overlays are validated on the way in and out", () => {
  it("accepts text styling, drawings and a background", () => {
    const parsed = storyPublishInput.parse({ ...base, overlays: [
      { kind: "text", value: "Pulled it!", x: 50, y: 20, s: 1.4, r: -12, c: "#2dd4bf", f: "fill" },
      { kind: "draw", value: "M450 800L540 800", x: 0, y: 0, c: "#ffffff", w: 12 },
      { kind: "bg", value: "#1e1b4b", x: 0, y: 0 },
    ] });
    expect(parsed.overlays).toHaveLength(3);
  });
  it("rejects long text, unsafe colours, non-path drawings and too many elements", () => {
    const bad = (o: unknown) => () => storyPublishInput.parse({ ...base, overlays: [o] });
    expect(bad({ kind: "text", value: "x".repeat(201), x: 1, y: 1 })).toThrow();
    expect(bad({ kind: "text", value: "x", x: 1, y: 1, c: "red; background:url(x)" })).toThrow();
    expect(bad({ kind: "draw", value: "<script>", x: 0, y: 0 })).toThrow();
    expect(bad({ kind: "bg", value: "url(x)", x: 0, y: 0 })).toThrow();
    expect(() => storyPublishInput.parse({ ...base, overlays: Array.from({ length: 41 }, () => sticker()) })).toThrow();
  });
  it("drops malformed saved overlays and keeps older ones working", () => {
    const out = normalizeOverlays([
      { kind: "sticker", value: "🔥", x: 20, y: 30 },
      { kind: "text", value: "old", x: 500, y: -4, c: "javascript:1" },
      { kind: "draw", value: "M1 1Zurl()" }, { kind: "video", value: "x" }, null, "x",
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ kind: "sticker", s: 1, r: 0 });
    expect(out[1]).toMatchObject({ x: 100, y: 0 }); expect(out[1]).not.toHaveProperty("c");
  });
});

describe("story upload helpers", () => {
  it("shrinks large photos and never enlarges small ones", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1920, height: 1440 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it("retries a dropped upload and stops on a final refusal", async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls++; if (calls < 3) throw new Error("net"); return "ok"; }, 3, 1)).resolves.toBe("ok");
    let fatalCalls = 0;
    await expect(withRetry(async () => { fatalCalls++; throw Object.assign(new Error("no"), { fatal: true }); }, 3, 1)).rejects.toThrow("no");
    expect(fatalCalls).toBe(1);
  });
});
