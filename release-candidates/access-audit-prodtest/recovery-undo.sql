-- Reverses recovery.sql. Production testing stays off until the Owner switches it on in the Production Testing Center.
GRANT EXECUTE ON FUNCTION public.staff_access_open(text, uuid, text, text), public.staff_access_check(uuid, boolean), public.staff_access_end(uuid, text),
  public.production_test_update(boolean, integer, integer, integer, integer, text), public.production_test_overview() TO authenticated;
