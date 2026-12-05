\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b1'
SELECT as_user(:'A');
SELECT expect((SELECT count(*) FROM story_highlights) = 3, 'owner sees all 3 own highlights');
SELECT expect((SELECT count(*) FROM story_highlights h WHERE EXISTS (SELECT 1 FROM story_highlight_items i WHERE i.highlight_id = h.id)) = 3, 'owner sees items of all own highlights (app embed shape)');
SELECT as_user(:'B');
SELECT expect((SELECT array_agg(title ORDER BY title) FROM story_highlights) = ARRAY['Public'], 'other member sees only the highlight with a public story');
SELECT expect((SELECT count(*) FROM story_highlight_items WHERE highlight_id = '00000000-0000-0000-0000-0000000000f2') = 0, 'other member cannot read items of the private-only highlight');
SELECT expect((SELECT count(*) FROM story_highlights WHERE title = 'Deleted only') = 0, 'highlight holding only a deleted story stays hidden');
DO $$ BEGIN INSERT INTO story_highlight_items (highlight_id, story_id) VALUES ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000a002'); RAISE EXCEPTION 'FAIL: other member added an item'; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: other member cannot add items to someone else''s highlight'; END $$;
DO $$ BEGIN UPDATE story_highlights SET title = 'hacked' WHERE id = '00000000-0000-0000-0000-0000000000f1'; IF FOUND THEN RAISE EXCEPTION 'FAIL: other member renamed a highlight'; END IF; RAISE NOTICE 'PASS: other member cannot rename someone else''s highlight'; END $$;
SELECT as_user(NULL);
SELECT expect((SELECT array_agg(title) FROM story_highlights) = ARRAY['Public'], 'signed-out visitor sees only the public highlight');
SELECT as_user(:'A');
INSERT INTO story_highlights VALUES ('00000000-0000-0000-0000-0000000000f4', :'A', 'New', null, 3);
INSERT INTO story_highlight_items (highlight_id, story_id) VALUES ('00000000-0000-0000-0000-0000000000f4','00000000-0000-0000-0000-00000000a001');
SELECT expect((SELECT count(*) FROM story_highlight_items WHERE highlight_id = '00000000-0000-0000-0000-0000000000f4') = 1, 'owner can still create a highlight and add a story');
DELETE FROM story_highlights WHERE id = '00000000-0000-0000-0000-0000000000f4';
SELECT expect(NOT EXISTS (SELECT 1 FROM story_highlights WHERE id = '00000000-0000-0000-0000-0000000000f4'), 'owner can still delete a highlight');
SELECT as_user(NULL); RESET role;
