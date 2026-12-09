import { describe, expect, it } from "vitest";
import { CHAT_STICKERS, isChatSticker } from "./chatStickers";
import { isEmojiOnly } from "./messaging";
import { GROUP_MESSAGE_MAX } from "./groupChat";

describe("chat stickers", () => {
  it("offers a tray with no repeats", () => {
    expect(CHAT_STICKERS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(CHAT_STICKERS).size).toBe(CHAT_STICKERS.length);
  });
  it("recognises exactly one sticker and nothing else", () => {
    expect(isChatSticker("🔥")).toBe(true);
    expect(isChatSticker(" 🏆 ")).toBe(true);
    expect(isChatSticker("🔥🔥")).toBe(false);
    expect(isChatSticker("hello 🔥")).toBe(false);
    expect(isChatSticker("")).toBe(false);
    expect(isChatSticker(null)).toBe(false);
  });
  it("every sticker fits a message and is shown large like an emoji-only message", () => {
    for (const s of CHAT_STICKERS) {
      expect(s.length).toBeLessThanOrEqual(GROUP_MESSAGE_MAX);
      expect(isEmojiOnly(s)).toBe(true);
    }
  });
});
