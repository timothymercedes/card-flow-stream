/**
 * Who may receive a sign-in email from a backend outside production (the Team Testing copy).
 * Owner rule (Dec 15 2026): registration confirmation, password recovery and email-change confirmation go to
 * any real member; every other sign-in email stays limited to the authorized test recipients.
 * Made-up test addresses (reserved .invalid/.test/.example names) are never mailed.
 */
const OPEN_ACTIONS = new Set(["signup", "recovery", "email_change"]);

export function testBackendAuthEmailAllowed(action: string, email: string, listed: boolean): boolean {
  const to = email.trim().toLowerCase();
  if (/\.(invalid|test|example|localhost)$/.test(to) || /@example\.(com|org|net)$/.test(to)) return false;
  return listed || OPEN_ACTIONS.has(action);
}
