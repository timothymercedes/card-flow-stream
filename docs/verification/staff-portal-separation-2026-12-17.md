# Staff Portal and member privacy separation — Dec 17 2026

Environment: preview (shared database), not published.

## Change
- Regular profile page: a staff member gets the same answer as any member; the staff form and the staff-only locked view are gone from that read.
- Staff Portal → Support → Member profile (/admin/member-profile): staff code gate, then for a private profile the recorded business reason, then the profile; closes after 30 minutes idle.
- Photos and videos: staff-level access is granted only when the request names its own recorded access and the database confirms it belongs to the caller, is for that member and is still open.
- The server now also requires the personal staff code before a private profile opens.

## Evidence
- src/test/staffPortalSeparation.test.ts: Owner, Admin, Moderator, Support each (regular view equals a member's; no photo while a portal access is open; photo only with the named, confirmed access). Pass.
- Screen, Admin account, 1280 and 390 wide: private profile on the regular site shows no staff form; portal page accepts the Admin and asks for the personal code. Pass.
- Not exercised: entering a real staff code, the reason form, the granted view and its photos; Moderator and Support on screen.

## Audit of other areas (not changed; need a database change and Owner approval)
1. Posts and Stories of deactivated accounts are visible to Admin/Owner on every page (database rule).
2. With the staff code unlocked, Admin/Owner can read full member account rows from any page (database rule "Admins read profiles").
3. The database step staff_access_open does not require the staff code for private profiles; the server function does.
Live-show "staff" controls are the show's own team, not platform staff, and were left alone.
