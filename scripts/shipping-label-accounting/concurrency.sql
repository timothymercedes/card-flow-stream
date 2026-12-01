INSERT INTO profiles VALUES('00000000-0000-0000-0000-000000000042');
INSERT INTO orders(id,seller_id,buyer_id,stripe_payment_intent_id,shipping_amount,carrier_delivered_at,payout_eligible_at,seller_payout_amount) VALUES
 ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000020','pi_concurrency',0,NULL,NULL,10),
 ('00000000-0000-0000-0000-000000000043','00000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000020','pi_concurrency_source',0,now()-interval '1 day',now()-interval '1 hour',100);
SELECT record_label_purchase('00000000-0000-0000-0000-000000000041',475,'USPS','tx_concurrent','USD');
