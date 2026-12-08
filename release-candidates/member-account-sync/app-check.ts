// Runs the app's own account-sync code (src/lib/accountSync.ts, copied beside this file by run.sh) through a
// real data API in front of the throwaway database, signed in as two test members and as a visitor.
import { createHmac } from "node:crypto";
import { PostgrestClient } from "/dev-server/node_modules/@supabase/postgrest-js";
import { eraseSynced, listSavedItems, readSynced, saveItem, unsaveItem, writeSynced } from "./accountSync";

const [url, secret, phase] = [process.env["API_URL"]!, process.env["JWT_SECRET"]!, process.env["PHASE"]!];
const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function token(role: string, sub?: string) {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ role, ...(sub ? { sub } : {}), exp: Math.floor(Date.now() / 1000) + 600 }))}`;
  return `${body}.${b64(createHmac("sha256", secret).update(body).digest())}`;
}
const as = (role: string, sub?: string) => new PostgrestClient(url, { headers: { Authorization: `Bearer ${token(role, sub)}` } });
const A = "aaaaaaaa-0000-4000-8000-0000000000a1", B = "bbbbbbbb-0000-4000-8000-0000000000b2";
const a = as("authenticated", A), b = as("authenticated", B), visitor = as("anon");
let failed = 0, n = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want); n++; if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} app ${String(n).padStart(2)}  ${name}${ok ? "" : ` -> got ${JSON.stringify(got)}`}`);
}

if (phase === "before") {
  check("before approval: reading answers unavailable, not an error or a value", await readSynced(a, A, "home_layout"), { status: "unavailable" });
  check("before approval: saving answers unavailable, never ok", await writeSynced(a, A, "home_layout", { order: [] }), "unavailable");
  check("before approval: bookmarks answer unavailable", await listSavedItems(a, A), { status: "unavailable" });
  check("before approval: bookmarking answers unavailable", await saveItem(a, A, "hub", "p1"), "unavailable");
} else if (phase === "closed") {
  check("after recovery: reading answers unavailable and records are kept", await readSynced(a, A, "nav_layout"), { status: "unavailable" });
  check("after recovery: saving answers unavailable", await writeSynced(a, A, "nav_layout", { pins: [] }), "unavailable");
  check("after recovery: bookmarks answer unavailable", await listSavedItems(a, A), { status: "unavailable" });
} else if (phase === "reopened") {
  check("after recovery is reversed: the member's layout is still there", await readSynced(a, A, "nav_layout"), { status: "ok", payload: { pins: ["/vault"] } });
  check("after recovery is reversed: both post bookmarks still there", ((await listSavedItems(a, A, "post")) as { items: unknown[] }).items.length, 2);
} else {
  const layout = { order: ["stories", "community"], hidden: ["sold"] };
  check("new member has no saved copy", await readSynced(a, A, "home_layout"), { status: "ok", payload: null });
  check("member saves a home layout", await writeSynced(a, A, "home_layout", layout), "ok");
  check("second device reads the same layout", await readSynced(as("authenticated", A), A, "home_layout"), { status: "ok", payload: layout });
  check("saving again replaces it", await writeSynced(a, A, "home_layout", { order: ["community"], hidden: [] }), "ok");
  check("the replacement is what comes back", await readSynced(a, A, "home_layout"), { status: "ok", payload: { order: ["community"], hidden: [] } });
  for (const kind of ["nav_layout", "saved_collections", "recent_searches", "activity"] as const) {
    const value = kind === "saved_collections" ? [{ id: "c1", name: "Grails", itemKeys: ["marketplace:x"] }] : kind === "nav_layout" ? { pins: ["/vault"] } : { sample: kind };
    check(`${kind} saves`, await writeSynced(a, A, kind, value), "ok");
    check(`${kind} reads back exactly`, await readSynced(a, A, kind), { status: "ok", payload: value });
  }
  check("other member sees none of it", await readSynced(b, B, "home_layout"), { status: "ok", payload: null });
  check("other member asking for A's row gets nothing", await readSynced(b, A, "home_layout"), { status: "ok", payload: null });
  check("other member cannot write A's row", await writeSynced(b, A, "home_layout", { order: [] }), "error");
  check("other member cannot erase A's row (no rows touched)", await eraseSynced(b, A, "activity"), "ok");
  check("A's history survived that attempt", await readSynced(a, A, "activity"), { status: "ok", payload: { sample: "activity" } });
  check("visitor is refused", await readSynced(visitor, A, "home_layout"), { status: "unavailable" });
  check("visitor cannot save", await writeSynced(visitor, A, "home_layout", { order: [] }), "unavailable");
  check("oversized copy is refused before sending", await writeSynced(a, A, "activity", { viewed: "x".repeat(70_000) }), "error");
  check("text instead of a list or record is refused", await writeSynced(a, A, "activity", "hello"), "error");
  check("member erases own history", await eraseSynced(a, A, "activity"), "ok");
  check("history is gone", await readSynced(a, A, "activity"), { status: "ok", payload: null });

  check("member has no bookmarks at first", await listSavedItems(a, A), { status: "ok", items: [] });
  check("bookmark a PB Hub product", await saveItem(a, A, "hub", "11111111-1111-4111-8111-111111111111"), "ok");
  check("bookmark it again changes nothing", await saveItem(a, A, "hub", "11111111-1111-4111-8111-111111111111"), "ok");
  check("bookmark a post", await saveItem(a, A, "post", "22222222-2222-4222-8222-222222222222"), "ok");
  const mine = await listSavedItems(a, A);
  check("both bookmarks listed once each", mine.status === "ok" ? mine.items.map((i) => i.source).sort() : mine, ["hub", "post"]);
  const hub = await listSavedItems(a, A, "hub");
  check("one division at a time", hub.status === "ok" ? hub.items.map((i) => i.item_id) : hub, ["11111111-1111-4111-8111-111111111111"]);
  check("unsafe id refused before sending", await saveItem(a, A, "hub", "../etc"), "error");
  check("other member cannot bookmark for A", await saveItem(b, A, "hub", "p9"), "error");
  check("other member sees none of A's bookmarks", await listSavedItems(b, A), { status: "ok", items: [] });
  check("other member cannot remove A's bookmark (no rows touched)", await unsaveItem(b, A, "hub", "11111111-1111-4111-8111-111111111111"), "ok");
  check("A's bookmark survived", ((await listSavedItems(a, A, "hub")) as { items: unknown[] }).items.length, 1);
  check("visitor cannot read bookmarks", await listSavedItems(visitor, A), { status: "unavailable" });
  check("member removes own bookmark", await unsaveItem(a, A, "hub", "11111111-1111-4111-8111-111111111111"), "ok");
  check("it is gone", ((await listSavedItems(a, A, "hub")) as { items: unknown[] }).items.length, 0);
}
console.log(failed ? `APP ${phase}: ${failed} OF ${n} FAILED` : `APP ${phase}: ALL ${n} PASSED`);
process.exit(failed ? 1 : 0);
