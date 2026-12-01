DO $$ DECLARE a uuid='00000000-0000-0000-0000-000000000001'; b uuid='00000000-0000-0000-0000-000000000002'; c uuid='00000000-0000-0000-0000-000000000003'; BEGIN
 IF record_label_purchase(a,475,'USPS','tx1','USD')<>395 THEN RAISE EXCEPTION '475-80 must equal 395'; END IF;
 IF record_label_purchase(a,475,'USPS','tx1','USD')<>395 THEN RAISE EXCEPTION 'Duplicate charged twice'; END IF;
 BEGIN PERFORM record_label_purchase(a,500,'USPS','tx1','USD'); RAISE EXCEPTION 'Conflicting replay allowed'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='Conflicting replay allowed' THEN RAISE; END IF; END;
 IF record_label_purchase(b,475,'USPS','tx2','USD')<>870 THEN RAISE EXCEPTION 'Buyer credit reused on second label'; END IF;
 IF record_label_refund('tx1','refund1',475,'QUEUED')<>870 THEN RAISE EXCEPTION 'Queued refund restored money'; END IF;
 IF record_label_refund('tx1','refund1',475,'SUCCESS')<>395 THEN RAISE EXCEPTION 'Confirmed refund not restored'; END IF;
 IF record_label_refund('tx1','refund1',475,'SUCCESS')<>395 THEN RAISE EXCEPTION 'Duplicate refund overcredited'; END IF;
 IF record_label_purchase(c,475,'USPS','tx_free','USD')<>475 THEN RAISE EXCEPTION 'Free seller must cover all postage'; END IF;
 IF record_label_purchase(a,200,'USPS','replacement','USD')<>595 THEN RAISE EXCEPTION 'Replacement was not aggregated'; END IF;
 BEGIN PERFORM record_label_purchase(a,500,'USPS','tx_eur','EUR'); RAISE EXCEPTION 'Wrong currency allowed'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='Wrong currency allowed' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM orders WHERE seller_payout_amount<>10) THEN RAISE EXCEPTION 'Recording changed payouts'; END IF;
 IF has_function_privilege('authenticated','public.record_label_purchase(uuid,bigint,text,text,text)','EXECUTE') OR has_table_privilege('authenticated','public.shipping_label_cost_events','SELECT') THEN RAISE EXCEPTION 'Browser access granted'; END IF;
 IF NOT has_function_privilege('service_role','public.record_label_purchase(uuid,bigint,text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'Service access missing'; END IF;
 RAISE NOTICE 'PASS: shortfall, retries, conflicting replay, combined credit, queued refund, confirmed refund, refund replay, free shipping, replacements, currency, unchanged payouts, service-only access';
END $$;
