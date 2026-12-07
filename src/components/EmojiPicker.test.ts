import { describe, expect, it } from "vitest";
import { insertAtCursor } from "./EmojiPicker";

describe("emoji insertion in comment boxes", () => {
  it("inserts at the cursor and moves the cursor after the emoji", () => expect(insertAtCursor("Nice card", "🔥", 4, 4)).toEqual({ text: "Nice🔥 card", caret: 6 }));
  it("replaces the selected text", () => expect(insertAtCursor("Nice card", "👍", 0, 4).text).toBe("👍 card"));
  it("appends when the box has no cursor yet", () => expect(insertAtCursor("Hi", "😀", null, null).text).toBe("Hi😀"));
  it("never grows a comment past its limit", () => expect(insertAtCursor("abc", "😀", 3, 3, 4)).toEqual({ text: "abc", caret: 3 }));
});
