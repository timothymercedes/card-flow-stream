-- Production switch-off. Keeps every application, founder, classification, limit and audit line.
-- Closes applications and removes the entry points for applying, inviting and deciding; Owner management of existing founders stays.
UPDATE public.founder_program_settings SET enrollment_open = false, update_reason = 'enrollment package switched off' WHERE id;
REVOKE ALL ON FUNCTION public.founder_apply(uuid, text[], uuid[], text, integer, jsonb, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.founder_invite(uuid, uuid, text, bigint, text, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.founder_answer_invite(uuid, text[], uuid[], boolean, integer, jsonb, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.founder_decide_application(uuid, uuid, text, text, text, bigint, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
