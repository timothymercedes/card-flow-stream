/** Profile sharing exposes a destination, never content or a reusable media credential. */
export function canonicalProfileUrl(username: string): string {
  const name = username.trim().toLowerCase();
  if (!/^[a-z0-9_.]{1,40}$/.test(name)) throw new Error('Invalid profile username');
  return `https://pullbidlive.com/@${encodeURIComponent(name)}`;
}