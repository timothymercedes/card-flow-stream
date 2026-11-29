"""Real PostgreSQL 17 baseline/additive checks; Unix socket only, no shared backend."""
import os, pathlib, shutil, subprocess, tempfile, json
ROOT = pathlib.Path(__file__).resolve().parents[2]
D = pathlib.Path(tempfile.mkdtemp(prefix='profile-review-', dir='/tmp'))
os.chown(D, 1000, 1000)
env = {k:v for k,v in os.environ.items() if not k.startswith('PG')}
env.update(PGHOST=str(D), PGPORT='55439', PGUSER='postgres', PGDATABASE='postgres')
def unprivileged():
    os.setgid(1000); os.setuid(1000)
def cmd(args, **kw):
    return subprocess.run(args, env=env, text=True, capture_output=True, check=True, **kw)
def q(sql):
    return cmd(['psql','-X','-qAt','-v','ON_ERROR_STOP=1'], input=sql).stdout.strip()
checks=[]
def check(value, label):
    assert value, label
    checks.append(label)
def caller(role, user, sql):
    result=q(f"SET SESSION AUTHORIZATION authenticator; SET ROLE {role}; SELECT set_config('request.jwt.claim.sub','{user}',false); SELECT session_user||':'||current_user; {sql}")
    lines=result.splitlines()
    check('authenticator:'+role in lines, 'authenticator '+role+' '+str(len(checks)))
    return lines[-1] if lines else ''
started=False
try:
    cmd(['initdb','-D',str(D/'data'),'-U','postgres','-A','trust'], preexec_fn=unprivileged)
    cmd(['pg_ctl','-D',str(D/'data'),'-o',f"-k {D} -p 55439 -c listen_addresses=''",'-l',str(D/'log'),'start','-w'],preexec_fn=unprivileged); started=True
    check(q('SHOW server_version;').startswith('17.'),'PostgreSQL 17')
    q("""CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE ROLE authenticator NOINHERIT LOGIN; GRANT anon,authenticated TO authenticator;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth,public TO anon,authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE public.vault_cards(id uuid PRIMARY KEY,user_id uuid,visibility text);
    GRANT SELECT ON public.vault_cards TO authenticated;
    CREATE SCHEMA storage; CREATE TABLE storage.objects(bucket_id text,name text);
    GRANT USAGE ON SCHEMA storage TO anon,authenticated; GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO anon,authenticated;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array($1,'/') $$;
    INSERT INTO auth.users VALUES ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');""")
    for f in ['0018_personal_profile_owner_candidate.sql','0019_personal_candidate_exact_media_binding.sql']:
        q((ROOT/'drizzle/migrations'/f).read_text())
    owner='11111111-1111-4111-8111-111111111111'; other='22222222-2222-4222-8222-222222222222'
    p1='aaaaaaaa-1111-4111-8111-111111111111';p2='aaaaaaaa-2222-4222-8222-222222222222'; c1='bbbbbbbb-1111-4111-8111-111111111111'
    q(f"INSERT INTO public.personal_social_identities(user_id,username,display_name) VALUES ('{owner}','review.owner','Review Owner'); INSERT INTO public.personal_social_posts(id,user_id,caption,audience) VALUES ('{p1}','{owner}','retained private sentinel','public'),('{p2}','{owner}','retained second sentinel','only_me'); INSERT INTO public.personal_social_comments(id,post_id,user_id,content) VALUES ('{c1}','{p1}','{owner}','retained comment');")
    before=q('SELECT md5(string_agg(caption,\'|\' ORDER BY id)) FROM personal_social_posts;')
    artifact=(ROOT/'release-candidates/personal-profile-layout-review/additive-readiness.sql').read_text()
    q(artifact);q(artifact)
    check(q('SELECT md5(string_agg(caption,\'|\' ORDER BY id)) FROM personal_social_posts;')==before,'repeat application preserves existing posts')
    check(q("SELECT count(*) FROM personal_social_posts WHERE review_state='pending';")=='2','review defaults pending, no automatic approval')
    check(q("SELECT count(*) FROM personal_social_identities WHERE public_location IS NULL;")=='1','no location imported from private address')
    check(caller('authenticated',owner,'SELECT count(*) FROM personal_social_posts;')=='2','owner retained post read')
    for label,user,role in [('guest','','anon'),('follower',other,'authenticated'),('close friend',other,'authenticated'),('unrelated',other,'authenticated'),('blocked',other,'authenticated')]:
        for table in ['personal_social_identities','personal_social_posts','personal_social_comments','personal_social_media','personal_social_reactions']:
            try: count=caller(role,user,f'SELECT count(*) FROM {table};')
            except subprocess.CalledProcessError: count='denied'
            check(count in ['0','denied'],label+' denied '+table+' including public posts')
    check(caller('authenticated',owner,f"INSERT INTO personal_social_comments(post_id,user_id,content,parent_comment_id) VALUES ('{p1}','{owner}','valid reply','{c1}') RETURNING content;")=='valid reply','same-post reply succeeds')
    for label,sql in [('cross-post reply',f"INSERT INTO personal_social_comments(post_id,user_id,content,parent_comment_id) VALUES ('{p2}','{owner}','bad','{c1}');"),('reply parent reassignment',"UPDATE personal_social_comments SET parent_comment_id=NULL WHERE content='valid reply';"),('oversized location',"UPDATE personal_social_identities SET public_location=repeat('x',121);"),('invalid review state',"UPDATE personal_social_posts SET review_state='published';")]:
        try: caller('authenticated',owner,sql); passed=False
        except subprocess.CalledProcessError: passed=True
        check(passed,label+' rejected')
    check(q("SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'personal_social_%' AND roles @> ARRAY['anon']::name[];")=='0','no anonymous social table policies added')
    check(q("SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name LIKE 'personal_social_%' AND column_name IN ('phone','shipping_address','payment','kyc','earnings');")=='0','private account fields absent')
    q('BEGIN; ALTER TABLE personal_social_posts ADD COLUMN rollback_probe text; ROLLBACK;')
    check(q("SELECT count(*) FROM information_schema.columns WHERE table_name='personal_social_posts' AND column_name='rollback_probe';")=='0','transaction rollback preserves schema')
    result={'database':'disposable PostgreSQL 17','passed':len(checks),'checks':checks,'scope':'baseline + additive SQL; NOT HTTP auth/storage or visitor release proof'}
    (ROOT/'release-candidates/personal-profile-layout-review/isolated-results.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result,indent=2))
finally:
    if started: cmd(['pg_ctl','-D',str(D/'data'),'stop','-m','fast'],preexec_fn=unprivileged)
    shutil.rmtree(D)
