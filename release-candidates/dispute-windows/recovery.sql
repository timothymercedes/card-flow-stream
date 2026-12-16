-- Switch the periods off; every record is kept.
ALTER TABLE public.disputes DISABLE TRIGGER zz_dispute_window_open;
ALTER TABLE public.disputes DISABLE TRIGGER a_dispute_window_on_party_input;
ALTER TABLE public.dispute_initial_decisions DISABLE TRIGGER a_dispute_window_gate_decision;
