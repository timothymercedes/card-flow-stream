-- The structure snapshot predates group chats. These two tables are recreated here with the live
-- columns the calling rules read (checked against the live database on Dec 10 2026).
CREATE TABLE IF NOT EXISTS public.chat_groups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, description text NOT NULL DEFAULT '',
  picture_path text, created_by uuid NOT NULL, owner_id uuid NOT NULL, closed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.chat_group_members (group_id uuid NOT NULL, user_id uuid NOT NULL, role text NOT NULL DEFAULT 'member', status text NOT NULL DEFAULT 'active',
  status_at timestamptz NOT NULL DEFAULT now(), invited_by uuid, joined_at timestamptz, last_read_at timestamptz, last_delivered_at timestamptz,
  muted boolean NOT NULL DEFAULT false, archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (group_id, user_id));
GRANT ALL ON public.chat_groups, public.chat_group_members TO anon, authenticated, service_role;
