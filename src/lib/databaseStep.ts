import { supabase } from "@/integrations/supabase/client";

/**
 * Calls a database step that belongs to a security patch still awaiting approval. The live database may not
 * have the step yet, so callers must check `isMissingDatabaseStep` and only then use their earlier behaviour;
 * any other error is a real refusal and must be shown, never bypassed.
 */
export type DatabaseStepError = { code?: string; message?: string } | null;

type LooseRpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DatabaseStepError }>;

/** True only when the step is not installed (function not found). */
export function isMissingDatabaseStep(error: DatabaseStepError): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883";
}

export async function callDatabaseStep<T>(fn: string, args: Record<string, unknown>): Promise<{ data: T | null; error: DatabaseStepError }> {
  // Read through an untyped view of the client: resolving the typed `rpc` signature over every database step is too deep for the type checker.
  const client = supabase as unknown as { rpc: LooseRpc };
  const { data, error } = await client.rpc(fn, args);
  return { data: (data ?? null) as T | null, error };
}

/** The database's own sentence when it refuses, without internal prefixes; a fallback when there is none. */
export function databaseStepMessage(error: DatabaseStepError, fallback: string): string {
  const text = (error?.message ?? "").trim();
  if (!text || /permission denied|violates|syntax|function|relation|column/i.test(text)) return fallback;
  return text;
}
