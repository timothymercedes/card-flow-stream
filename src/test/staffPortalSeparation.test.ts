import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { authorizeMedia, loadVisitorProfile, staffAccessFromRequest } from "@/lib/personalProfileVisitor.server";

// Owner rule, Dec 17 2026: staff open private profiles only from the Staff Portal. On the regular website and app a
// staff member is an ordinary member, and access granted in the portal never carries over.
const O = "aaaaaaaa-0000-4000-8000-000000000001", STAFF = "aaaaaaaa-0000-4000-8000-000000000009", MEMBER = "aaaaaaaa-0000-4000-8000-000000000004";
const POST = "bbbbbbbb-0000-4000-8000-000000000001", MEDIA = "dddddddd-0000-4000-8000-000000000010";
type Row = Record<string, unknown>;
function fakeDb(role: string, portalAccessOpen: boolean) {
  const tables: Record<string, Row[]> = {
    personal_social_identities: [{ user_id: O, username: "private.one", display_name: "Private", bio: "secret bio", audience: "followers" }],
    profiles: [{ id: O, username: "PrivateShop", bio: null }],
    personal_social_posts: [{ id: POST, user_id: O, audience: "followers", caption: "followers only", allow_comments: true, pinned: false, collectible_id: null, created_at: "2026-01-01" }],
    personal_social_media: [{ id: MEDIA, user_id: O, post_id: POST, slot: "post", kind: "image", object_path: `${O}/1.jpg` }],
    user_roles: [{ user_id: STAFF, role }],
  };
  const from = (t: string) => {
    let rows = [...(tables[t] ?? [])];
    const b: Record<string, unknown> = {
      select: () => b, order: () => b, limit: () => b, range: () => b, or: () => { rows = []; return b; },
      eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return b; },
      is: (k: string, v: unknown) => { rows = rows.filter((r) => (v === null ? r[k] == null : r[k] === v)); return b; },
      ilike: (k: string, v: string) => { rows = rows.filter((r) => String(r[k]).toLowerCase() === v.toLowerCase()); return b; },
      in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return b; },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (res: (v: unknown) => void) => res({ data: rows, error: null }),
    };
    return b;
  };
  return { from, rpc: async (name: string) => ({ data: name === "staff_access_active_for" ? portalAccessOpen : [], error: null }) } as never;
}

describe.each(["owner", "admin", "moderator", "support"])("%s browsing the regular site", (role) => {
  it("sees a private profile exactly as a regular member does, with no staff form", async () => {
    const staff = await loadVisitorProfile(fakeDb(role, true), STAFF, "private.one");
    const member = await loadVisitorProfile(fakeDb(role, true), MEMBER, "private.one");
    expect(staff).toEqual(member);
    expect(staff).toMatchObject({ restricted: true, staff_gate: false, locked: false });
    expect(JSON.stringify(staff)).not.toContain("followers only");
    expect(JSON.stringify(staff)).not.toContain("secret bio");
  });
  it("gets no private photo, even while an access granted in the Staff Portal is still open", async () => {
    expect(await authorizeMedia(fakeDb(role, true), STAFF, MEDIA)).toBeNull();
  });
  it("gets the photo only when the request names that access and the database confirms it is open for this member", async () => {
    expect(await authorizeMedia(fakeDb(role, true), STAFF, MEDIA, async (owner) => owner === O)).not.toBeNull();
    expect(await authorizeMedia(fakeDb(role, true), STAFF, MEDIA, async () => false)).toBeNull();
    expect(await authorizeMedia(fakeDb(role, false), STAFF, MEDIA, async () => true)).toBeNull();
  });
});

describe("Staff Portal separation", () => {
  it("a request without a named access, or without a sign-in, is an ordinary member's request", () => {
    expect(staffAccessFromRequest(new Request("https://x/api/personal-media/1"))).toBeUndefined();
    expect(staffAccessFromRequest(new Request("https://x/", { headers: { "x-staff-access": "not-an-id", authorization: "Bearer t" } }))).toBeUndefined();
    expect(staffAccessFromRequest(new Request("https://x/", { headers: { "x-staff-access": "11111111-1111-4111-8111-111111111111" } }))).toBeUndefined();
  });
  it("a regular member naming an access gains nothing", async () => {
    expect(await authorizeMedia(fakeDb("support", false), MEMBER, MEDIA, async () => true)).toBeNull();
  });
  it("only the Staff Portal screen asks for the staff form; ordinary profile pages never do", () => {
    const portal = readFileSync("src/routes/admin.member-profile.tsx", "utf8");
    expect(portal).toContain("staffPortal");
    for (const file of ["src/components/PersonalProfileCandidate.tsx"]) expect(readFileSync(file, "utf8")).not.toMatch(/<PersonalProfileVisitor[^>]*staffPortal/);
    const opener = readFileSync("src/lib/personalProfileVisitor.functions.ts", "utf8");
    expect(opener).toContain("staff_code_unlocked");
  });
});
