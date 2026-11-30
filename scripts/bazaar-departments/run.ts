/**
 * PB Bazaar department backfill.
 *
 * Dry run (default): prints how many blank-department items would land in each
 * department plus sample titles. Nothing is written.
 *   bun scripts/bazaar-departments/run.ts
 *
 * Apply: fills ONLY rows whose department is currently null. Rows that already
 * have a department are never touched, so the change is reversible by setting
 * the same rows back to null.
 *   bun scripts/bazaar-departments/run.ts --apply
 */
import { guessBazaarDepartment } from "../../src/lib/bazaarDepartments";

const apply = process.argv.includes("--apply");
const URL = process.env["SUPABASE_URL"] ?? "";
const KEY = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
if (!URL || !KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in this environment.");
  process.exit(1);
}

const PAGE = 500;
type Row = { id: string; title: string; department: string | null };

async function readBlank(offset: number): Promise<Row[]> {
  const res = await fetch(
    `${URL}/rest/v1/bazaar_products?select=id,title,department&status=eq.published&department=is.null&order=id.asc&offset=${offset}&limit=${PAGE}`,
    { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } },
  );
  if (!res.ok) throw new Error(`read failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as Row[];
}

async function writeDepartment(dept: string, ids: string[]) {
  const res = await fetch(
    `${URL}/rest/v1/bazaar_products?id=in.${ids.join(",")}&department=is.null`,
    {
      method: "PATCH",
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ department: dept }),
    },
  );
  if (!res.ok) throw new Error(`write failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

const byDept = new Map<string, { ids: string[]; titles: string[] }>();
let scanned = 0;
for (let offset = 0; ; offset += PAGE) {
  const rows = await readBlank(offset);
  if (!rows.length) break;
  scanned += rows.length;
  for (const r of rows) {
    const dept = guessBazaarDepartment(r.title);
    if (!dept) continue;
    const bucket = byDept.get(dept) ?? { ids: [], titles: [] };
    bucket.ids.push(r.id);
    if (bucket.titles.length < 3) bucket.titles.push(r.title.slice(0, 60));
    byDept.set(dept, bucket);
  }
  if (rows.length < PAGE) break;
}

const plan = [...byDept.entries()].sort((a, b) => b[1].ids.length - a[1].ids.length);
const total = plan.reduce((n, [, b]) => n + b.ids.length, 0);
console.log(`Published items with no department: ${scanned}`);
console.log(`Would be filled: ${total}   Left blank (no clear signal): ${scanned - total}`);
for (const [dept, b] of plan) console.log(`  ${dept.padEnd(18)} ${String(b.ids.length).padStart(4)}   e.g. ${b.titles.join(" | ")}`);

if (!apply) {
  console.log("\nDry run only — nothing was written. Add --apply to fill the blanks.");
  process.exit(0);
}

for (const [dept, b] of plan) {
  for (let i = 0; i < b.ids.length; i += 200) {
    await writeDepartment(dept, b.ids.slice(i, i + 200));
  }
  console.log(`filled ${dept}: ${b.ids.length}`);
}
console.log(`Done. ${total} items filled; items that already had a department were not read or changed.`);
