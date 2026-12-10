# Personal staff access codes (APPLIED LIVE Dec 10 2026 as migration 0180, owner-approved; body identical to schema.sql)

One private code per staff account (Owner, Admin, Moderator, Support). schema.sql was applied to the shared database as migration 0180 after the rehearsal below. `bash run.sh` rehearses everything on a throwaway local database built from the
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
- A code is exactly six digits, entered twice, with at least 3 different digits and no simple run (123456 and the like). Creating one needs the signed-in staff account only; the portal no longer demands an authenticator app.
- Wrong tries: 3rd = 1 minute pause, 4th = 5, 5th = 15, 6th = 30, 7th and later = 60. Never permanent.
  The count clears on success or after a quiet day.
- Forgot code: the staff member sends a reset request (`staff_auth_reset_requests`, one waiting at a time, three a day). Nothing changes until the Owner approves; the Owner may decline. Approval cancels the old code and every unlocked session, is recorded with a reason, and the person then creates a new code. Only the Owner's own forgotten code is replaced by confirming the Owner's authenticator app (nobody else can approve the Owner).
- Owner reset: cancels the code and every unlocked session at once, needs a reason, is recorded, notifies
  the person. The Owner never sees or sets a code and cannot reset their own this way.
- Removing a staff role locks every open session immediately; a reinstated person must create a new code.

## App behaviour before and after
The app code is already in place and inert: while these functions do not exist the staff area opens with
sign-in plus the authenticator app, exactly as today. Once applied, the staff area asks for the personal code instead; an
authenticator code is then asked only from accounts that switched two-step sign-in on themselves.
There is no shared, default or fallback code anywhere.

## Risks to weigh before approving
- A six-digit code is weaker than an authenticator app; the lockouts (3 free tries, then 1 to 60 minute pauses) are what
  protect it. The Owner should keep the authenticator app: an Owner who loses both it and the code is locked out of the portal.
- Only the staff portal screen and the Owner panel check the unlock today. Individual staff operations elsewhere
  still rely on their existing role checks until each is passed through `assertStaffCodeUnlocked`.
- `notify_user` decides whether the reset notice is delivered according to the person's alert settings; the
  staff area also tells them on their next visit.
- `rollback.sql` is rehearsal-only now that live records exist (it deletes them). Switch off in production only with
  `recovery.sql`: it removes the entry points and keeps every record and the history guard; the staff area then falls
  back to the authenticator app. Notices use the accepted `system` kind and never block a reset when they fail.
