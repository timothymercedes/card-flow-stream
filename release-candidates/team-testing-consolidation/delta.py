"""Static SQL that turns database `before` into database `after` (final bodies only, no dynamic statements).
   --inventory <db> prints a comparable object list instead."""
import subprocess, sys, re, hashlib
SCH = "('public','private')"
def q(db, sql):
    r = subprocess.run(['psql', '-d', db, '-X', '-q', '-At', '-F', '\x1f', '-R', '\x1e', '-c', sql], capture_output=True, text=True)
    if r.returncode: sys.stderr.write(r.stderr); sys.exit(1)
    out = r.stdout.rstrip('\n')
    return [tuple(row.split('\x1f')) for row in out.split('\x1e') if row != ''] if out else []
def md(s): return hashlib.md5(s.encode()).hexdigest()
Q = {
 'schema': f"select nspname, nspname from pg_namespace where nspname in {SCH}",
 'table': f"select n.nspname||'.'||c.relname, c.relrowsecurity::text||c.relforcerowsecurity::text from pg_class c join pg_namespace n on n.oid=relnamespace where nspname in {SCH} and relkind='r'",
 'column': f"select n.nspname||'.'||c.relname||'.'||a.attname, format_type(a.atttypid,a.atttypmod)||'|'||a.attnotnull::text||'|'||coalesce(pg_get_expr(d.adbin,d.adrelid),'')||'|'||a.attidentity::text||a.attgenerated::text from pg_attribute a join pg_class c on c.oid=attrelid join pg_namespace n on n.oid=relnamespace left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where nspname in {SCH} and relkind='r' and attnum>0 and not attisdropped",
 'function': f"select p.oid::regprocedure::text, pg_get_functiondef(p.oid), pg_get_function_result(p.oid)||'|'||pg_get_function_arguments(p.oid) from pg_proc p join pg_namespace n on n.oid=pronamespace where nspname in {SCH} and p.prokind in ('f','p') and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')",
 'fngrant': f"select p.oid::regprocedure::text, coalesce(string_agg(distinct coalesce(r.rolname,'PUBLIC'), ',' order by coalesce(r.rolname,'PUBLIC')),'') from pg_proc p join pg_namespace n on n.oid=pronamespace left join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a on true left join pg_roles r on r.oid=a.grantee where nspname in {SCH} and p.prokind in ('f','p') and (a.grantee is null or a.grantee=0 or r.rolname in ('anon','authenticated','service_role')) and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e') group by 1",
 'trigger': "select quote_ident(n.nspname)||'.'||quote_ident(c.relname)||' '||quote_ident(tgname), pg_get_triggerdef(t.oid)||'|'||tgenabled::text from pg_trigger t join pg_class c on c.oid=tgrelid join pg_namespace n on n.oid=relnamespace where nspname in ('public','private','auth','storage') and not tgisinternal",
 'policy': "select quote_ident(schemaname)||'.'||quote_ident(tablename)||' '||quote_ident(policyname), permissive||chr(29)||cmd||chr(29)||array_to_string(roles,',')||chr(29)||coalesce(qual,'')||chr(29)||coalesce(with_check,'') from pg_policies where schemaname in ('public','private','storage')",
 'index': f"select schemaname||'.'||indexname, indexdef from pg_indexes i where schemaname in {SCH} and not exists (select 1 from pg_constraint k join pg_class c on c.oid=k.conindid join pg_namespace n on n.oid=c.relnamespace where c.relname=i.indexname and n.nspname=i.schemaname)",
 'constraint': f"select quote_ident(n.nspname)||'.'||quote_ident(c.relname)||' '||quote_ident(conname), pg_get_constraintdef(k.oid) from pg_constraint k join pg_class c on c.oid=conrelid join pg_namespace n on n.oid=relnamespace where nspname in {SCH}",
 'view': f"select schemaname||'.'||viewname, definition from pg_views where schemaname in {SCH}",
 'enum': f"select t.typname||'.'||e.enumlabel, '' from pg_enum e join pg_type t on t.oid=enumtypid join pg_namespace n on n.oid=typnamespace where nspname in {SCH}",
 'type': f"select n.nspname||'.'||t.typname, t.typtype::text from pg_type t join pg_namespace n on n.oid=typnamespace where nspname in {SCH} and t.typtype in ('c','d','e') and not exists (select 1 from pg_class c where c.oid=t.typrelid and c.relkind<>'c')",
 'sequence': f"select n.nspname||'.'||c.relname, '' from pg_class c join pg_namespace n on n.oid=relnamespace where nspname in {SCH} and relkind='S'",
 'livetable': "select schemaname||'.'||tablename, '' from pg_publication_tables where pubname='supabase_realtime'",
 'bucket': "select id, public::text from storage.buckets",
 'tablegrant': f"select n.nspname||'.'||c.relname||' '||r.rolname, string_agg(a.privilege_type, ', ' order by a.privilege_type) from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee where n.nspname in {SCH} and c.relkind in ('r','v') and r.rolname in ('anon','authenticated','service_role') group by 1",
 'colgrant': f"select n.nspname||'.'||c.relname||'.'||at.attname||' '||r.rolname, string_agg(a.privilege_type, ', ' order by a.privilege_type) from pg_attribute at join pg_class c on c.oid=at.attrelid join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(at.attacl) a join pg_roles r on r.oid=a.grantee where n.nspname in {SCH} and at.attacl is not null group by 1",
 'schemagrant': f"select n.nspname||' '||r.rolname, string_agg(a.privilege_type, ', ' order by a.privilege_type) from pg_namespace n cross join lateral aclexplode(n.nspacl) a join pg_roles r on r.oid=a.grantee where n.nspname in {SCH} and r.rolname in ('anon','authenticated','service_role') group by 1",
 'comment': f"select 'table '||n.nspname||'.'||c.relname, obj_description(c.oid) from pg_class c join pg_namespace n on n.oid=relnamespace where nspname in {SCH} and relkind='r' and obj_description(c.oid) is not null",
}
def load(db): return {k: dict((r[0], '\x1f'.join(r[1:])) for r in q(db, s)) for k, s in Q.items()}
if len(sys.argv) > 2 and sys.argv[1] == '--inventory':
    for k, d in sorted(load(sys.argv[2]).items()):
        for name in sorted(d): print(k, name, md(d[name]))
    sys.exit(0)
def polsql(n, val):
    t, p = n.split(' ', 1); perm, cmd, roles, qual, chk = val.split('\x1d', 4)
    s = f"CREATE POLICY {p} ON {t} AS {perm} FOR {cmd} TO {roles}"
    if qual: s += f" USING ({qual})"
    if chk: s += f" WITH CHECK ({chk})"
    return s + ";"
if len(sys.argv) > 2 and sys.argv[1] == '--export-access':
    # the real access rules, function permissions and file areas of a database, as SQL for the rehearsal base
    d = load(sys.argv[2])
    for n in sorted(d['policy']): print(polsql(n, d['policy'][n]))
    for n in sorted(d['fngrant']):
        g = [x for x in d['fngrant'][n].split(',') if x]
        print(f"REVOKE ALL ON FUNCTION {n} FROM PUBLIC, anon, authenticated, service_role;")
        if g: print(f"GRANT EXECUTE ON FUNCTION {n} TO {', '.join(g)};")
    for n in sorted(d['bucket']): print(f"INSERT INTO storage.buckets(id, name, public) VALUES ('{n}', '{n}', {d['bucket'][n]}) ON CONFLICT DO NOTHING;")
    sys.exit(0)
if len(sys.argv) > 2 and sys.argv[1] == '--drop-policies':
    for n in sorted(load(sys.argv[2])['policy']):
        t_, p_ = n.split(' ', 1); print(f"DROP POLICY {p_} ON {t_};")
    sys.exit(0)
REV = '--reverse' in sys.argv   # switch-off script: previous bodies and rules come back, every table, column and row stays
if '--verify-reverse' in sys.argv:
    b, p, a = load('before'), load('proof'), load('after'); bad = 0
    for k in ('function', 'fngrant', 'trigger', 'policy', 'constraint', 'tablegrant', 'column', 'table', 'index'):
        for n, v in b[k].items():
            if k == 'fngrant' and 'PUBLIC' in v and p[k].get(n) != v: print('kept tighter on purpose (was open to everyone):', n); continue
            if p[k].get(n) != v: bad += 1; print('NOT RESTORED', k, n)
    for k in ('table', 'column'):
        for n in a[k]:
            if n not in p[k]: bad += 1; print('LOST', k, n)
    print(f"switch-off check: {sum(len(b[k]) for k in ('function','trigger','policy','constraint'))} earlier steps and rules restored, {len(a['table'])} tables and {len(a['column'])} columns kept" if not bad else f"SWITCH-OFF FAILED: {bad}")
    sys.exit(1 if bad else 0)
B, A = (load('after'), load('before')) if REV else (load('before'), load('after'))
TEAMT = sorted(n for n in B['table'] if n not in A['table']) if REV else []
onteam = lambda name: any(name.startswith(t + ' ') or name.startswith(t + '.') for t in TEAMT)
out = []; note = lambda s: sys.stderr.write(s + '\n')
def new(k): return sorted(n for n in A[k] if n not in B[k])
def gone(k):
    g = sorted(n for n in B[k] if n not in A[k])
    if REV: g = [] if k in ('table', 'column', 'index', 'livetable', 'sequence', 'schema', 'comment', 'tablegrant', 'schemagrant') else [n for n in g if not onteam(n)]
    return g
def changed(k): return sorted(n for n in A[k] if n in B[k] and A[k][n] != B[k][n])
def sec(t): out.append(f"\n-- ===== {t} =====")
out.append("SET LOCAL check_function_bodies = false;")
for k in ('view', 'enum', 'type', 'sequence', 'bucket', 'colgrant'):
    for n in new(k) + gone(k) + changed(k): note(f"UNHANDLED {k} {n}")
for n in gone('table') + gone('column'): note(f"UNHANDLED removal {n}")
for n in changed('column'): note(f"UNHANDLED column change {n}: {B['column'][n]} -> {A['column'][n]}")
sec("schemas")
for n in new('schema'): out.append(f"CREATE SCHEMA IF NOT EXISTS {n};")
newt = new('table')
sec(f"{len(newt)} new tables")
if newt:
    args = sum((['-t', t] for t in newt), [])
    def dump(section):
        r = subprocess.run(['pg_dump', '-s', '--no-owner', '--no-privileges', '-d', 'after', '--section=' + section] + args, capture_output=True, text=True)
        if r.returncode: sys.stderr.write(r.stderr); sys.exit(1)
        keep = [l for l in r.stdout.splitlines() if not (l.startswith('SET ') or l.startswith('SELECT pg_catalog.set_config') or l.startswith('--') or l.startswith('\\'))]
        return re.sub(r'\n{3,}', '\n\n', '\n'.join(keep)).strip()
    out.append(dump('pre-data'))
sec("new columns on existing tables")
for n in new('column'):
    s, t, c = n.split('.')
    if f"{s}.{t}" in newt: continue
    typ, notnull, default, flags = A['column'][n].split('|')
    if flags: note(f"UNHANDLED identity/generated column {n}")
    out.append(f"ALTER TABLE {s}.{t} ADD COLUMN IF NOT EXISTS {c} {typ}" + (f" DEFAULT {default}" if default else '') + (" NOT NULL" if notnull == 'true' else '') + ";")
sec("functions")
for n in gone('function'): out.append(f"REVOKE ALL ON FUNCTION {n} FROM PUBLIC, anon, authenticated;" if REV else f"DROP FUNCTION IF EXISTS {n};")
fn_new, fn_chg = new('function'), changed('function')
for n in fn_chg:
    if A['function'][n].split('\x1f')[1] != B['function'][n].split('\x1f')[1]:
        note(f"signature change, dropped first: {n}"); out.append(f"DROP FUNCTION IF EXISTS {n};")
for n in fn_new + fn_chg: out.append(A['function'][n].split('\x1f')[0].rstrip() + ";")
note(f"functions: {len(fn_new)} new, {len(fn_chg)} replaced, {len(gone('function'))} removed")
sec("who may run the functions")
for n in sorted(set(fn_new + changed('fngrant'))):
    g = [x for x in A['fngrant'].get(n, '').split(',') if x]
    if 'PUBLIC' in g:   # the default for a new function; never granted by name here
        if n not in fn_new: note(f"UNHANDLED function opened to everyone: {n}")
        continue
    out.append(f"REVOKE ALL ON FUNCTION {n} FROM PUBLIC, anon, authenticated, service_role;")
    if g: out.append(f"GRANT EXECUTE ON FUNCTION {n} TO {', '.join(g)};")
if newt:
    sec("new tables: keys, lookups, steps and access rules"); out.append(dump('post-data'))
def newtab(name): return any(name.startswith(t + ' ') or name.startswith(t + '.') or name.startswith('.'.join(t.split('.')) + ' ') for t in newt)
qn = lambda t: t  # names are already schema-qualified
sec("constraints on existing tables")
for n in gone('constraint') + changed('constraint'):
    t, c = n.split(' ', 1); out.append(f"ALTER TABLE {t} DROP CONSTRAINT IF EXISTS {c};")
for n in changed('constraint') + [x for x in new('constraint') if not newtab(x)]:
    t, c = n.split(' ', 1); out.append(f"ALTER TABLE {t} ADD CONSTRAINT {c} {A['constraint'][n]};")
sec("lookups on existing tables")
newidx = {r[0] for r in q('after', "select schemaname||'.'||indexname from pg_indexes where schemaname||'.'||tablename = any(array[%s]::text[])" % ','.join("'%s'" % t for t in newt))} if newt else set()
for n in gone('index') + changed('index'): out.append(f"DROP INDEX IF EXISTS {n};")
for n in changed('index') + [x for x in new('index') if x not in newidx]:
    out.append(re.sub(r'^CREATE (UNIQUE )?INDEX ', lambda m: f"CREATE {m.group(1) or ''}INDEX IF NOT EXISTS ", A['index'][n]) + ";")
sec("row security switches on existing tables")
for n in changed('table'):
    out.append(f"ALTER TABLE {n} {'ENABLE' if A['table'][n].startswith('true') else 'DISABLE'} ROW LEVEL SECURITY;")
sec("steps (triggers) on existing tables")
for n in gone('trigger') + changed('trigger'):
    t, g = n.split(' ', 1); out.append(f"DROP TRIGGER IF EXISTS {g} ON {t};")
for n in changed('trigger') + [x for x in new('trigger') if not newtab(x)]:
    d, en = A['trigger'][n].rsplit('|', 1); out.append(d + ";")
    if en != 'O': note(f"UNHANDLED trigger state {n} {en}")
sec("access rules on existing tables")
pol = lambda n: polsql(n, A['policy'][n])
for n in gone('policy') + changed('policy'):
    t, p = n.split(' ', 1); out.append(f"DROP POLICY IF EXISTS {p} ON {t};")
for n in changed('policy') + [x for x in new('policy') if not newtab(x)]: out.append(pol(n))
note(f"policies: {len(new('policy'))} new, {len(changed('policy'))} changed, {len(gone('policy'))} removed: {gone('policy')}")
sec("table access for browsers")
tabs = sorted(set(n.split(' ')[0] for k in ('tablegrant',) for n in new(k) + gone(k) + changed(k) if not onteam(n)) | set(newt))
for t in tabs:
    out.append(f"REVOKE ALL ON TABLE {t} FROM PUBLIC, anon, authenticated;")
    for role in ('anon', 'authenticated', 'service_role'):
        g = A['tablegrant'].get(f"{t} {role}")
        if g: out.append(f"GRANT {g} ON TABLE {t} TO {role};")
for n in new('schemagrant') + changed('schemagrant'):
    s, r = n.split(' '); out.append(f"GRANT {A['schemagrant'][n]} ON SCHEMA {s} TO {r};")
sec("live updates")
for n in new('livetable'): out.append(f"ALTER PUBLICATION supabase_realtime ADD TABLE {n};")
for n in gone('livetable'): note(f"UNHANDLED live table removed {n}")
sec("descriptions")
for n in new('comment') + changed('comment'):
    out.append(f"COMMENT ON TABLE {n.split(' ')[1]} IS " + "'" + A['comment'][n].replace("'", "''") + "';")
print('\n'.join(out) + '\n')
