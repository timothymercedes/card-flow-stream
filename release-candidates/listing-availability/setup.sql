-- Rehearsal-only: the structure snapshot carries triggers for orders only. These two are recreated exactly as they
-- exist on the live site (definitions read from the live database on Dec 8 2026) so offer and bid refusals are tested
-- against the real rule; run.sh proves the function behind them matches the live one. Nothing here is part of the candidate.
CREATE TRIGGER trg_bids_reject_closed BEFORE INSERT ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION listing_reject_if_closed();
CREATE TRIGGER trg_offers_reject_closed BEFORE INSERT ON public.offers FOR EACH ROW EXECUTE FUNCTION listing_reject_if_closed();
