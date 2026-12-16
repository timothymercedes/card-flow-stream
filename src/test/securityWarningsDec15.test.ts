import { describe, expect, it, beforeAll, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({ createServerFn: () => { const b: any = { middleware: () => b, inputValidator: () => b, handler: () => b }; return b; } }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

describe("AI product identification only accepts this app's own stored photos", () => {
  let ok: (u: string) => boolean;
  beforeAll(async () => {
    process.env.SUPABASE_URL = "https://store.example.cloud";
    ok = (await import("@/lib/productIdentify.functions")).isAllowedIdentifyImage;
  });
  it("accepts a public listing photo from the app's storage", () => {
    expect(ok("https://store.example.cloud/storage/v1/object/public/listing-images/u1/a.jpg")).toBe(true);
  });
  it.each([
    "https://evil.example.com/storage/v1/object/public/a.jpg",
    "http://store.example.cloud/storage/v1/object/public/a.jpg",
    "https://store.example.cloud/rest/v1/profiles",
    "https://store.example.cloud/storage/v1/object/sign/private/a.jpg",
    "https://user:pw@store.example.cloud/storage/v1/object/public/a.jpg",
    "http://169.254.169.254/latest/meta-data",
  ])("refuses %s", (u) => expect(ok(u)).toBe(false));
});
