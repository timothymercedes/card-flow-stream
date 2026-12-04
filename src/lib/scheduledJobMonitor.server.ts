/**
 * Run history for scheduled endpoints (server only).
 * Wraps a POST handler: when the scheduled_job_runs table exists it opens one row as the run
 * starts and closes it (duration, status, summary) when the handler finishes; a row left open is
 * a run that was cut off. It also logs one line per finished run.
 * The scheduler stops waiting after 5 seconds, so its own record shows long jobs as
 * "timed out" even when they finish; this row is the proof that the work completed.
 * Refused callers (401) are never recorded, so an outsider cannot fill the history.
 * Monitoring never changes the handler's answer and never throws.
 */
import { summarizeJobBody } from "@/lib/scheduledJobHealth";
import { requireCronSecret } from "@/lib/cron-auth.server";

type Ctx = { request: Request };
type Done = { job: string; started_at: string; finished_at: string; duration_ms: number; http_status: number; ok: boolean; summary: string };
let tableMissing = false;
// 42P01 / PGRST205 / PGRST204: the table is a review candidate that may not be applied yet.
const absent = (e: { code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST204");

/** Opens the run's row when it starts, so a run that is cut off before finishing still leaves a trace. */
async function open(job: string, startedAt: string): Promise<number | null> {
  if (tableMissing) return null;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).from("scheduled_job_runs").insert({ job, started_at: startedAt }).select("id").single();
    if (absent(error)) tableMissing = true;
    return error ? null : Number((data as { id: number }).id);
  } catch { return null; }
}

async function save(row: Done, openId: number | null) {
  if (tableMissing) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const t = (supabaseAdmin as any).from("scheduled_job_runs");
    const { error } = openId != null
      ? await t.update({ finished_at: row.finished_at, duration_ms: row.duration_ms, http_status: row.http_status, ok: row.ok, summary: row.summary }).eq("id", openId).is("finished_at", null)
      : await t.insert(row);
    if (absent(error)) tableMissing = true;
    else if (error) console.error(`[scheduled-job] ${row.job} history not saved: ${error.code ?? "error"}`);
    // Keep 30 days; cleaned up now and then by whichever run draws the short straw (no extra schedule).
    else if (Math.random() < 0.002) await (supabaseAdmin as any).rpc("purge_scheduled_job_runs");
  } catch (e) {
    console.error(`[scheduled-job] ${row.job} history not saved: ${(e as Error).name}`);
  }
}

export function monitorScheduledJob<C extends Ctx>(job: string, handler: (ctx: C) => Promise<Response> | Response): (ctx: C) => Promise<Response> {
  return async (ctx: C) => {
    const started = Date.now(), startedAt = new Date(started).toISOString();
    // Only a caller holding the scheduler's credential gets a row at the start, so an outsider can never
    // fill the history. This check records nothing else and never decides access: the handler still does.
    let trusted = false;
    try { trusted = requireCronSecret(ctx.request) === null; } catch { trusted = false; }
    const opening: Promise<number | null> = trusted ? open(job, startedAt) : Promise.resolve(null);
    // Never hold a job up for its own bookkeeping.
    await Promise.race([opening, new Promise((r) => setTimeout(r, 1500))]);
    const done = (ms: number, status: number, ok: boolean, summary: string): Done =>
      ({ job, started_at: startedAt, finished_at: new Date(started + ms).toISOString(), duration_ms: ms, http_status: status, ok, summary });
    let res: Response;
    try {
      res = await handler(ctx);
    } catch (e) {
      const ms = Date.now() - started;
      console.error(`[scheduled-job] ${job} threw after ${ms}ms: ${(e as Error).name}`);
      await save(done(ms, 500, false, summarizeJobBody(`threw: ${(e as Error).message ?? ""}`)), await opening);
      throw e;
    }
    const ms = Date.now() - started;
    const openId = await opening;
    if (res.status === 401) {
      // Refused by the handler after all (should not happen for a trusted caller): close the row as refused.
      if (openId != null) await save(done(ms, 401, false, "refused"), openId);
      return res;
    }
    let summary = "";
    try { summary = summarizeJobBody(await res.clone().text()); } catch { summary = ""; }
    // A 200 whose body says ok:false still counts as a failed run.
    const ok = res.status >= 200 && res.status < 300 && !/"ok"\s*:\s*false/.test(summary);
    console.log(`[scheduled-job] ${job} status=${res.status} ok=${ok} ms=${ms}${ms > 5000 ? " (finished after the scheduler's 5s wait)" : ""}`);
    await save(done(ms, res.status, ok, summary), openId);
    return res;
  };
}

/** Test hook: forget that the table was missing. */
export function resetScheduledJobMonitorForTests() { tableMissing = false; }
