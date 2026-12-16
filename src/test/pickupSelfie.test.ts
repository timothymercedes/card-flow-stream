import { describe, expect, it } from "vitest";
import { decodeSelfie, purgeExpiredSelfies, SELFIE_RETENTION_DAYS } from "@/lib/pickupSelfie.server";

const jpeg = (n = 3000) => { const b = Buffer.alloc(n); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return `data:image/jpeg;base64,${b.toString("base64")}`; };

function fakeDb(rows: any[], cases: any[] = [], disputes: any[] = []) {
  const removed: string[] = []; const updated: string[] = [];
  const q = (data: any[]) => { const o: any = { select: () => o, is: () => o, lte: () => o, limit: () => Promise.resolve({ data, error: null }), in: () => Promise.resolve({ data, error: null }), update: () => ({ eq: (_: string, id: string) => { updated.push(id); return Promise.resolve({}); } }) }; return o; };
  return { removed, updated, db: {
    from: (t: string) => q(t === "pickup_safety_selfies" ? rows : t === "order_pickup_cases" ? cases : disputes),
    storage: { from: () => ({ remove: (p: string[]) => { removed.push(...p); return Promise.resolve({ error: null }); } }) },
  } };
}

describe("Local Pickup safety selfie", () => {
  it("keeps selfies 30 days", () => expect(SELFIE_RETENTION_DAYS).toBe(30));
  it("accepts only real JPEG camera captures", () => {
    expect(decodeSelfie(jpeg())).not.toBeNull();
    expect(decodeSelfie(jpeg().replace("image/jpeg", "image/png"))).toBeNull();
    expect(decodeSelfie(`data:image/jpeg;base64,${Buffer.alloc(3000).toString("base64")}`)).toBeNull();
    expect(decodeSelfie("https://example.com/a.jpg")).toBeNull();
  });
  it("deletes expired selfies but keeps held or disputed ones", async () => {
    const f = fakeDb([
      { id: "a", order_id: "o1", storage_path: "p/a", legal_hold: false },
      { id: "b", order_id: "o2", storage_path: "p/b", legal_hold: true },
      { id: "c", order_id: "o3", storage_path: "p/c", legal_hold: false },
    ], [], [{ order_id: "o3", status: "under_review" }]);
    expect(await purgeExpiredSelfies(f.db)).toEqual({ deleted: 1, kept: 2 });
    expect(f.removed).toEqual(["p/a"]);
  });
});
