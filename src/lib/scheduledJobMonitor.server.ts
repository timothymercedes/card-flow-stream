/**
 * Run history for scheduled endpoints (server only).
 * Wraps a POST handler: after the handler finishes it logs one line and, when the
 * scheduled_job_runs table exists, saves one row (job, start, duration, status, summary).
 * The scheduler stops waiting after 5 seconds, so its own record shows long jobs as
 * "timed out" even when they finish; this row is the proof that the work completed.
 * Refused callers (401) are never recorded, so an outsider cannot fill the history.
 * Monitoring never changes the handler's answer and never throws.
 */
import { summarizeJobBody } from "@/lib/scheduledJobHealth";

type Ctx = { request: Request };
let tableMissing = false;

async function save(row: { job: string; started_at: string; duration_ms: number; http_status: number; ok: boolean; summary: string }) {
  if (tableMissing) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).from("scheduled_job_runs").insert(row);
    // 42P01 / PGRST205: the table is a review candidate that may not be applied yet.
    if (error && (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST204")) tableMissing = true;
    else if (error) console.error(`[scheduled-job] ${row.job} history not saved: ${error.code ?? "error"}`);
    // Keep 30 days; cleaned up now and then by whichever run draws the short straw (no extra schedule).
    else if (Math.random() < 0.002) await (supabaseAdmin as any).rpc("purge_scheduled_job_runs");
  } catch (e) {
    console.error(`[scheduled-job] ${row.job} history not saved: ${(e as Error).name}`);
  }
}

export function monitorScheduledJob<C extends Ctx>(job: string, handler: (ctx: C) => Promise<Response> | Response): (ctx: C) => Promise<Response> {
  return async (ctx: C) => {
    const started = Date.now();
    let res: Response;
    try {
      res = await handler(ctx);
    } catch (e) {
      const ms = Date.now() - started;
      console.error(`[scheduled-job] ${job} threw after ${ms}ms: ${(e as Error).name}`);
      await save({ job, started_at: new Date(started).toISOString(), duration_ms: ms, http_status: 500, ok: false, summary: summarizeJobBody(`threw: ${(e as Error).message ?? ""}`) });
      throw e;
    }
    if (res.status === 401) return res;
    const ms = Date.now() - started;
    let summary = "";
    try { summary = summarizeJobBody(await res.clone().text()); } catch { summary = ""; }
    // A 200 whose body says ok:false still counts as a failed run.
    const ok = res.status >= 200 && res.status < 300 && !/"ok"\s*:\s*false/.test(summary);
    console.log(`[scheduled-job] ${job} status=${res.status} ok=${ok} ms=${ms}${ms > 5000 ? " (finished after the scheduler's 5s wait)" : ""}`);
    await save({ job, started_at: new Date(started).toISOString(), duration_ms: ms, http_status: res.status, ok, summary });
    return res;
  };
}

/** Test hook: forget that the table was missing. */
export function resetScheduledJobMonitorForTests() { tableMissing = false; }
