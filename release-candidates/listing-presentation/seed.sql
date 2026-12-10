SET session_replication_role = replica;
INSERT INTO public.vault_cards(id,user_id,name,ai_image_url,image_source,card_identity_id,confirmed_by,needs_review,is_demo) VALUES
 ('00000000-0000-0000-0000-000000000801','00000000-0000-0000-0000-000000000005','Matched','https://img.example/matched-ai.png','ai_generated','catalog:matched',NULL,false,false),
 ('00000000-0000-0000-0000-000000000802','00000000-0000-0000-0000-000000000005','No identity','https://img.example/no-identity.png','ai_generated',NULL,NULL,false,false),
 ('00000000-0000-0000-0000-000000000803','00000000-0000-0000-0000-000000000005','Needs review','https://img.example/review.png','ai_generated','catalog:review',NULL,true,false),
 ('00000000-0000-0000-0000-000000000804','00000000-0000-0000-0000-000000000005','Insecure','http://img.example/insecure.png','ai_generated','catalog:insecure',NULL,false,false),
 ('00000000-0000-0000-0000-000000000805','00000000-0000-0000-0000-000000000005','Confirmed','https://img.example/confirmed.png','ai_generated',NULL,'user',false,false),
 ('00000000-0000-0000-0000-000000000806','00000000-0000-0000-0000-000000000005','Private values','https://img.example/private.png','ai_generated','catalog:private',NULL,false,false),
 ('00000000-0000-0000-0000-000000000807','00000000-0000-0000-0000-000000000005','Catalog only','https://img.example/catalog.png','catalog','catalog:only',NULL,false,false);
UPDATE public.vault_cards SET estimated_value=99999,purchase_price=88888 WHERE id='00000000-0000-0000-0000-000000000806';
INSERT INTO public.listings(id,seller_id,title,price,quantity,channel,visibility,is_demo,vault_card_id,product_details) VALUES
 ('00000000-0000-0000-0000-000000000901','00000000-0000-0000-0000-000000000005','Eligible',10,1,'marketplace','public',false,'00000000-0000-0000-0000-000000000801','{}'),
 ('00000000-0000-0000-0000-000000000902','00000000-0000-0000-0000-000000000005','No identity',10,1,'marketplace','public',false,'00000000-0000-0000-0000-000000000802','{}'),
 ('00000000-0000-0000-0000-000000000903','00000000-0000-0000-0000-000000000005','Needs review',10,1,'marketplace','public',false,'00000000-0000-0000-0000-000000000803','{}'),
 ('00000000-0000-0000-0000-000000000904','00000000-0000-0000-0000-000000000005','Insecure',10,1,'marketplace','public',false,'00000000-0000-0000-0000-000000000804','{}'),
 ('00000000-0000-0000-0000-000000000905','00000000-0000-0000-0000-000000000005','Private',10,1,'marketplace','private',false,'00000000-0000-0000-0000-000000000801','{}'),
 ('00000000-0000-0000-0000-000000000906','00000000-0000-0000-0000-000000000005','Demo',10,1,'marketplace','public',true,'00000000-0000-0000-0000-000000000801','{}'),
 ('00000000-0000-0000-0000-000000000907','00000000-0000-0000-0000-000000000005','No Vault link',10,1,'marketplace','public',false,NULL,'{}'),
 ('00000000-0000-0000-0000-000000000908','00000000-0000-0000-0000-000000000005','Confirmed',10,1,'marketplace','public',false,'00000000-0000-0000-0000-000000000805','{}'),
 ('00000000-0000-0000-0000-000000000909','00000000-0000-0000-0000-000000000005','Private values',10,1,'marketplace','public',false,'00000000-0000-0000-0000-000000000806','{}'),
 ('00000000-0000-0000-0000-000000000910','00000000-0000-0000-0000-000000000005','Catalog only',10,1,'marketplace','public',false,'00000000-0000-0000-0000-000000000807','{}');
RESET session_replication_role;
