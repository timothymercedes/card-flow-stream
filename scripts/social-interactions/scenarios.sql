INSERT INTO profiles VALUES('11111111-1111-4111-8111-111111111111','Author'),('22222222-2222-4222-8222-222222222222','Reader');
INSERT INTO posts VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','photo'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111',null);
INSERT INTO communities VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc','cards');
INSERT INTO community_posts VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','cccccccc-cccc-4ccc-8ccc-cccccccccccc','photo');
INSERT INTO personal_social_posts VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111');
INSERT INTO personal_social_identities VALUES('11111111-1111-4111-8111-111111111111','author');
INSERT INTO personal_social_media VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','image','post');
DO $$ DECLARE src text; root uuid; reply uuid; n integer; BEGIN
 FOREACH src IN ARRAY ARRAY['feed','community','personal'] LOOP
 root:=social_apply_action(src,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','comment',_content=>'Root');
 reply:=social_apply_action(src,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','comment',_content=>'A reply',_parent=>root);
 IF reply IS NULL THEN RAISE EXCEPTION 'Reply not created'; END IF;
 SELECT count(*) INTO n FROM notifications WHERE type='comment_reply';
 IF n<>array_position(ARRAY['feed','community','personal'],src) THEN RAISE EXCEPTION 'Reply notification count incorrect'; END IF;
 PERFORM social_apply_action(src,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','react',_kind=>'comment',_target=>root,_reaction=>'dislike');
 PERFORM social_apply_action(src,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','react',_kind=>'comment',_target=>root,_reaction=>'dislike');
 SELECT count(*) INTO n FROM notifications WHERE type='reaction';
 IF n<>array_position(ARRAY['feed','community','personal'],src) THEN RAISE EXCEPTION 'Duplicate reaction notification'; END IF;
 PERFORM social_apply_action(src,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','react',_kind=>'comment',_target=>root,_reaction=>null);
 IF EXISTS(SELECT 1 FROM social_content_reactions WHERE source=src AND target_id=root) THEN RAISE EXCEPTION 'Reaction toggle did not remove'; END IF;
 BEGIN
 PERFORM social_apply_action(src,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','delete_comment',_target=>root);
 RAISE EXCEPTION 'Non-author deletion accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Non-author deletion accepted' THEN RAISE; END IF; END;
 END LOOP;
 BEGIN
 PERFORM social_apply_action('feed','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','comment',_content=>'Wrong post',_parent=>root);
 RAISE EXCEPTION 'Cross-post reply accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Cross-post reply accepted' THEN RAISE; END IF; END;
 BEGIN
 PERFORM social_apply_action('personal','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','react',_kind=>'photo',_target=>'dddddddd-dddd-4ddd-8ddd-dddddddddddd',_reaction=>'dislike');
 RAISE EXCEPTION 'Photo dislike accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Photo dislike accepted' THEN RAISE; END IF; END;
 PERFORM social_apply_action('personal','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','react',_kind=>'photo',_target=>'dddddddd-dddd-4ddd-8ddd-dddddddddddd',_reaction=>'love');
 IF social_reaction_summary('personal','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222')->0->>'count'<>'1' THEN RAISE EXCEPTION 'Heart count not 1'; END IF;
 IF has_function_privilege('authenticated','social_apply_action(text,uuid,uuid,text,text,uuid,text,text,uuid)','EXECUTE') OR has_function_privilege('anon','social_reaction_summary(text,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Public can bypass server'; END IF;
 IF has_table_privilege('authenticated','social_content_reactions','SELECT') OR has_table_privilege('authenticated','listing_favorites','INSERT') THEN RAISE EXCEPTION 'Unexpected browser grant'; END IF;
END $$;
INSERT INTO listings VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
INSERT INTO listing_favorites(user_id,listing_id) VALUES('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM listing_favorites) THEN RAISE EXCEPTION 'Another user favorites leaked'; END IF; END $$;
SELECT set_config('test.uid','11111111-1111-4111-8111-111111111111',false);
DO $$ BEGIN IF (SELECT count(*) FROM listing_favorites)<>1 THEN RAISE EXCEPTION 'Own favorite unavailable'; END IF; END $$;
RESET ROLE;
SELECT 'PASS: all sources, replies, counters, toggle, notification dedupe, author changes, photo hearts, service-only RPCs and own favorites';
