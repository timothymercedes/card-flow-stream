import { describe, expect, it } from "vitest";
import { cleanGifResults, gifIdFromMessage, gifMessage, gifMoving, gifStill, isGifId } from "./gifs";

describe("GIF messages", () => {
  it("recognises exactly one GIPHY GIF and nothing else", () => {
    expect(gifIdFromMessage(gifMessage("abc123XYZ"))).toBe("abc123XYZ");
    expect(gifIdFromMessage(` ${gifMessage("abc123XYZ")} `)).toBe("abc123XYZ");
    expect(gifIdFromMessage(`look ${gifMessage("abc123XYZ")}`)).toBeNull();
    expect(gifIdFromMessage("https://media.giphy.com.evil.example/media/abc123XYZ/giphy.gif")).toBeNull();
    expect(gifIdFromMessage("http://media.giphy.com/media/abc123XYZ/giphy.gif")).toBeNull();
    expect(gifIdFromMessage("https://media.giphy.com/media/../x/giphy.gif")).toBeNull();
    expect(gifIdFromMessage("https://example.com/a.gif")).toBeNull();
    expect(gifIdFromMessage(null)).toBeNull();
  });
  it("builds only GIPHY addresses from a checked id", () => {
    expect(isGifId("abc123")).toBe(true);
    expect(isGifId("a/b")).toBe(false);
    expect(isGifId("")).toBe(false);
    expect(gifMoving("abc123")).toBe("https://media.giphy.com/media/abc123/200.gif");
    expect(gifStill("abc123")).toBe("https://media.giphy.com/media/abc123/200_s.gif");
  });
  it("drops malformed or foreign search results", () => {
    const good = { id: "abc123", title: "Hi", images: { fixed_width_small: { url: "https://media2.giphy.com/media/abc123/100w.gif?cid=1" } } };
    expect(cleanGifResults([good, { id: "bad id", images: good.images }, { id: "abc124", images: { fixed_width_small: { url: "https://evil.example/x.gif" } } }, null, { id: "abc125" }]))
      .toEqual([{ id: "abc123", title: "Hi", preview: "https://media2.giphy.com/media/abc123/100w.gif?cid=1" }]);
    expect(cleanGifResults("nope")).toEqual([]);
    expect(cleanGifResults(Array.from({ length: 40 }, (_, i) => ({ ...good, id: `abc${1000 + i}` })))).toHaveLength(24);
  });
});
