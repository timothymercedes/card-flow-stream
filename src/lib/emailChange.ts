/** What stops an email-change request before anything is sent; null when it may go ahead. The sentence is shown to the member. */
export function emailChangeProblem(currentEmail: string, newEmail: string, password: string): string | null {
  const next = newEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(next) || next.length > 254) return "Enter a valid email address.";
  if (next === currentEmail.trim().toLowerCase()) return "That is already your email.";
  if (!password) return "Enter your current password to confirm it's you.";
  return null;
}
