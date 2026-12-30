// Runs the real server code (the same functions the Security alerts screen calls) against an isolated database
// through a real data API. Nothing here touches the shared database.
import { createHmac } from "node:crypto";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" })), body = b64(JSON.stringify({ role: "service_role", exp: Math.floor(Date.now() / 1000) + 3600 }));
const key = `${head}.${body}.${b64(createHmac("sha256", process.env["E2E_JWT_SECRET"]!).update(`${head}.${body}`).digest())}`;
const api = process.env["E2E_API"]!;
// The app's database client expects the data API under /rest/v1.
const proxy = Bun.serve({ port: 0, fetch: (req) => { const u = new URL(req.url); return fetch(`${api}${u.pathname.replace(/^\/rest\/v1/, "")}${u.search}`, { method: req.method, headers: req.headers, body: req.body }); } });
process.env["SUPABASE_URL"] = `http://127.0.0.1:${proxy.port}`; process.env["SUPABASE_SERVICE_ROLE_KEY"] = key;

const { securityAlerts, securityAlertCounts, securityAccountAlerts, resolveSecurityAlerts } = await import("../../src/lib/trustSafety.server");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = id(1), ADMIN = id(2), MODERATOR = id(3);
let passed = 0;
const check = (name: string, ok: boolean, got?: unknown) => { if (!ok) { console.error(`FAIL ${name}`, got ?? ""); process.exit(1); } passed++; console.log(`PASS ${name}`); };
const refused = async (run: () => Promise<unknown>) => run().then(() => null, (e: Error) => e.message);
const base = { severity: "all", sinceDays: 0, account: "", page: 1 } as const;

const c0 = await securityAlertCounts(OWNER);
check("exact totals over more than 1,000 alerts", c0.complete && c0.open === 1118 && c0.openRoutine === 1115 && c0.openInvestigation === 3 && c0.investigationAccounts === 1 && c0.routineAccounts === 56, c0);
const inv = await securityAlerts(OWNER, { ...base, status: "open", kind: "investigation" });
check("Investigations lists only the account with a genuine investigation", inv.accounts.length === 1 && inv.accounts[0]!.username === "member1" && inv.accounts[0]!.openInvestigation === 3 && inv.accounts[0]!.openRoutine === 0, inv.accounts);
const routine = await securityAlerts(OWNER, { ...base, status: "open", kind: "routine" });
check("routine device alerts are paged by account (25 a page, 56 accounts)", routine.accounts.length === 25 && routine.pages === 3 && routine.accountsTotal === 56, [routine.accounts.length, routine.pages, routine.accountsTotal]);
const last = await securityAlerts(OWNER, { ...base, status: "open", kind: "routine", page: 3 });
check("the last page holds the remaining accounts", last.accounts.length === 6 && last.page === 3, last.accounts.length);
const found = await securityAlerts(OWNER, { ...base, status: "open", kind: "all", account: "@member1" });
check("account search matches by username", found.accounts.some((a) => a.userId === OWNER) && found.accounts.every((a) => (a.username ?? "").startsWith("member1")), found.accounts.map((a) => a.username));
const needs = await securityAccountAlerts(OWNER, { userId: OWNER, status: "open", kind: "all", offset: 0 });
check("Needs review returns only unresolved alerts, 100 at a time, with the true total", needs.total === 712 && needs.events.length === 100 && needs.events.every((e) => e.status === "open"), [needs.total, needs.events.length]);
const more = await securityAccountAlerts(OWNER, { userId: OWNER, status: "open", kind: "all", offset: 700 });
check("later pages load the rest", more.events.length === 12, more.events.length);
const invOnly = await securityAccountAlerts(OWNER, { userId: OWNER, status: "open", kind: "investigation", offset: 0 });
check("the investigation view holds only the new-country alerts", invOnly.total === 3 && invOnly.events.every((e) => e.event === "new_device_new_country" && e.country === "BR"), invOnly.events.map((e) => e.event));

check("a moderator cannot read alerts", (await refused(() => securityAlerts(MODERATOR, { ...base, status: "open", kind: "all" }))) === "forbidden");
check("a moderator cannot review alerts", (await refused(() => resolveSecurityAlerts(MODERATOR, OWNER, "tried without permission", "routine"))) === "forbidden");
check("an ordinary member cannot review alerts", (await refused(() => resolveSecurityAlerts(id(40), OWNER, "tried without permission", "routine"))) === "forbidden");
check("nothing changed after the refused attempts", (await securityAlertCounts(OWNER)).open === 1118);

const r1 = await resolveSecurityAlerts(OWNER, OWNER, "Checked: these are my own browsers and preview windows.", "routine");
check("the Owner reviews 709 routine alerts on their own account in one step", r1.resolved === 709 && r1.remaining === 0, r1);
const c1 = await securityAlertCounts(OWNER);
check("the saved status is read back: routine count drops, investigations untouched", c1.openRoutine === 406 && c1.openInvestigation === 3 && c1.investigationAccounts === 1, c1);
const reviewed = await securityAccountAlerts(OWNER, { userId: OWNER, status: "resolved", kind: "routine", offset: 0 });
check("reviewed alerts keep their original time and carry the reviewer and note", reviewed.total === 709 && reviewed.events.every((e) => e.status === "resolved" && e.created_at.startsWith("2026-12") && (e.resolution_note ?? "").startsWith("Checked:")), reviewed.total);
const again = await resolveSecurityAlerts(OWNER, OWNER, "Checked again, nothing left to review.", "routine");
check("repeating the review changes nothing", again.resolved === 0 && again.remaining === 0, again);

const one = await resolveSecurityAlerts(ADMIN, OWNER, "Confirmed with the member: travelling.", "investigation", invOnly.events[0]!.id);
check("an Administrator reviews one investigation alert on its own", one.resolved === 1 && one.remaining === 0, one);
const r2 = await resolveSecurityAlerts(ADMIN, OWNER, "Confirmed with the member: same trip.", "investigation");
check("an Administrator reviews the rest of that account's investigation", r2.resolved === 2 && r2.remaining === 0, r2);
const c2 = await securityAlertCounts(OWNER);
check("the investigation badge count reaches zero", c2.investigationAccounts === 0 && c2.openInvestigation === 0 && c2.openRoutine === 406, c2);
const none = await securityAlerts(OWNER, { ...base, status: "open", kind: "investigation" });
check("the reviewed account leaves Needs review", none.accounts.length === 0 && none.accountsTotal === 0, none.accounts);

const all = await resolveSecurityAlerts(OWNER, null, "Bulk review: routine new-device records from testing.", "routine");
check("the Owner reviews every remaining routine alert on every account", all.resolved === 406 && all.remaining === 0, all);
const c3 = await securityAlertCounts(OWNER);
check("every count is zero afterwards", c3.open === 0 && c3.complete, c3);
const everything = await securityAlerts(OWNER, { ...base, status: "all", kind: "all" });
check("no record was deleted", everything.accountsTotal === 56 && everything.accounts.reduce((n, a) => n + a.reviewed, 0) > 0, everything.accountsTotal);
console.log(`${passed} checks pass`);
proxy.stop(true);
