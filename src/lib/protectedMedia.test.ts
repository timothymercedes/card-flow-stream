import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ session: null as any, calls: 0, switchOnRead: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => {
  mock.calls++;
  return { data: { session: mock.switchOnRead && mock.calls > 1 ? { user: { id: "different" }, access_token: "fixture-other" } : mock.session } };
} } } }));
import { fetchProtectedMedia } from "./protectedMedia";

beforeEach(() => {
  mock.session = { user: { id: "owner" }, access_token: "fixture-session" }; mock.calls = 0; mock.switchOnRead = false;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Blob(["fixture"]), { status: 200 })));
});
afterEach(() => vi.unstubAllGlobals());
describe("private browser media transport", () => {
  it("rejects any public/signed URL passthrough", async () => {
    await expect(fetchProtectedMedia("https://storage.invalid/storage/v1/object/sign/stories/a")).rejects.toThrow("Media unavailable.");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not retain another account's completed response after a switch", async () => {
    mock.switchOnRead = true;
    await expect(fetchProtectedMedia("/api/secure-media?kind=story&ref=id")).rejects.toThrow("Media unavailable.");
  });
  it("uses authenticated noncacheable POST and yields only a local blob", async () => {
    const reference = "/api/secure-media?kind=story&ref=id";
    const url = await fetchProtectedMedia(reference);
    expect(url.startsWith("blob:")).toBe(true); URL.revokeObjectURL(url);
    const options = vi.mocked(fetch).mock.calls[0]?.[1];
    expect(options?.method).toBe("POST"); expect(options?.cache).toBe("no-store");
  });
  it("turns server denials into fixed messages without response-body disclosure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("fixture internal body", { status: 404 })));
    await expect(fetchProtectedMedia("/api/secure-media?kind=claim&ref=id")).rejects.toThrow("Media unavailable.");
  });
});