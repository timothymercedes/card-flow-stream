-- Production switch-off: the check stops running; every decision record stays.
ALTER TABLE public.dispute_initial_decisions DISABLE TRIGGER a_dispute_decision_no_party;
ALTER TABLE public.dispute_appeal_decisions DISABLE TRIGGER a_dispute_decision_no_party;
