BEGIN;
DO $$ BEGIN
 IF current_database() <> 'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local preview only'; END IF;
END $$;
DO $$ DECLARE r record; seq integer; yr integer:=extract(year from now() at time zone 'Asia/Manila'); mid text;
BEGIN
FOR r IN SELECT * FROM (
VALUES ('preview_sogod','demo_sogod','Sogod Branch','09000000151','!','city',true),
 ('preview_tacloban','demo_tacloban','Tacloban City Distributor','09000000152','!','city',true),
 ('preview_main','demo_main','Hiroma Main','09000000153','!','admin',true)) x(id,username,full_name,mobile,pw,role,disabled)
 WHERE NOT EXISTS(SELECT FROM users u WHERE u.id=x.id) LOOP
 INSERT INTO member_id_sequences(year,last_sequence) VALUES(yr,1)
 ON CONFLICT(year) DO UPDATE SET last_sequence=member_id_sequences.last_sequence+1 RETURNING last_sequence INTO seq;
 mid:='HRM-'||yr||'-'||lpad(seq::text,6,'0');
 INSERT INTO member_id_issuances(member_id,year,sequence,evidence_source,allocated_at) VALUES(mid,yr,seq,'runtime_allocation',now());
 INSERT INTO users(id,username,full_name,mobile,password_hash,role,login_disabled,member_id)
 VALUES(r.id,r.username,r.full_name,r.mobile,r.pw,r.role::"Role",r.disabled,mid);
END LOOP;
END $$;
INSERT INTO products(id,name,type,price,is_active)
SELECT 'preview_'||lower(s),s,'physical',249,true FROM unnest(ARRAY['Apollo','Hades','Athena','Circe']) s
ON CONFLICT(id) DO NOTHING;
INSERT INTO inventory(id,owner_id,product_id,quantity,reserved_quantity,updated_at)
SELECT gen_random_uuid()::text,'preview_'||owner,'preview_'||scent,qty,reserved,now()
FROM (VALUES ('sogod','apollo',6,1),('sogod','hades',3,0),('sogod','athena',1,1),('sogod','circe',4,0),
 ('tacloban','apollo',2,0),('tacloban','athena',6,0),('tacloban','circe',3,0),
 ('main','apollo',10,0),('main','hades',10,0),('main','circe',10,0),('main','athena',10,0)) t(owner,scent,qty,reserved)
ON CONFLICT(owner_id,product_id) DO NOTHING;
COMMIT;
