import { createHmac } from "crypto";
/** Database-held counters survive worker changes and concurrent requests; never store raw identities. */
export async function claimPublicAction(db: any, namespace: string, subject: string, maximum: number): Promise<boolean> {
  const pepper = process.env["LOVABLE_API_KEY"];
  if (!pepper || !subject) return false;
  const key = createHmac("sha256", pepper).update(`${namespace}:${subject.toLowerCase().trim()}`).digest("hex");
  const result = await db.rpc("claim_security_request", { _key_hash: key, _max: maximum, _seconds: 3600 });
  return !result.error && result.data === true;
}
