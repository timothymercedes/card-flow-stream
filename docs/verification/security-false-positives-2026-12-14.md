# Deep-scan items kept as intended behaviour (2026-12-14)
1. Seller name in going-live alerts — notifyGoingLive checks the caller owns the stream; the name is the seller's public username, passed through safeAlertText (40 chars, no links/markup) and escapeHtml in email; recipients are only opted-in followers/bookmarkers.
2. Live-chat mention alerts — the caller must be the message author; max 5 mentions; opt-in preferences, quiet hours, blocks both ways and a 2-minute per-recipient cooldown (commNotify.server.ts).
3. Card price refresh — caller cannot supply values: data comes only from the Pokémon TCG API for the identical id (mismatch refused), stale > 24 h only, 30 refreshes/member/hour, active members only.
