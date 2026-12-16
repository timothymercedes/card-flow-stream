-- Production switch-off. Keeps every number, exclusion and history record; only stops new numbers from being given.
UPDATE public.early_member_settings SET assigning = false;
ALTER TABLE public.profiles DISABLE TRIGGER early_member_on_profile;
REVOKE EXECUTE ON FUNCTION public.early_member_check() FROM authenticated;
