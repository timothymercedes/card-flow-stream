export type MediaActor = { id: string; active: boolean; roles: string[] } | null;
export function currentStaff(actor: MediaActor, roles = ["owner", "admin", "moderator"]) {
  return !!actor?.active && actor.roles.some((r) => roles.includes(r));
}
export function claimMediaAllowed(actor: MediaActor, claim: { claimant_user_id: string; buyer_id: string | null; seller_id: string | null } | null) {
  return !!claim && !!actor?.active && (currentStaff(actor, ["owner", "admin"]) ||
    [claim.claimant_user_id, claim.buyer_id, claim.seller_id].includes(actor.id));
}
export function bazaarMediaAllowed(actor: MediaActor, store: { status: string; owner_id: string }, memberRole: string | null, publicAssociation: boolean) {
  if (store.status === "suspended") return false;
  if (store.status === "active" && publicAssociation) return true;
  return !!actor?.active && (store.owner_id === actor.id ||
    ["owner", "admin", "catalog", "fulfillment", "viewer"].includes(memberRole ?? "") || currentStaff(actor, ["owner", "admin"]));
}
export function storyMediaAllowed(actor: MediaActor, story: { user_id: string; deleted_at: string | null; retain_until: string | null; expires_at: string; moderation_status: string }, privacyAllowed: boolean, highlighted: boolean, review: boolean, now = Date.now()) {
  if (review) return currentStaff(actor) && (!story.deleted_at || Date.parse(story.retain_until ?? "") > now);
  if (story.deleted_at) return false;
  if (actor?.active && actor.id === story.user_id) return true;
  return story.moderation_status === "approved" && privacyAllowed && (Date.parse(story.expires_at) > now || highlighted);
}

export type MediaKind = "bazaar" | "story" | "claim";
export function mediaReference(kind: MediaKind, ref: string, review = false, reason = "") {
  let safe = ref;
  if (kind === "bazaar") {
    safe = storageObjectPath(ref, "bazaar-media") ?? ref;
    if (/^https?:\/\//i.test(safe)) {
      try { const u = new URL(safe); u.search = ""; u.hash = ""; safe = u.toString(); } catch { safe = ""; }
    }
  }
  return `/api/secure-media?kind=${kind}&ref=${encodeURIComponent(safe)}${review ? `&review=1&reason=${encodeURIComponent(reason.slice(0, 300))}` : ""}`;
}
export function storageObjectPath(value: string, bucket: string) {
  const buckets = ["bazaar-media", "stories", "insurance-evidence", "avatars", "listing-images", "personal-profile-media", "order-snapshots", "review-photos", "show-banners", "tutorials", "tutorial-videos", "vault-images"];
  if (!buckets.includes(bucket) || value.length > 4096) return null;
  // Legacy public/signed URLs are references only: never fetch them or their query tokens.
  const marker = `/storage/v1/object/`;
  let path = value;
  if (/^https?:\/\//i.test(value)) {
    try {
      const u = new URL(value);
      if (!u.pathname.startsWith(marker)) return null;
      const suffix = u.pathname.slice(marker.length);
      const prefix = ["public", "sign", "authenticated"].map(mode => `${mode}/${bucket}/`).find(candidate => suffix.startsWith(candidate));
      if (!prefix) return null;
      path = decodeURIComponent(suffix.slice(prefix.length));
    } catch { return null; }
  }
  if (!path || path.length > 500 || /[?\\\u0000-\u001f]/.test(path) || path.split("/").some((p) => !p || p === "." || p === "..")) return null;
  return path;
}