import { describe, expect, it } from "vitest";
import { merchandiseSourceIds, pbHubCaption } from "./pbHubActivity";

describe("PB Hub posts in the Community Feed", () => {
  it("looks up only merchandise posts, each listing once", () => {
    expect(merchandiseSourceIds([
      { activity_kind: "merchandise", activity_source_id: "b" },
      { activity_kind: "merchandise", activity_source_id: "a" },
      { activity_kind: "merchandise", activity_source_id: "b" },
      { activity_kind: "vault_item", activity_source_id: "c" },
      { activity_kind: null, activity_source_id: null },
    ])).toEqual(["a", "b"]);
  });
  it("names PB Hub in the sentence and leaves other captions alone", () => {
    expect(pbHubCaption("New public merchandise: Booster box")).toBe("New in PB Hub: Booster box");
    expect(pbHubCaption("A show was scheduled: Friday")).toBe("A show was scheduled: Friday");
  });
});
