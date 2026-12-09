-- Rehearsal only: moves two negotiations past their deadline, as time would.
SET session_replication_role = replica; UPDATE public.offers SET expires_at = now() - interval '1 minute' WHERE id IN ('00000000-0000-0000-0000-000000003243', '00000000-0000-0000-0000-000000003244'); SET session_replication_role = DEFAULT;
