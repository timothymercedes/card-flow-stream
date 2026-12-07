/** Where the phone Profile tab goes: always the signed-in member's own profile, never a fixed name. */
export type ProfileTabTarget =
  | { kind: "profile"; username: string }
  | { kind: "setup" }
  | { kind: "signin" };

export function profileTabTarget(signedIn: boolean, username: string | null | undefined): ProfileTabTarget {
  if (!signedIn) return { kind: "signin" };
  const name = username?.trim();
  return name ? { kind: "profile", username: name } : { kind: "setup" };
}

/** Lit only on the member's own profile (or their account page while they have no profile name yet). */
export function profileTabActive(pathname: string, signedIn: boolean, username: string | null | undefined): boolean {
  if (!signedIn) return false;
  let path = pathname;
  try { path = decodeURIComponent(pathname); } catch { /* keep the raw path */ }
  path = path.replace(/\/+$/, "") || "/";
  const name = username?.trim().toLowerCase();
  if (name && path.toLowerCase() === `/@${name}`) return true;
  return path === "/profile";
}
