import { describe, expect, it } from "vitest";
import { forgetRecent, recentRead } from "./recentRead";

describe("short memory for reads repeated on every page change", () => {
  it("asks once within the window and again after it", async () => {
    let calls = 0; const read = async () => ++calls;
    expect(await recentRead("t1:a", 1000, read, 0)).toBe(1);
    expect(await recentRead("t1:a", 1000, read, 999)).toBe(1);
    expect(await recentRead("t1:a", 1000, read, 1000)).toBe(2);
  });
  it("never serves one member's answer to another", async () => {
    expect(await recentRead("t2:alice", 1000, async () => "alice", 0)).toBe("alice");
    expect(await recentRead("t2:bob", 1000, async () => "bob", 1)).toBe("bob");
  });
  it("forgets on a change and never remembers a failure", async () => {
    let calls = 0; const read = async () => ++calls;
    await recentRead("t3:a", 1000, read, 0); forgetRecent("t3:");
    expect(await recentRead("t3:a", 1000, read, 1)).toBe(2);
    await expect(recentRead("t4:a", 1000, async () => { throw new Error("down"); }, 0)).rejects.toThrow("down");
    expect(await recentRead("t4:a", 1000, async () => "back", 1)).toBe("back");
  });
});
