-- Live state read Dec 5 2026: row security on (not forced); anon, authenticated and service_role each hold
-- every table privilege on orders and no column-level grants exist. Other tables get the same broad grants
-- here so that only their own row rules could refuse a statement.
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
