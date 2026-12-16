// Server-written record of the provider inputs this app created for each member.
// Caller-editable profile/stream links never authorize a provider request alone.
export async function issuedToCaller(userId: string, liveInputId: string): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key || !/^[a-f0-9]{32}$/i.test(liveInputId)) return false;
  const res = await fetch(`${url}/rest/v1/stream_input_issuance?select=user_id&live_input_id=eq.${encodeURIComponent(liveInputId.toLowerCase())}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!res?.ok) return false;
  const rows = await res.json().catch(() => null);
  return Array.isArray(rows) && rows.some((row) => row?.user_id === userId);
}

export async function recordIssuance(userId: string, liveInputId: string): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return false;
  const res = await fetch(`${url}/rest/v1/stream_input_issuance`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ live_input_id: liveInputId.toLowerCase(), user_id: userId }), signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  return !!res?.ok;
}
