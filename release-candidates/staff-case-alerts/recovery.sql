-- Switch-off that keeps every record: phone alerts stop and resolved cases no longer clear bell notices.
-- Bell notices themselves keep working through the same steps.
ALTER TABLE public.order_staff_exceptions DISABLE TRIGGER trg_staff_case_clear_exception;
ALTER TABLE public.order_cancellations DISABLE TRIGGER trg_staff_case_clear_cancellation;
ALTER TABLE public.order_returns DISABLE TRIGGER trg_staff_case_clear_return;
REVOKE EXECUTE ON FUNCTION public.staff_case_push_claim(integer) FROM service_role;
