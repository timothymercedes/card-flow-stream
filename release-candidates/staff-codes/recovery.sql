-- Production switch-off for personal staff access codes (migration 0180). Keeps every record: codes, unlocked
-- sessions, the permanent history and reset requests, and the guard that keeps the history unchangeable.
-- With the entry points gone the staff area falls back to sign-in plus the authenticator app, as before 0180.
-- Undo: run the CREATE FUNCTION statements and the final REVOKE/GRANT of schema.sql again.
DROP FUNCTION IF EXISTS public.staff_code_events(integer), public.staff_code_overview(), public.staff_code_owner_reset(uuid, text),
  public.staff_code_owner_decide_reset(bigint, boolean, text), public.staff_code_reset_requests(), public.staff_code_request_reset(),
  public.staff_auth_cancel_code(uuid, uuid, text, text), public.staff_auth_require_owner(), public.staff_code_lock(), public.staff_code_recover(text, text),
  public.staff_code_verify(text), public.staff_code_set(text, text, text), public.staff_code_status(), public.staff_code_unlocked(), public.staff_auth_totp_age(),
  public.staff_auth_store(uuid, text), public.staff_auth_attempt(uuid, text, text), public.staff_auth_log(uuid, text, text, integer),
  public.staff_auth_code_problem(text, text), public.staff_auth_lock_minutes(integer), public.staff_auth_code_valid(uuid), public.staff_auth_role(uuid);
