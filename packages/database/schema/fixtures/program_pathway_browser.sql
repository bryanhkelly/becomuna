-- Disposable browser regression only, applied just before the program pathway
-- journey. An evening leadership program with five classes and no requirements
-- yet. Ada enrolled, finished two classes and is in a third. Lee may write its
-- certificate and Reese may approve it.
BEGIN;
INSERT INTO programs(id,publisher_id,title,status) VALUES ('10000014-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000013','Community Leadership Certificate','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES ('10000014-0000-4000-8000-000000000002','10000014-0000-4000-8000-000000000001',1,'Evening classes for neighbors who lead.','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES ('10000014-0000-4000-8000-000000000003','10000014-0000-4000-8000-000000000001','Community Leadership Certificate','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES ('10000014-0000-4000-8000-000000000004','10000014-0000-4000-8000-000000000003','10000014-0000-4000-8000-000000000002',1,'{"creditEligible":false}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at) VALUES ('10000014-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001','10000014-0000-4000-8000-000000000004','Community Leadership Certificate','active',now()-interval '60 days');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES ('10000014-0000-4000-8000-000000000008','10000014-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000002001');
CREATE TEMP TABLE pathway_class(n integer, title text) ON COMMIT DROP;
INSERT INTO pathway_class VALUES (1,'Foundations of Leadership'),(2,'Community Engagement'),(3,'Organizational Leadership'),(4,'Applied Leadership Project'),(5,'Telling your story');
CREATE FUNCTION pg_temp.k(kind integer, n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('10000014-0000-4000-8000-'||lpad((kind*100+n)::text,12,'0'))::uuid $$;
INSERT INTO courses(id,publisher_id,title) SELECT pg_temp.k(1,n),'10000000-0000-4000-8000-000000000013',title FROM pathway_class;
INSERT INTO course_versions(id,course_id,revision,title,state,published_at) SELECT pg_temp.k(2,n),pg_temp.k(1,n),1,title,'published',now()-interval '61 days' FROM pathway_class;
INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from)
  SELECT pg_temp.k(3,n),'10000000-0000-4000-8000-000000003001',pg_temp.k(2,n),'10000000-0000-4000-8000-000000001006',now()-interval '60 days' FROM pathway_class;
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at,ends_at)
  SELECT pg_temp.k(4,n),'10000014-0000-4000-8000-000000000005',title,'active','self_paced',20,
    now()+CASE WHEN n<=3 THEN interval '-50 days' ELSE interval '18 days' END,now()+interval '90 days' FROM pathway_class;
INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) SELECT pg_temp.k(5,n),pg_temp.k(4,n),pg_temp.k(3,n),now()-interval '60 days' FROM pathway_class;
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state)
  SELECT pg_temp.k(6,n),'10000014-0000-4000-8000-000000000005',pg_temp.k(4,n),now()-interval '1 day','open','{}','open' FROM pathway_class WHERE n>3;
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES ('10000014-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000001001','10000014-0000-4000-8000-000000000005','active',now()-interval '50 days');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,ends_at,deployment_id,operation_id)
  SELECT pg_temp.k(7,n),pg_temp.k(4,n),'10000014-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000001001',
    CASE WHEN n<3 THEN 'completed' ELSE 'active' END,'noncredit',now()-interval '50 days',CASE WHEN n<3 THEN now()-interval '5 days' END,
    '10000014-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001' FROM pathway_class WHERE n<=3;
INSERT INTO completion_policy_versions(id,owner_id,code,revision,requires_course_completion,requires_verified_time,rules,state)
  VALUES ('10000014-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000013','browser-pathway',1,false,false,'{}','published');
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at,completion_policy_version_id)
  SELECT pg_temp.k(8,n),pg_temp.k(7,n),pg_temp.k(4,n),'completion','{"status":"completed"}','10000000-0000-4000-8000-000000001003',now()-interval '5 days','10000014-0000-4000-8000-000000000007'
  FROM pathway_class WHERE n<3;
INSERT INTO roles(id,code,name) VALUES (gen_random_uuid(),'credential_author','Credential author'),(gen_random_uuid(),'credential_approver','Credential approver') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),r.id,p.id FROM roles r JOIN permissions p
  ON (r.code,p.code) IN (('credential_author','author_learning_credential'),('credential_approver','approve_learning_credential')) ON CONFLICT DO NOTHING;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  SELECT gen_random_uuid(),a.person::uuid,r.id,'10000001-0000-4000-8000-000000003001',now()-interval '1 hour'
  FROM (VALUES ('10000000-0000-4000-8000-000000001007','credential_author'),('10000000-0000-4000-8000-000000001006','credential_approver')) a(person,role)
  JOIN roles r ON r.code=a.role
  WHERE NOT EXISTS (SELECT 1 FROM role_assignments x WHERE x.person_id=a.person::uuid AND x.role_id=r.id AND x.revoked_at IS NULL);
COMMIT;
