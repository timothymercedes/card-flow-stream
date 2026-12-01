// Server-only minimal Shippo client for background registrations.
export function shippoCarrierToken(carrier: string): string | null {
  const c = carrier.toLowerCase().replace(/[^a-z]/g, "");
  if (c.includes("usps") || c.includes("postal")) return "usps";
  if (c.includes("ups")) return "ups";
  if (c.includes("fedex")) return "fedex";
  if (c.includes("dhl")) return "dhl_express";
  return null;
}

export async function registerShippoTrack(carrier: string, trackingNumber: string, metadata: string): Promise<boolean> {
  const key = process.env.SHIPPO_API_KEY;
  const token = shippoCarrierToken(carrier);
  if (!key || !token) return false;
  try {
    const res = await fetch("https://api.goshippo.com/tracks/", {
      method: "POST",
      headers: { Authorization: `ShippoToken ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ carrier: token, tracking_number: trackingNumber, metadata }),
    });
    return res.ok;
  } catch { return false; }
}

/** Current state of a carrier label refund (QUEUED, PENDING, SUCCESS or ERROR). Null when unreachable. */
export async function getShippoRefund(refundId: string): Promise<{ status?: string } | null> {
  const key = process.env.SHIPPO_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`https://api.goshippo.com/refunds/${encodeURIComponent(refundId)}`, {
      headers: { Authorization: `ShippoToken ${key}` },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { status?: string };
    return { status: body?.status };
  } catch { return null; }
}
