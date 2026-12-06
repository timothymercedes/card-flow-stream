import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StoryRing } from "@/components/StoryRing";

describe("Story ring", () => {
  it("draws one segment per story and no number", () => {
    const html = renderToStaticMarkup(createElement(StoryRing, { seen: [true, false, false] }));
    expect(html.match(/<circle/g)).toHaveLength(3);
    expect(html.match(/data-seen="true"/g)).toHaveLength(1);
    expect(html).not.toMatch(/>\s*3\s*</);
  });
  it("draws a single unbroken ring for one story", () => {
    const html = renderToStaticMarkup(createElement(StoryRing, { seen: [false] }));
    expect(html.match(/<circle/g)).toHaveLength(1);
  });
});
