-- Production switch-off. Keeps every record. Production testing goes off and the new entry points close:
-- restricted sections then stay locked for staff (the app shows "could not be recorded, so nothing was shown").
UPDATE public.production_test_settings SET enabled = false, updated_at = now() WHERE id;
REVOKE EXECUTE ON FUNCTION public.staff_access_open(text, uuid, text, text), public.staff_access_check(uuid, boolean), public.staff_access_end(uuid, text),
  public.production_test_update(boolean, integer, integer, integer, integer, text), public.production_test_overview() FROM authenticated;
