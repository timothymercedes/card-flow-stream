# Member activity status (Owner requirement 18)

Status: prepared and rehearsed Dec 18 2026. NOT applied to the live database. Needs the Owner's approval, and is
applied together with the release that contains the app change.

What it adds
- `member_activity_settings` (chosen audience, private channel name) and `member_activity_sessions` (one row per
  signed-in device). Browsers can neither read nor write either table.
- Replaces `touch_presence` and `dm_presence` with the same names and answers, so the released app keeps working.
- `member_activity`, `my_activity_visibility`, `set_activity_visibility`, `activity_sign_out`, `member_live_now`.
- One read rule on the live-update service: a member hears a channel only while they may see its owner's activity.
- Five triggers that can never block their action: a block, an unfollow, a profile's audience change, a
  deactivation, a public show starting or ending.

Rules: green under 150 seconds since a device last reported, yellow until 15 minutes, gray after. Hidden members
have no row (no indicator, never "offline"). Without a choice: Everyone for a public profile, followers for a
private one; an earlier "Show when I'm online" switched off stays Nobody. The LIVE badge ignores the setting.

Rehearsal: `bash run.sh` on a throwaway local database, 60 checks (rehearsal-output.txt). It compares the two
replaced steps with hashes read from the live database (live-hashes.txt).

Apply order: apply.sql, then regenerate types, then release. With the release also add both tables to the account
deletion list (src/lib/accountDeletion.server.ts); they do not exist before, so they are not listed yet.
Switch-off: recovery.sql (restores the two earlier steps exactly, removes triggers and the channel rule, keeps rows).

Not proven by the rehearsal: the real live-update service (the rehearsal records what would be sent), two real
devices, and the cost at real traffic (one small message per active member per minute to people viewing them).
