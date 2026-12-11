-- Production switch-off for step 5. Closes the entry points so no new presence, disconnection record, reminder or
-- explanation is written; every record, setting and explanation is kept, and timesheets keep reading them.
REVOKE EXECUTE ON FUNCTION public.staff_presence_beat(uuid, boolean, boolean), public.staff_inactivity_begin(text, uuid, integer, timestamptz), public.staff_idle_request_review(uuid, text),
  public.owner_idle_review_decide(uuid, boolean, text), public.owner_time_set_activity_settings(integer, integer, integer) FROM authenticated;
