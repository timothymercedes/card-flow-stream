import { describe, expect, it } from "vitest";
import { syncUnavailable, validItemId } from "@/lib/accountSync";
import { SYNC_STORES, accountToValues, readDevice, valuesToAccount, writeDevice } from "@/lib/accountSyncStores";
import { recentSearchKey } from "@/lib/smartSearch";

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
}
const store = (kind: string) => SYNC_STORES.find((s) => s.kind === kind)!;
const U = "user-1";

describe("account sync stores", () => {
  it("covers every kind the database accepts, once", () => {
    expect(SYNC_STORES.map((s) => s.kind).sort()).toEqual(["activity", "appearance", "home_layout", "mgmt_shortcuts", "nav_layout", "recent_searches", "saved_collections"]);
  });
  it("a device that holds nothing reports nothing, so an empty device never overwrites the account", () => {
    for (const s of SYNC_STORES) expect(readDevice(s, U, memory())).toBeNull();
  });
  it("an account copy written to a device reads back as the same account copy", () => {
    const collections = [{ id: "c1", name: "Grails", itemKeys: ["marketplace:abc"] }];
    const device = memory();
    writeDevice(store("saved_collections"), U, collections, device);
    expect(valuesToAccount(store("saved_collections"), U, readDevice(store("saved_collections"), U, device)!)).toEqual(collections);
  });
  it("recent searches keep the two search boxes apart", () => {
    const s = store("recent_searches"); const device = memory();
    writeDevice(s, U, { values: [["charizard"], ["jordan rookie"]] }, device);
    expect(JSON.parse(device.data.get(recentSearchKey("global"))!)).toEqual(["charizard"]);
    expect(JSON.parse(device.data.get(recentSearchKey("market"))!)).toEqual(["jordan rookie"]);
    expect(valuesToAccount(s, U, readDevice(s, U, device)!)).toEqual({ values: [["charizard"], ["jordan rookie"]] });
  });
  it("a malformed account copy is cleaned before it reaches the device", () => {
    const device = memory();
    writeDevice(store("saved_collections"), U, [{ id: 5, name: "<b>", itemKeys: "x" }, "junk"], device);
    expect(readDevice(store("saved_collections"), U, device)).toEqual([[]]);
    expect(accountToValues(store("recent_searches"), "not a record")).toEqual([]);
  });
  it("only a missing or closed table counts as unavailable; a refused row is a real error", () => {
    expect(syncUnavailable({ code: "PGRST205" })).toBe(true);
    expect(syncUnavailable({ code: "42501", message: "permission denied for table member_synced_state" })).toBe(true);
    expect(syncUnavailable({ code: "42501", message: "new row violates row-level security policy" })).toBe(false);
    expect(syncUnavailable({ code: "23514" })).toBe(false);
    expect(syncUnavailable(null)).toBe(false);
  });
  it("bookmark ids are plain identifiers only", () => {
    expect(validItemId("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(validItemId("../x")).toBe(false);
    expect(validItemId("")).toBe(false);
  });
});
