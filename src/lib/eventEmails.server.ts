// Server-only sender for the event emails. Each feature's own server handler calls it after its real work;
// it reads the member's choices and address itself and never throws, so an email problem cannot undo the feature.
import { EVENT_EMAILS, eventEmailAllowed, eventEmailKey, type EventEmailKind } from "./eventEmails";

type Db = any;
export type EventEmail = { eventId: string; headline?: string; detail?: string; reference?: string; path?: string; /** Send here instead of the saved profile address (verified by the caller). */ to?: string };
export type EventEmailResult = { sent: boolean; reason?: "preferences" | "no_address" | "not_delivered" | "error" };

export async function sendEventEmail(db: Db, userId: string, kind: EventEmailKind, e: EventEmail): Promise<EventEmailResult> {
  try {
    if (EVENT_EMAILS[kind].category !== null) {
      const { data: prefs } = await db.from("notification_preferences").select("email_enabled, cat_orders, cat_seller, cat_system").eq("user_id", userId).maybeSingle();
      if (!eventEmailAllowed(kind, prefs)) return { sent: false, reason: "preferences" };
    }
    let to = e.to ?? null;
    if (!to) { const { data: p } = await db.from("profiles").select("email").eq("id", userId).maybeSingle(); to = p?.email ?? null; }
    if (!to) return { sent: false, reason: "no_address" };
    const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
    const templateData = Object.fromEntries(Object.entries({ headline: e.headline, detail: e.detail, reference: e.reference, path: e.path }).filter(([, v]) => !!v));
    const r = await sendTemplateEmail(EVENT_EMAILS[kind].template, to, { templateData, idempotencyKey: eventEmailKey(kind, e.eventId, userId) });
    return r.sent ? { sent: true } : { sent: false, reason: "not_delivered" };
  } catch (err) {
    console.error("[event-email]", kind, (err as Error)?.message);
    return { sent: false, reason: "error" };
  }
}
