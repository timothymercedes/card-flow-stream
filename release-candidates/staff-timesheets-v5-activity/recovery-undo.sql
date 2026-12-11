GRANT EXECUTE ON FUNCTION public.staff_presence_beat(uuid, boolean, boolean), public.staff_inactivity_begin(text, uuid, integer, timestamptz), public.staff_idle_request_review(uuid, text),
  public.owner_idle_review_decide(uuid, boolean, text), public.owner_time_set_activity_settings(integer, integer, integer) TO authenticated;
