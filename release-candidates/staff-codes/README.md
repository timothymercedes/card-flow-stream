# Personal staff authorization codes (candidate, not applied)

One private code per staff account (Owner, Admin, Moderator, Support). Nothing here has been run against the
shared database. `bash run.sh` rehearses everything on a throwaway local database built from the
structure-only snapshot (no live rows) and prints every check.

## What applying `schema.sql` would add
- `staff_auth_codes`: one row per staff account holding only a salted bcrypt hash, the wrong-try count and
  the end time of any temporary pause.
- `staff_auth_unlocks`: which signed-in sessions have entered their code (12 hours, removed on reset or change).
- `staff_auth_code_events`: append-only security history (account, who acted, event, role, pause length, time).
  It never holds a code, a device fingerprint or a network address.
- Functions `staff_code_status / set / verify / recover / lock / unlocked` for staff and
  `staff_code_overview / events / owner_reset` for the Owner. Staff and the Owner cannot read or write the
  tables directly; only these functions can.

It changes no existing table, column, policy, function, grant or trigger (the rehearsal fingerprints them
before and after).

## Rules it enforces
- A code only works for the signed-in account it belongs to, and only while that account holds a staff role
  (read fresh from `user_roles` on every call). It never raises a role.
- Creating a code needs the authenticator-app step. Entered twice, 8-72 characters, at least 4 different ones.
- Wrong tries: 3rd = 1 minute pause, 4th = 5, 5th = 15, 6th = 30, 7th and later = 60. Never permanent.
  The count clears on success or after a quiet day.
- Forgot code: confirm the authenticator app again, then set a new code within 10 minutes.
- Owner reset: cancels the code and every unlocked session at once, needs a reason, is recorded, notifies
  the person. The Owner never sees or sets a code and cannot reset their own this way.
- Removing a staff role locks every open session immediately; a reinstated person must create a new code.

## App behaviour before and after
The app code is already in place and inert: while these functions do not exist the staff area opens with
sign-in plus the authenticator app, exactly as today. Once applied, the staff area also asks for the code.
There is no shared, default or fallback code anywhere.

## Risks to weigh before approving
- Every staff member, the Owner included, must have the authenticator app working to create a code. An Owner
  who loses both the authenticator and the code needs account recovery through sign-in support.
- Only the staff portal screen and the Owner panel check the unlock today. Individual staff operations elsewhere
  still rely on their existing role checks until each is passed through `assertStaffCodeUnlocked`.
- `notify_user` decides whether the reset notice is delivered according to the person's alert settings; the
  staff area also tells them on their next visit.
- Roll back with `rollback.sql` (rehearsed: removes everything added, leaves the rest identical).
