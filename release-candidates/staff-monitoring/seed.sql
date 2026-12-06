-- Invented staff signals at exact times. Exact times need the server-clock trigger switched off, which only the
-- rehearsal's superuser can do; scenarios.sql proves ordinary writers cannot choose a time.
SET session_replication_role = replica;
INSERT INTO public.staff_monitoring_sessions(id, staff_id, staff_label, staff_role, started_at) VALUES
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000009','Admin Ann','admin','2026-12-01 15:00+00'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000b','Mod Max','moderator','2026-12-01 15:00+00'),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-00000000000c','Support Sue','support','2026-12-01 15:00+00');
INSERT INTO public.staff_activity_heartbeats(session_id, staff_id, tab_id, sequence, event_type, received_at, visible, connected, interaction_age_ms)
SELECT ('10000000-0000-0000-0000-00000000000'||s)::uuid, ('00000000-0000-0000-0000-00000000000'||u)::uuid,
       ('20000000-0000-0000-0000-00000000000'||tab)::uuid, seq, ev, timestamptz '2026-12-01 15:00+00' + make_interval(secs => at), vis, conn, age
FROM (VALUES
 -- Admin Ann: one tab active for 60s, a second overlapping tab active for 30s -> 60s active, not 90s
 ('1','9','1',0,'login',0,true,true,0),('1','9','1',1,'heartbeat',30,true,true,1000),('1','9','1',2,'heartbeat',60,true,true,1000),
 ('1','9','2',0,'heartbeat',10,true,true,0),('1','9','2',1,'heartbeat',40,true,true,0),
 -- Mod Max: signed in and nothing else -> zero
 ('2','b','1',0,'login',0,true,true,0),
 -- Support Sue: background tab (30s idle), 90s silence (unobserved), idle too long (30s idle), then offline
 ('3','c','1',0,'login',0,true,true,0),('3','c','1',1,'heartbeat',30,false,true,0),
 ('3','c','1',2,'heartbeat',120,true,true,0),('3','c','1',3,'heartbeat',150,true,true,400000),
 ('3','c','1',4,'heartbeat',180,true,false,0)
) v(s,u,tab,seq,ev,at,vis,conn,age);
INSERT INTO public.staff_administrative_audit(staff_id, staff_label, staff_role, session_id, action, succeeded, occurred_at)
VALUES ('00000000-0000-0000-0000-000000000009','Admin Ann','admin','10000000-0000-0000-0000-000000000001','lift_suspension',true,'2026-12-01 15:01+00');
SET session_replication_role = origin;
