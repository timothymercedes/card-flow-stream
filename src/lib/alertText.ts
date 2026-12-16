// Seller-written text (stream titles, usernames) goes into push/email alerts
// sent to other users. Reduce it to short plain text: no control characters,
// no links or domains, no markup, bounded length.
export function safeAlertText(input: unknown, max = 80): string {
  // Bound work before any regular expression; an unterminated tag must not
  // scan an unbounded seller-written title for every recipient.
  let s = typeof input === "string" ? input.slice(0, 2048) : "";
  s = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ");
  s = s.replace(/<[^>]*>/g, " ");
  s = s.replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ");
  s = s.replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|app|xyz|me|ly|gg|link|info|biz|site|shop|store|live)\b\S*/gi, " ");
  s = s.replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
  if (s.length > max) s = s.slice(0, max - 1).trimEnd() + "…";
  return s;
}
