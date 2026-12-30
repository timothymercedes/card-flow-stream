// Server-only text messages through the Twilio connection. Nothing is sent, and nothing is claimed sent,
// until a Twilio connection and a sending number are configured for this project.
import { OUTBOUND_BLOCKED_REASON, outboundBlocked } from "@/lib/teamTestEnvironment";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/twilio";

export function smsConfigured(): boolean {
  return !!(process.env["LOVABLE_API_KEY"] && process.env["TWILIO_API_KEY"] && process.env["TWILIO_FROM_NUMBER"]);
}

export async function sendSms(to: string, body: string): Promise<{ sent: boolean; reason?: string }> {
  if (outboundBlocked(process.env)) return { sent: false, reason: OUTBOUND_BLOCKED_REASON };
  // A preview works on the real member records: a text from there would reach a real phone.
  { const { previewOnLiveRecords, PREVIEW_NOT_SENT_REASON } = await import("@/lib/paymentClients.server"); if (previewOnLiveRecords()) return { sent: false, reason: PREVIEW_NOT_SENT_REASON }; }
  if (!smsConfigured()) return { sent: false, reason: "not_configured" };
  if (!/^\+[1-9]\d{7,14}$/.test(to)) return { sent: false, reason: "invalid_number" };
  const res = await fetch(`${GATEWAY_URL}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env["LOVABLE_API_KEY"]}`,
      "X-Connection-Api-Key": process.env["TWILIO_API_KEY"]!,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: to, From: process.env["TWILIO_FROM_NUMBER"]!, Body: `${body.slice(0, 280)}\nReply STOP to opt out.` }),
  });
  if (!res.ok) {
    console.error(`SMS send failed [${res.status}]: ${(await res.text()).slice(0, 300)}`);
    return { sent: false, reason: `provider_${res.status}` };
  }
  return { sent: true };
}
