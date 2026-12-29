import { describe, expect, it } from "vitest";
import { manageSearchAfter } from "@/lib/sellerManageSearch";

const from = (q: string) => new URLSearchParams(q);

describe("seller order list after View Order", () => {
  it("releases the opened order when the seller picks another tab", () => {
    expect(manageSearchAfter(from("order=abc&q=PB-001085"), { tab: "to_ship" })).toEqual({ q: "PB-001085", tab: "to_ship", page: 1 });
  });
  it("releases the opened order and empties the box when the seller clears the search", () => {
    expect(manageSearchAfter(from("order=abc&q=PB-001085&tab=shipped"), { q: "" })).toEqual({ tab: "shipped", page: 1 });
  });
  it("keeps the opened order while only paging, sorting or filtering by source", () => {
    expect(manageSearchAfter(from("order=abc"), { page: 2 })).toEqual({ order: "abc", page: 2 });
    expect(manageSearchAfter(from("order=abc"), { sort: "oldest" })).toEqual({ order: "abc", sort: "oldest", page: 1 });
    expect(manageSearchAfter(from("order=abc&show=s1"), { src: "live" })).toEqual({ order: "abc", show: "s1", src: "live", page: 1 });
  });
});
