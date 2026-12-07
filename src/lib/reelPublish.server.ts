// Server gate for posting Reels. Publishing stays closed in code until the ratings, automatic
// monitoring and Admin review records exist and the owner approves them; an environment setting
// alone must never open it, because a Reel may not be saved without its PG-13 / R rating.
export const REEL_PUBLISHING_CLOSED = "Posting Reels isn't open yet. It opens once video ratings and review are approved. Your video was not uploaded.";
export const reelPublishingOpen = (): boolean => false;
export type ReelBeginResult = { ok: true; post_id: string; media_id: string; object_path: string } | { ok: false; reason: string };
export type ReelStepResult = { ok: true } | { ok: false; reason: string };
export const reelClosed = () => ({ ok: false as const, reason: REEL_PUBLISHING_CLOSED });
