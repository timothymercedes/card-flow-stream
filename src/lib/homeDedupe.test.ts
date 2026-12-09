import { describe, expect, it } from "vitest";
import { listingKeys, pickUnique, takenBefore } from "./homeDedupe";

const l = (id: string, seller = "s1", title = id) => ({ id, seller_id: seller, title, image_url: null });

describe("homepage content distribution", () => {
  it("skips what an earlier section already shows while enough other items exist", () => {
    const items = ["a", "b", "c", "d", "e", "f"].map((id) => l(id));
    const taken = new Set(["listing:a", "listing:b"]);
    expect(pickUnique(items, listingKeys, taken, 10).map((i) => i.id)).toEqual(["c", "d", "e", "f"]);
  });
  it("repeats only to keep a short section from looking empty, and never inside one section", () => {
    const items = [l("a"), l("b"), l("b"), l("c")];
    const taken = new Set(["listing:a", "listing:b"]);
    expect(pickUnique(items, listingKeys, taken, 10).map((i) => i.id)).toEqual(["c", "a", "b"]);
  });
  it("treats the same product from two sellers as two different items", () => {
    const taken = new Set(listingKeys(l("x1", "seller-1", "Blue Lamp")));
    expect(pickUnique([l("x2", "seller-2", "Blue Lamp"), l("y"), l("z"), l("w")], listingKeys, taken, 10).map((i) => i.id)).toEqual(["x2", "y", "z", "w"]);
  });
  it("treats one seller's identical copy of a listing as the same item", () => {
    const taken = new Set(listingKeys(l("x1", "seller-1", "Blue Lamp")));
    expect(pickUnique([l("x9", "seller-1", "blue  lamp"), l("a"), l("b"), l("c"), l("d")], listingKeys, taken, 10).map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
  });
  it("lets a section avoid only the sections placed before it", () => {
    const claims = { trending: ["listing:a"], market: ["listing:b"], recommended: ["listing:c"] };
    expect([...takenBefore(claims, "trending")]).toEqual([]);
    expect([...takenBefore(claims, "hub")].sort()).toEqual(["listing:a", "listing:b"]);
  });
});
