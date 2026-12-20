import { beforeEach, describe, expect, it, vi } from "vitest";
// The memory exists only in a browser tab; the server never keeps one.
vi.stubGlobal("window", {});
import { PAGE_MEMORY_MS, PUBLIC_PAGE, forgetPages, recallPage, rememberPage } from "./pageMemory";

describe("page memory", () => {
  beforeEach(() => { forgetPages(); recallPage(null, "reset"); });

  it("shows a member what they were last shown", () => {
    rememberPage("ann", "orders", [1, 2], 1000);
    expect(recallPage("ann", "orders", PAGE_MEMORY_MS, 2000)).toEqual([1, 2]);
  });
  it("never shows one member's page to another member", () => {
    rememberPage("ann", "orders", ["ann's order"]);
    expect(recallPage("bob", "orders")).toBeNull();
    // and it is gone for good, even if the first member's id is asked for again in this tab
    expect(recallPage("ann", "orders")).toBeNull();
  });
  it("forgets a member's pages when they sign out", () => {
    rememberPage("ann", "inbox", { unread: 3 });
    expect(recallPage(null, "inbox")).toBeNull();
    expect(recallPage("ann", "inbox")).toBeNull();
  });
  it("remembers nothing personal for a signed-out visitor", () => {
    rememberPage(null, "orders", ["x"]);
    expect(recallPage(null, "orders")).toBeNull();
  });
  it("keeps public content across account changes", () => {
    rememberPage(PUBLIC_PAGE, "live", ["show"]);
    recallPage("ann", "orders"); recallPage(null, "orders");
    expect(recallPage(PUBLIC_PAGE, "live")).toEqual(["show"]);
  });
  it("does not show content older than ten minutes", () => {
    rememberPage("ann", "orders", [1], 0);
    expect(recallPage("ann", "orders", PAGE_MEMORY_MS, PAGE_MEMORY_MS + 1)).toBeNull();
  });
  it("shows fast-changing content again only while it is fresh", () => {
    rememberPage(PUBLIC_PAGE, "live", ["show"], 0);
    expect(recallPage(PUBLIC_PAGE, "live", 120_000, 60_000)).toEqual(["show"]);
    expect(recallPage(PUBLIC_PAGE, "live", 120_000, 121_000)).toBeNull();
  });
  it("forgets by prefix after a change", () => {
    rememberPage("ann", "orders", [1]); rememberPage("ann", "inbox", [2]);
    forgetPages("orders");
    expect(recallPage("ann", "orders")).toBeNull();
    expect(recallPage("ann", "inbox")).toEqual([2]);
  });
  it("keeps nothing on the server", () => {
    vi.stubGlobal("window", undefined);
    rememberPage("ann", "orders", [1]);
    vi.stubGlobal("window", {});
    expect(recallPage("ann", "orders")).toBeNull();
  });
  it("keeps at most forty pages", () => {
    for (let i = 0; i < 45; i++) rememberPage("ann", `p${i}`, i);
    expect(recallPage("ann", "p0")).toBeNull();
    expect(recallPage("ann", "p44")).toBe(44);
  });
});
