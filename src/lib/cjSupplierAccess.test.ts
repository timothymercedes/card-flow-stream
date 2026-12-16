import { describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn }; return builder;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
const cj = { getProductDetail: vi.fn(), searchProducts: vi.fn(), getStock: vi.fn(), calculateShipping: vi.fn(), getAccessToken: vi.fn(), verifyRefresh: vi.fn() };
vi.mock("@/lib/suppliers/cjAdapter.server", () => ({ createCJAdapterFromEnv: () => cj }));
import { getCJProductDetail, importCJProduct, searchCJProducts, testCJConnection } from "./cjSupplier.functions";

type Handler = (input: unknown) => Promise<any>;
const search = searchCJProducts as unknown as Handler, detail = getCJProductDetail as unknown as Handler, importer = importCJProduct as unknown as Handler, test = testCJConnection as unknown as Handler;

function caller(o: { admin?: boolean; active?: boolean; code?: boolean; take?: { data?: unknown; error?: { code: string } } } = {}) {
  const answers: Record<string, unknown> = { is_bazaar_admin: o.admin ?? true, security_actor_active: o.active ?? true, staff_code_unlocked: o.code ?? true };
  const take = o.take ?? { data: { allowed: true, limit: 120, remaining: 119, resets_at: new Date(Date.now() + 600_000).toISOString() } };
  return { userId: "staff", supabase: { rpc: async (name: string) => name === "cj_lookup_take" ? { data: take.data ?? null, error: take.error ?? null } : ({ data: answers[name] ?? null, error: null }), from: () => { throw new Error("no table read expected"); } } };
}
const used = () => Object.values(cj).reduce((n, f) => n + f.mock.calls.length, 0);

describe("CJ supplier lookups spend the company's CJ allowance", () => {
  it("refuses a member, a suspended staff account and a session without the personal staff code before contacting CJ", async () => {
    for (const who of [caller({ admin: false }), caller({ active: false }), caller({ code: false })]) {
      await expect(search({ data: { keyword: "lamp", page: 1 }, context: who })).rejects.toThrow();
      await expect(detail({ data: { pid: "005D1A18-6AB2-4FC9-AE13-5907088B103C" }, context: who })).rejects.toThrow();
      await expect(importer({ data: { pid: "005D1A18-6AB2-4FC9-AE13-5907088B103C", vids: ["v1"], title: "Lamp" }, context: who })).rejects.toThrow();
      await expect(test({ context: who })).rejects.toThrow();
    }
    expect(used()).toBe(0);
  });
  it("answers a malformed product or category ID without asking CJ", async () => {
    for (const data of [{ pid: "abc/../v1/shopping/order", page: 1 }, { pid: "123?x=1", page: 1 }, { categoryId: "a b&c=d", page: 1 }]) {
      const r = await search({ data, context: caller() });
      expect(r.items).toEqual([]); expect(r.error).toMatch(/not a CJ/);
    }
    expect(used()).toBe(0);
  });
  it("stops at 120 lookups an hour, and a counting fault refuses rather than opens CJ", async () => {
    const before = used();
    const over = { data: { allowed: false, limit: 120, remaining: 0, resets_at: new Date(Date.now() + 25 * 60_000).toISOString() } };
    for (const take of [over, { error: { code: "XX000" } }]) {
      const who = caller({ take });
      expect((await search({ data: { keyword: "lamp", page: 1 }, context: who })).error).toBeTruthy();
      expect((await detail({ data: { pid: "005D1A18-6AB2-4FC9-AE13-5907088B103C" }, context: who })).product).toBeNull();
      expect((await importer({ data: { pid: "005D1A18-6AB2-4FC9-AE13-5907088B103C", vids: ["v1"], title: "Lamp" }, context: who })).productId).toBeNull();
    }
    expect((await search({ data: { keyword: "lamp", page: 1 }, context: caller({ take: over }) })).error).toMatch(/limit of 120 CJ lookups this hour\. Try again in 25 minutes\./);
    expect(used()).toBe(before);
  });
  it("still lets unlocked staff look a real product ID up", async () => {
    cj.getProductDetail.mockResolvedValueOnce({ ref: "005D1A18-6AB2-4FC9-AE13-5907088B103C", title: "Lamp", images: ["x"], categoryName: "Home", variants: [{ vid: "v1", costCents: 320 }] });
    const r = await search({ data: { pid: " 005D1A18-6AB2-4FC9-AE13-5907088B103C ", page: 1 }, context: caller() });
    expect(r.error).toBeNull(); expect(r.items[0].costCents).toBe(320);
    expect(cj.getProductDetail).toHaveBeenCalledWith("005D1A18-6AB2-4FC9-AE13-5907088B103C");
  });
});
