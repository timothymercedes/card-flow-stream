-- Order postage privacy (Jan 2 2027). Needs the Owner's approval: shared live database.
-- Run ONLY after the screens that no longer list these two columns are published (version after 478427c4):
-- a screen that still lists them has its whole order read refused once this runs.
--
-- Signed-in members (buyers, sellers, staff browsers) can no longer read what a label cost or the shipping margin
-- from orders, whatever the values are. Every other column, every row rule, every trigger and every row is untouched.
-- The server, scheduled jobs and the owner accounting functions keep reading both. Safe to run twice.
-- Undo with rollback.sql.
REVOKE SELECT (label_cost_cents, shipping_margin_cents) ON public.orders FROM authenticated;
