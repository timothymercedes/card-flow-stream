-- Removes everything schema.sql adds. Existing tables, policies and functions were never changed.
-- This also removes any timesheet records made since, so export them first if they must be kept.
DROP FUNCTION IF EXISTS public.owner_time_shift_detail(uuid), public.owner_time_decide(uuid, boolean, text), public.owner_time_corrections(text), public.owner_time_shifts(timestamptz, timestamptz),
  public.staff_time_request_correction(uuid, timestamptz, timestamptz, text), public.staff_time_my_corrections(), public.staff_time_my_shifts(timestamptz, timestamptz), public.staff_activity_ping(boolean),
  public.staff_break_end(), public.staff_break_start(), public.staff_clock_out(), public.staff_clock_in(), public.staff_time_acknowledge(integer), public.staff_time_status(),
  public.staff_time_shift_json(public.staff_shifts), public.staff_time_owner(), public.staff_time_me(), public.staff_time_role(uuid), public.staff_time_policy_version();
DROP TABLE IF EXISTS public.staff_time_corrections, public.staff_shift_activity, public.staff_shift_breaks, public.staff_shifts, public.staff_time_policy_acks;
DROP FUNCTION IF EXISTS public.staff_time_guard();
