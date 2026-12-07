\set ON_ERROR_STOP 1
CREATE TABLE t_results(n serial, name text, ok boolean);
CREATE FUNCTION t(_name text,_ok boolean) RETURNS void LANGUAGE sql AS $$ INSERT INTO t_results(name,ok) VALUES(_name,_ok) $$;
CREATE FUNCTION fails(_sql text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN true; END $$;
INSERT INTO profiles VALUES('11111111-1111-4111-8111-111111111111','Author'),('22222222-2222-4222-8222-222222222222','Reader');
INSERT INTO posts VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111',null);
INSERT INTO communities VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc','cards');
INSERT INTO community_posts VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','cccccccc-cccc-4ccc-8ccc-cccccccccccc',null);
INSERT INTO personal_social_posts VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111');
INSERT INTO personal_social_identities VALUES('11111111-1111-4111-8111-111111111111','author');
\set P '''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'''
\set A '''11111111-1111-4111-8111-111111111111'''
\set R '''22222222-2222-4222-8222-222222222222'''
