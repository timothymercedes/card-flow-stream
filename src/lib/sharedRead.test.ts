import { beforeAll, describe, expect, it } from "vitest";
import { forgetSharedReads, sharedRead } from "./sharedRead";

// Sharing only happens in a browser; the server never keeps one member's answer for another request.
beforeAll(() => { (globalThis as { window?: unknown }).window ??= {}; });

describe("sharedRead", () => {
  it("gives simultaneous callers one request and forgets it for another key or after sign-out", async () => {
    let calls = 0; const load = async () => ({ data: ++calls, error: null });
    const [a, b] = await Promise.all([sharedRead("roles:u1", 5000, load), sharedRead("roles:u1", 5000, load)]);
    expect(a).toBe(b); expect(calls).toBe(1);
    await sharedRead("roles:u2", 5000, load); expect(calls).toBe(2);
    forgetSharedReads(); await sharedRead("roles:u1", 5000, load); expect(calls).toBe(3);
  });
  it("never remembers a failed or refused read", async () => {
    forgetSharedReads(); let calls = 0;
    await sharedRead("k", 5000, async () => { calls++; return { data: null, error: { message: "refused" } }; });
    await sharedRead("k", 5000, async () => { calls++; return { data: 1, error: null }; });
    expect(calls).toBe(2);
    await expect(sharedRead("t", 5000, async () => { throw new Error("down"); })).rejects.toThrow("down");
    await expect(sharedRead("t", 5000, async () => "ok")).resolves.toBe("ok");
  });
});
