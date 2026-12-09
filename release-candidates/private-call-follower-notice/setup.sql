-- Throwaway rehearsal only: the minimum tables the notice step reads and writes.
CREATE TABLE public.profiles(id uuid primary key, username text);
CREATE TABLE public.follows(follower_id uuid, followee_id uuid, notify_on_live boolean default true);
CREATE TABLE public.notifications(id bigserial primary key, user_id uuid, type text, body text, link text, sender_id uuid);
CREATE TABLE public.live_streams(id uuid primary key default gen_random_uuid(), seller_id uuid, title text, status text default 'scheduled', is_active boolean default false, is_private boolean default false);
\i live-defs.sql
CREATE TRIGGER trg_notify_followers_on_live AFTER INSERT OR UPDATE OF is_active, status ON public.live_streams FOR EACH ROW EXECUTE FUNCTION notify_followers_on_live();
INSERT INTO public.profiles VALUES ('aaaaaaaa-0000-4000-8000-000000000001','host');
INSERT INTO public.follows VALUES ('aaaaaaaa-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001',true),('aaaaaaaa-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-000000000001',false);
