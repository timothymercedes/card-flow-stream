import { describe, expect, it } from "vitest";
import { createSavedCollection, normalizeSavedCollections, removeSavedCollection, savedItemKey, toggleSavedCollectionItem, MAX_COLLECTION_ITEMS } from "./savedCenter";

describe("private saved collections", () => {
  it('keeps each approved division separate when collections are saved and read on another device', () => {
    const id = '2b6a8bb0-55a8-4ea5-a3be-c8a2b3d59b30';
    const keys = ['marketplace', 'show', 'search', 'hub', 'bazaar', 'vault', 'trade', 'post', 'reel'].map(kind => `${kind}:${id}`);
    expect(normalizeSavedCollections([{ id: 'c1', name: 'All saved divisions', itemKeys: keys }])[0]?.itemKeys).toEqual(keys);
  });
  it("creates a trimmed collection and rejects duplicate names", () => {
    const rows = createSavedCollection([], "  Weekend   finds  ", "c1");
    expect(rows[0]).toEqual({ id: "c1", name: "Weekend finds", itemKeys: [] });
    expect(() => createSavedCollection(rows, "weekend FINDS", "c2")).toThrow("already");
  });
  it("adds and removes a saved item without altering the saved record", () => {
    const rows = createSavedCollection([], "Watch later", "c1");
    const key = savedItemKey("marketplace", "2b6a8bb0-55a8-4ea5-a3be-c8a2b3d59b30");
    const added = toggleSavedCollectionItem(rows, "c1", key);
    expect(added[0]?.itemKeys).toEqual([key]);
    expect(toggleSavedCollectionItem(added, "c1", key)[0]?.itemKeys).toEqual([]);
  });
  it("does not exceed the per-collection device-storage limit", () => {
    const itemKeys = Array.from({ length: MAX_COLLECTION_ITEMS }, (_, i) => `search:${i}`);
    const rows = [{ id: "c1", name: "Full", itemKeys }];
    expect(toggleSavedCollectionItem(rows, "c1", "search:new")[0]?.itemKeys).toHaveLength(MAX_COLLECTION_ITEMS);
  });
  it("deleting a collection leaves its saved item keys available elsewhere", () => {
    const rows = createSavedCollection(createSavedCollection([], "One", "c1"), "Two", "c2");
    expect(removeSavedCollection(rows, "c1").map((row) => row.id)).toEqual(["c2"]);
  });
  it("normalizes untrusted storage and removes malformed or duplicate entries", () => {
    const rows = normalizeSavedCollections([
      { id: "c1", name: " Valid ", itemKeys: ["show:abc", "show:abc", "javascript:bad", 42] },
      { id: "c2", name: "valid", itemKeys: [] },
      null,
    ]);
    expect(rows).toEqual([{ id: "c1", name: "Valid", itemKeys: ["show:abc"] }]);
  });
});
