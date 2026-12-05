-- Throwaway stubs shaped from read-only live metadata (Dec 5 2026). Never run against the shared database.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT auth.uid() IS NOT NULL $$;
CREATE TABLE public.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_user uuid NOT NULL, to_user uuid NOT NULL, status text NOT NULL DEFAULT 'pending',
  cash_amount numeric DEFAULT 0, cash_direction text DEFAULT 'none', message text, parent_trade_id uuid, created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(), completed_at timestamptz, from_carrier text, from_tracking text, from_shipped_at timestamptz,
  to_carrier text, to_tracking text, to_shipped_at timestamptz, from_received_at timestamptz, to_received_at timestamptz,
  CONSTRAINT trades_distinct_users CHECK (from_user <> to_user));
CREATE TABLE public.trade_items (trade_id uuid, owner_side text, owner_id uuid, vault_card_id uuid);
CREATE TABLE public.trade_issues (id uuid DEFAULT gen_random_uuid(), trade_id uuid, reporter_id uuid, body text, resolved_at timestamptz);
CREATE TABLE public.trade_card_locks (vault_card_id uuid, trade_id uuid, owner_id uuid);
CREATE FUNCTION public.grant_user_xp(uuid,int,text,text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.unlock_achievement(uuid,text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
-- Live grants: members may only read.
GRANT SELECT ON public.trades TO anon, authenticated;
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;
-- Live policies, verbatim.
CREATE POLICY "Trade participants view" ON public.trades FOR SELECT TO authenticated USING ((auth.uid() = from_user) OR (auth.uid() = to_user));
CREATE POLICY "Users create trades" ON public.trades FOR INSERT TO authenticated WITH CHECK (auth.uid() = from_user);
CREATE POLICY "Trade participants update" ON public.trades FOR UPDATE TO authenticated USING ((auth.uid() = from_user) OR (auth.uid() = to_user));
CREATE POLICY "Workflow writes only INSERT" ON public.trades AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
CREATE POLICY "Workflow writes only UPDATE" ON public.trades AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
CREATE POLICY "Workflow writes only DELETE" ON public.trades AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
