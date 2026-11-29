/** Email existence and throttling are never observable in the success response. */
export async function recordBetaRequest(db: any, input: { email: string; name: string | null; role: string; message: string | null; ip_hash: string; user_agent: string | null }, now = Date.now()) {
  const ip = await db.from("beta_access_requests").select("id", { count: "exact", head: true })
    .eq("ip_hash", input.ip_hash).gte("created_at", new Date(now - 3600000).toISOString());
  if (ip.error) throw new Error("Request unavailable.");
  if ((ip.count ?? 0) >= 10) return { ok: true as const };
  const recent = await db.from("beta_access_requests").select("id")
    .eq("email", input.email).gte("created_at", new Date(now - 86400000).toISOString()).limit(1).maybeSingle();
  if (recent.error) throw new Error("Request unavailable.");
  if (!recent.data) {
    const result = await db.from("beta_access_requests").insert(input);
    if (result.error) throw new Error("Request unavailable.");
  }
  return { ok: true as const };
}