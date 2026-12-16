import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { requirePrivateFlexPlaybackAccess } from "@/lib/privateFlexAccess.server";

const stream = { id: "s1", seller_id: "host", is_private: true, mode: "flex", stream_type: "flex", status: "live", is_active: true, cf_playback_hls: "https://example.test/x.m3u8" };
function client(suspended: boolean | null, rpcError = false) {
  const table = (name: string) => {
    const q: any = { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => ({ data: name === "live_streams" ? stream : null, error: null }) };
    return q;
  };
  return { from: table, rpc: async () => ({ data: suspended, error: rpcError ? { message: "x" } : null }) };
}

describe("private Flex playback and suspensions", () => {
  it("refuses a suspended account, even the host", async () => {
    await expect(requirePrivateFlexPlaybackAccess({ supabase: client(true), userId: "host", streamId: "s1" })).rejects.toThrow("no longer authorized");
  });
  it("refuses when the suspension answer is missing or unreadable", async () => {
    await expect(requirePrivateFlexPlaybackAccess({ supabase: client(null), userId: "host", streamId: "s1" })).rejects.toThrow("no longer authorized");
    await expect(requirePrivateFlexPlaybackAccess({ supabase: client(false, true), userId: "host", streamId: "s1" })).rejects.toThrow("temporarily unavailable");
  });
  it("private broadcasts are not promotable", () => {
    const src = readFileSync("src/lib/stripe-connect.functions.ts", "utf8");
    const fn = src.slice(src.indexOf("export const createStreamPromotionPaymentIntent"));
    expect(fn.indexOf("is_private === true")).toBeGreaterThan(0);
    expect(fn.indexOf("is_private === true")).toBeLessThan(fn.indexOf('from("stream_promotions")'));
  });
});
