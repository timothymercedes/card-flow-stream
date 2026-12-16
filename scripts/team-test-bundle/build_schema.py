#!/usr/bin/env python3
"""Builds the database baseline for a brand-new, empty team test project from THIS draft's own database structure.
Structure only: no table rows are read except bucket definitions (names and limits, no files). Output: ordered .sql parts
that an empty Lovable Cloud backend applies one by one. Usage: build_schema.py <out dir>"""
import os, re, subprocess, sys, json
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
URL = os.environ["DATABASE_URL"]; LOCAL_ROLE = "sandbox_exec"; PART_BYTES = 300_000
def q(sql): return subprocess.check_output(["psql", "-d", URL, "-AtXq", "-F", "\x1f", "-R", "\x1e", "-c", "set search_path = ''", "-c", sql], text=True).rstrip("\n")
def rows(sql): return [r.strip("\n").split("\x1f") for r in q(sql).split("\x1e") if r.strip("\n")]
dump = subprocess.check_output(["pg_dump", "-s", "--no-owner", "-n", "public", "-d", URL], text=True)
HEAD = ("SET statement_timeout = 0;\nSET lock_timeout = 0;\nSET client_encoding = 'UTF8';\nSET standard_conforming_strings = on;\n"
        "SET check_function_bodies = false;\nSET client_min_messages = warning;\nSELECT pg_catalog.set_config('search_path', '', true);\n\n")
kept, dropped = [], 0
for line in dump.split("\n"):
    if line.startswith("\\") or line == "CREATE SCHEMA public;" or re.search(rf"\b{LOCAL_ROLE}\b", line): dropped += 1; continue
    kept.append(line)
body = "\n".join(kept)
start = body.index("--\n-- Name: ")                    # everything before the first object is session setup (replaced by HEAD)
objects = re.split(r"(?m)^(?=--\n-- Name: )", body[start:])
parts, cur = [], ""
for o in objects:
    if cur and len(cur) + len(o) > PART_BYTES: parts.append(cur); cur = ""
    cur += o
if cur: parts.append(cur)
prelude = ("-- Extensions the structure relies on. A new backend already has pgcrypto and uuid-ossp in \"extensions\".\n"
           "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;\nCREATE EXTENSION IF NOT EXISTS \"uuid-ossp\" WITH SCHEMA extensions;\n"
           "CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;\n")
post = ["-- Sign-up steps: every new account gets its profile and its notice settings.\n"]
for name, fn in rows("select tgname, p.proname from pg_trigger t join pg_class c on c.oid=tgrelid join pg_namespace n on n.oid=relnamespace join pg_proc p on p.oid=tgfoid join pg_namespace pn on pn.oid=p.pronamespace where n.nspname='auth' and c.relname='users' and pn.nspname='public' and not tgisinternal order by 1"):
    d = q(f"select pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid=tgrelid join pg_namespace n on n.oid=relnamespace where n.nspname='auth' and c.relname='users' and tgname='{name}'")
    post.append(f"DROP TRIGGER IF EXISTS {name} ON auth.users;\n{d};\n")
buckets, bucket_list = ["-- File areas (definitions only, no files). If the backend refuses this file, create the same areas with its\n-- file-area tool from FILE-AREAS.json (same names, same public/private setting and limits), then continue.\n"], []
for i, pub, lim, mimes in rows("select id, public, coalesce(file_size_limit::text,'NULL'), coalesce(quote_literal(allowed_mime_types::text)||'::text[]','NULL') from storage.buckets order by 1"):
    buckets.append(f"INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('{i}', '{i}', {'true' if pub == 't' else 'false'}, {lim}, {mimes}) ON CONFLICT (id) DO NOTHING;\n")
    bucket_list.append({"name": i, "public": pub == "t", "file_size_limit": None if lim == "NULL" else int(lim), "allowed_mime_types": None if mimes == "NULL" else mimes.split("'")[1].strip("{}").split(",")})
post = ["-- Sign-up steps, file rules and live updates. Apply after the file areas exist.\n"] + post
post.append("\n-- Who may read and write files.\n")
for tbl, name, perm, roles, cmd, qual, chk in rows("select tablename, policyname, permissive, array_to_string(roles, ', '), cmd, coalesce(qual,''), coalesce(with_check,'') from pg_policies where schemaname='storage' order by tablename, policyname"):
    s = f'DROP POLICY IF EXISTS "{name}" ON storage.{tbl};\nCREATE POLICY "{name}" ON storage.{tbl} AS {perm} FOR {cmd} TO {roles}'
    if qual: s += f" USING ({qual})"
    if chk: s += f" WITH CHECK ({chk})"
    post.append(s + ";\n")
post.append("\n-- Tables that send live updates.\n")
for (t,) in rows("select quote_ident(tablename) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' order by 1"):
    post.append(f"DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.{t}; EXCEPTION WHEN duplicate_object THEN NULL; END $$;\n")
# Exact permissions. A new backend gives visitors and members access to every new table and function by default; the
# draft does not. So first take that default access away from every object, then give back exactly what the draft has.
perm = ["-- Exact permissions: remove the access a new backend adds by default, then grant exactly what the app's structure grants.\n"]
for kind, name in rows("select case when relkind='S' then 'SEQUENCE' else 'TABLE' end, quote_ident(n.nspname)||'.'||quote_ident(relname) from pg_class c join pg_namespace n on n.oid=relnamespace where nspname='public' and relkind in ('r','v','p','m','S','f') order by 1, 2"):
    perm.append(f"REVOKE ALL ON {kind} {name} FROM PUBLIC, anon, authenticated, service_role;\n")
for dflt, name in rows("select (proacl is null)::text, 'public.'||quote_ident(proname)||'('||pg_get_function_identity_arguments(f.oid)||')' from pg_proc f join pg_namespace n on n.oid=pronamespace left join pg_depend d on d.objid=f.oid and d.deptype='e' where nspname='public' and d.objid is null order by 2"):
    perm.append(f"REVOKE ALL ON ROUTINE {name} FROM {'' if dflt == 'true' else 'PUBLIC, '}anon, authenticated, service_role;\n")
acl = [l for l in kept if l.startswith(("GRANT ", "REVOKE "))]
perm.append("\n" + "\n".join(acl) + "\n")
files = [("00_extensions.sql", prelude)] + [(f"{n:02d}_structure.sql", HEAD + p) for n, p in enumerate(parts, 1)] + [(f"{len(parts)+1:02d}_file_areas.sql", "".join(buckets)), (f"{len(parts)+2:02d}_signup_file_rules_live_updates.sql", "".join(post)), (f"{len(parts)+3:02d}_exact_permissions.sql", "SELECT pg_catalog.set_config('search_path', '', true);\n" + "".join(perm))]
json.dump(bucket_list, open(os.path.join(out, "FILE-AREAS.json"), "w"), indent=1)
for name, text in files: open(os.path.join(out, name), "w").write(text)
open(os.path.join(out, "ORDER.txt"), "w").write("\n".join(n for n, _ in files) + "\n")
counts = dict(zip(["tables", "functions", "triggers", "access_rules", "indexes", "views", "value_lists", "file_areas", "file_rules", "live_update_tables"], q(
    "select (select count(*) from pg_tables where schemaname='public'), (select count(*) from pg_proc p join pg_namespace n on n.oid=pronamespace left join pg_depend d on d.objid=p.oid and d.deptype='e' where nspname='public' and d.objid is null),"
    " (select count(*) from pg_trigger t join pg_class c on c.oid=tgrelid join pg_namespace n on n.oid=relnamespace where nspname='public' and not tgisinternal), (select count(*) from pg_policies where schemaname='public'),"
    " (select count(*) from pg_indexes where schemaname='public'), (select count(*) from pg_views where schemaname='public'), (select count(*) from pg_type t join pg_namespace n on n.oid=typnamespace where nspname='public' and typtype='e'),"
    " (select count(*) from storage.buckets), (select count(*) from pg_policies where schemaname='storage'), (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public')").split("\x1f")))
json.dump({k: int(v) for k, v in counts.items()}, open(os.path.join(out, "EXPECTED-COUNTS.json"), "w"), indent=1)
print(len(files), "files;", dropped, "draft-only lines left out;", counts)
