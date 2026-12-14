-- Launch Studio workspace foundation: independent workstreams, append-only input,
-- private brief revisions, approved decisions, proposals and output lineage.
-- Reuses launch_workflows, its scope authority and audit events. Grants no role,
-- publishes nothing and activates no site.
-- Structural statements support both fresh compiled schemas and historical upgrades.

CREATE TABLE IF NOT EXISTS "launch_workstreams" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "launch_id" uuid NOT NULL,
  "key" text NOT NULL,
  "state" text NOT NULL DEFAULT 'not_started'::text,
  "revision" integer NOT NULL DEFAULT 0,
  "brief_revision" integer NOT NULL DEFAULT 0,
  "blocker" text,
  "updated_by" uuid NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "launch_workstreams_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "launch_workstreams_launch_id_key_key" UNIQUE ("launch_id", "key"),
  CONSTRAINT "launch_workstreams_id_launch_id_key" UNIQUE ("id", "launch_id"),
  CONSTRAINT "launch_workstreams_key_allowed" CHECK (key IN ('website_brand', 'programs_curriculum', 'faculty_staffing', 'outreach_recruitment', 'enrollment_registration', 'operational_readiness', 'opening_readiness_review', 'site_operations_transition')),
  CONSTRAINT "launch_workstreams_state_allowed" CHECK (state IN ('not_started', 'in_progress', 'blocked', 'ready_for_review', 'approved')),
  CONSTRAINT "launch_workstreams_revisions" CHECK (revision >= 0 AND brief_revision BETWEEN 0 AND revision),
  CONSTRAINT "launch_workstreams_blocker" CHECK ((state = 'blocked') = (blocker IS NOT NULL) AND (blocker IS NULL OR length(btrim(blocker)) BETWEEN 1 AND 500)),
  CONSTRAINT "launch_workstreams_launch_id_fkey" FOREIGN KEY ("launch_id") REFERENCES "launch_workflows" ("id"),
  CONSTRAINT "launch_workstreams_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "launch_workstreams" IS 'Independent progress of one launch workstream, distinct from operational readiness';
ALTER TABLE public.launch_workstreams ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "launch_inputs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "launch_id" uuid NOT NULL,
  "workstream_id" uuid,
  "kind" text NOT NULL,
  "label" text NOT NULL,
  "content" text,
  "source_uri" text,
  "document_version_id" uuid,
  "digest" text NOT NULL,
  "observed_at" timestamptz,
  "rights_basis" text NOT NULL,
  "created_by" uuid NOT NULL,
  "redacted_at" timestamptz,
  "redacted_by" uuid,
  "redaction_reason" text,
  CONSTRAINT "launch_inputs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "launch_inputs_kind_allowed" CHECK (kind IN ('text', 'url', 'document')),
  CONSTRAINT "launch_inputs_digest_format" CHECK (digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "launch_inputs_rights_basis_allowed" CHECK (rights_basis IN ('owned', 'licensed', 'permission', 'public_reference', 'unknown')),
  CONSTRAINT "launch_inputs_label_length" CHECK (length(btrim(label)) BETWEEN 1 AND 200),
  CONSTRAINT "launch_inputs_shape" CHECK ((kind = 'text' AND source_uri IS NULL AND document_version_id IS NULL AND (content IS NOT NULL) = (redacted_at IS NULL)) OR (kind = 'url' AND content IS NULL AND document_version_id IS NULL AND (source_uri IS NOT NULL) = (redacted_at IS NULL)) OR (kind = 'document' AND content IS NULL AND source_uri IS NULL AND document_version_id IS NOT NULL)),
  CONSTRAINT "launch_inputs_content_length" CHECK (content IS NULL OR (length(btrim(content)) >= 1 AND length(content) <= 50000)),
  CONSTRAINT "launch_inputs_source_uri_format" CHECK (source_uri IS NULL OR (length(source_uri) <= 2000 AND source_uri ~ '^https?://[^[:space:]]+$')),
  CONSTRAINT "launch_inputs_redaction" CHECK (num_nonnulls(redacted_at, redacted_by, redaction_reason) IN (0, 3) AND (redaction_reason IS NULL OR length(btrim(redaction_reason)) BETWEEN 1 AND 500)),
  CONSTRAINT "launch_inputs_workstream_launch" FOREIGN KEY ("workstream_id", "launch_id") REFERENCES "launch_workstreams" ("id", "launch_id"),
  CONSTRAINT "launch_inputs_launch_id_fkey" FOREIGN KEY ("launch_id") REFERENCES "launch_workflows" ("id"),
  CONSTRAINT "launch_inputs_document_version_id_fkey" FOREIGN KEY ("document_version_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "launch_inputs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id"),
  CONSTRAINT "launch_inputs_redacted_by_fkey" FOREIGN KEY ("redacted_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "launch_inputs" IS 'Append-only original launch input or reference with digest and rights basis';
CREATE INDEX IF NOT EXISTS "ix_launch_inputs_launch_id" ON "launch_inputs" ("launch_id");
CREATE INDEX IF NOT EXISTS "ix_launch_inputs_workstream_id" ON "launch_inputs" ("workstream_id");
CREATE INDEX IF NOT EXISTS "ix_launch_inputs_document_version_id" ON "launch_inputs" ("document_version_id");
ALTER TABLE public.launch_inputs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "launch_proposals" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "workstream_id" uuid NOT NULL,
  "base_brief_revision" integer NOT NULL,
  "origin" text NOT NULL,
  "changes" jsonb NOT NULL,
  "findings" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "generator" jsonb,
  "state" text NOT NULL DEFAULT 'submitted'::text,
  "created_by" uuid NOT NULL,
  "decided_by" uuid,
  "decided_at" timestamptz,
  "decision_note" text,
  CONSTRAINT "launch_proposals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "launch_proposals_origin_allowed" CHECK (origin IN ('person', 'assistant')),
  CONSTRAINT "launch_proposals_state_allowed" CHECK (state IN ('submitted', 'applied', 'rejected')),
  CONSTRAINT "launch_proposals_base_revision_check" CHECK (base_brief_revision >= 0),
  CONSTRAINT "launch_proposals_changes_object" CHECK (jsonb_typeof(changes) = 'object'),
  CONSTRAINT "launch_proposals_findings_bounds" CHECK (jsonb_typeof(findings) = 'array' AND jsonb_array_length(findings) <= 100 AND octet_length(findings::text) <= 131072),
  CONSTRAINT "launch_proposals_generator" CHECK ((origin = 'assistant') = (generator IS NOT NULL) AND (generator IS NULL OR (jsonb_typeof(generator) = 'object' AND octet_length(generator::text) <= 4096))),
  CONSTRAINT "launch_proposals_decision" CHECK ((state = 'submitted') = (decided_by IS NULL AND decided_at IS NULL) AND (state <> 'submitted' OR decision_note IS NULL) AND (decision_note IS NULL OR length(btrim(decision_note)) BETWEEN 1 AND 1000)),
  CONSTRAINT "launch_proposals_workstream_id_fkey" FOREIGN KEY ("workstream_id") REFERENCES "launch_workstreams" ("id"),
  CONSTRAINT "launch_proposals_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id"),
  CONSTRAINT "launch_proposals_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "launch_proposals" IS 'Proposed brief changes awaiting a human decision; never authoritative';
CREATE INDEX IF NOT EXISTS "ix_launch_proposals_workstream_id" ON "launch_proposals" ("workstream_id");
ALTER TABLE public.launch_proposals ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "launch_brief_revisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "workstream_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "schema" text NOT NULL,
  "content" jsonb NOT NULL,
  "changes" jsonb NOT NULL,
  "digest" text NOT NULL,
  "proposal_id" uuid,
  "created_by" uuid NOT NULL,
  CONSTRAINT "launch_brief_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "launch_brief_revisions_workstream_id_revision_key" UNIQUE ("workstream_id", "revision"),
  CONSTRAINT "launch_brief_revisions_id_workstream_id_key" UNIQUE ("id", "workstream_id"),
  CONSTRAINT "launch_brief_revisions_revision_check" CHECK (revision >= 1),
  CONSTRAINT "launch_brief_revisions_digest_format" CHECK (digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "launch_brief_revisions_schema_allowed" CHECK (schema = 'launch-brief/v1'),
  CONSTRAINT "launch_brief_revisions_content_bounds" CHECK (jsonb_typeof(content->'fields') = 'object' AND octet_length(content::text) <= 524288),
  CONSTRAINT "launch_brief_revisions_workstream_id_fkey" FOREIGN KEY ("workstream_id") REFERENCES "launch_workstreams" ("id"),
  CONSTRAINT "launch_brief_revisions_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "launch_proposals" ("id"),
  CONSTRAINT "launch_brief_revisions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "launch_brief_revisions" IS 'Immutable private working specification revision for one launch workstream';
CREATE UNIQUE INDEX IF NOT EXISTS "launch_brief_revisions_one_per_proposal" ON "launch_brief_revisions" ("proposal_id") WHERE (proposal_id IS NOT NULL);
ALTER TABLE public.launch_brief_revisions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "launch_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "workstream_id" uuid NOT NULL,
  "brief_revision_id" uuid NOT NULL,
  "path" text NOT NULL,
  "field" jsonb NOT NULL,
  "state" text NOT NULL DEFAULT 'approved'::text,
  "decided_by" uuid NOT NULL,
  "reconsidered_by" uuid,
  "reconsidered_at" timestamptz,
  "reason" text,
  CONSTRAINT "launch_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "launch_decisions_path_format" CHECK (path ~ '^[a-z][A-Za-z0-9]{0,39}(\.[a-z][A-Za-z0-9]{0,39}){1,2}$'),
  CONSTRAINT "launch_decisions_state_allowed" CHECK (state IN ('approved', 'reconsidered')),
  CONSTRAINT "launch_decisions_reconsideration" CHECK ((state = 'reconsidered') = (num_nonnulls(reconsidered_by, reconsidered_at, reason) = 3) AND (state = 'reconsidered' OR num_nonnulls(reconsidered_by, reconsidered_at, reason) = 0) AND (reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 1000)),
  CONSTRAINT "launch_decisions_brief_workstream" FOREIGN KEY ("brief_revision_id", "workstream_id") REFERENCES "launch_brief_revisions" ("id", "workstream_id"),
  CONSTRAINT "launch_decisions_workstream_id_fkey" FOREIGN KEY ("workstream_id") REFERENCES "launch_workstreams" ("id"),
  CONSTRAINT "launch_decisions_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "persons" ("id"),
  CONSTRAINT "launch_decisions_reconsidered_by_fkey" FOREIGN KEY ("reconsidered_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "launch_decisions" IS 'Human-approved private brief choice, protected until explicitly reconsidered';
CREATE UNIQUE INDEX IF NOT EXISTS "launch_decisions_one_approved" ON "launch_decisions" ("workstream_id", "path") WHERE (state = 'approved');
CREATE INDEX IF NOT EXISTS "ix_launch_decisions_workstream_id" ON "launch_decisions" ("workstream_id");
CREATE INDEX IF NOT EXISTS "ix_launch_decisions_brief_revision_id" ON "launch_decisions" ("brief_revision_id");
ALTER TABLE public.launch_decisions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "launch_output_links" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "workstream_id" uuid NOT NULL,
  "brief_revision_id" uuid NOT NULL,
  "website_revision_id" uuid,
  "course_version_id" uuid,
  "document_version_id" uuid,
  "created_by" uuid NOT NULL,
  CONSTRAINT "launch_output_links_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "launch_output_links_one_target" CHECK (num_nonnulls(website_revision_id, course_version_id, document_version_id) = 1),
  CONSTRAINT "launch_output_links_brief_workstream" FOREIGN KEY ("brief_revision_id", "workstream_id") REFERENCES "launch_brief_revisions" ("id", "workstream_id"),
  CONSTRAINT "launch_output_links_workstream_id_fkey" FOREIGN KEY ("workstream_id") REFERENCES "launch_workstreams" ("id"),
  CONSTRAINT "launch_output_links_website_revision_id_fkey" FOREIGN KEY ("website_revision_id") REFERENCES "website_revisions" ("id"),
  CONSTRAINT "launch_output_links_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "launch_output_links_document_version_id_fkey" FOREIGN KEY ("document_version_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "launch_output_links_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "launch_output_links" IS 'Lineage from an approved brief revision to an output owned by another domain';
CREATE INDEX IF NOT EXISTS "ix_launch_output_links_workstream_id" ON "launch_output_links" ("workstream_id");
CREATE INDEX IF NOT EXISTS "ix_launch_output_links_brief_revision_id" ON "launch_output_links" ("brief_revision_id");
CREATE INDEX IF NOT EXISTS "ix_launch_output_links_website_revision_id" ON "launch_output_links" ("website_revision_id");
CREATE INDEX IF NOT EXISTS "ix_launch_output_links_course_version_id" ON "launch_output_links" ("course_version_id");
CREATE INDEX IF NOT EXISTS "ix_launch_output_links_document_version_id" ON "launch_output_links" ("document_version_id");
ALTER TABLE public.launch_output_links ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.launch_workstreams,public.launch_inputs,public.launch_proposals,
  public.launch_brief_revisions,public.launch_decisions,public.launch_output_links
  FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.launch_workstreams,public.launch_inputs,public.launch_proposals,
      public.launch_brief_revisions,public.launch_decisions,public.launch_output_links
      FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER launch_brief_revision_immutable
BEFORE UPDATE OR DELETE ON public.launch_brief_revisions
FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();
CREATE TRIGGER launch_output_link_immutable
BEFORE UPDATE OR DELETE ON public.launch_output_links
FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

-- Original input is append-only. Lawful removal clears the text once and keeps
-- the digest, so history never claims that removed text still exists.
CREATE FUNCTION becomuna_auth.guard_launch_input() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.redacted_at IS NOT NULL OR NEW.redacted_at IS NULL
    OR NEW.content IS NOT NULL OR NEW.source_uri IS NOT NULL
    OR (to_jsonb(NEW)-ARRAY['content','source_uri','redacted_at','redacted_by','redaction_reason'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['content','source_uri','redacted_at','redacted_by','redaction_reason']) THEN
    RAISE EXCEPTION 'launch input is append-only' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_input_append_only
BEFORE UPDATE OR DELETE ON public.launch_inputs
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_launch_input();

CREATE FUNCTION becomuna_auth.guard_launch_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.state<>'approved' OR NEW.state<>'reconsidered'
    OR (to_jsonb(NEW)-ARRAY['state','reconsidered_by','reconsidered_at','reason'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','reconsidered_by','reconsidered_at','reason']) THEN
    RAISE EXCEPTION 'launch decision evidence is immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_decision_reconsidered_once
BEFORE UPDATE OR DELETE ON public.launch_decisions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_launch_decision();

CREATE FUNCTION becomuna_auth.guard_launch_proposal() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.state<>'submitted' OR NEW.state='submitted'
    OR (to_jsonb(NEW)-ARRAY['state','decided_by','decided_at','decision_note'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','decided_by','decided_at','decision_note']) THEN
    RAISE EXCEPTION 'launch proposal evidence is immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_proposal_decided_once
BEFORE UPDATE OR DELETE ON public.launch_proposals
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_launch_proposal();

-- Scope authority is the existing launch scope check. A launch outside that
-- scope is indistinguishable from one that does not exist.
CREATE FUNCTION becomuna_auth.launch_workspace_scope(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid;
BEGIN
  target:=becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS(SELECT 1 FROM launch_workflows w WHERE w.id=p_launch AND w.owner_id=p_organization
    AND w.operation_id=p_operation AND w.site_id=p_site) THEN
    RAISE EXCEPTION 'launch not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN target;
END $$;

-- Holds the launch open for the duration of the command without serializing
-- independent workstreams against each other.
CREATE FUNCTION becomuna_auth.launch_hold_open(p_launch uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM 1 FROM launch_workflows w WHERE w.id=p_launch AND w.state IN ('draft','in_progress') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch is closed' USING ERRCODE='check_violation'; END IF;
END $$;

CREATE FUNCTION becomuna_auth.launch_lock_workstream(p_launch uuid,p_key text)
RETURNS launch_workstreams LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE found_row launch_workstreams%ROWTYPE;
BEGIN
  SELECT * INTO found_row FROM launch_workstreams w WHERE w.launch_id=p_launch AND w.key=p_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'workstream not found' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN found_row;
END $$;

-- Evidence must name retained input of this launch and an existing text span.
-- Offsets count Unicode characters, not UTF-16 units. Locks the input so a
-- concurrent redaction cannot interleave.
CREATE FUNCTION becomuna_auth.launch_evidence_valid(p_launch uuid,p_evidence jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE item jsonb; source launch_inputs%ROWTYPE;
BEGIN
  IF p_evidence IS NULL THEN RETURN true; END IF;
  IF jsonb_typeof(p_evidence)<>'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p_evidence)>20 THEN RETURN false; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_evidence) LOOP
    IF jsonb_typeof(item)<>'object' THEN RETURN false; END IF;
    IF (item-ARRAY['inputId','start','end'])<>'{}'::jsonb
      OR coalesce(item->>'inputId','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
      OR (item ? 'start')<>(item ? 'end') THEN RETURN false; END IF;
    SELECT * INTO source FROM launch_inputs i WHERE i.id=(item->>'inputId')::uuid
      AND i.launch_id=p_launch AND i.redacted_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF item ? 'start' THEN
      IF source.content IS NULL OR coalesce(item->>'start','') !~ '^[0-9]{1,6}$'
        OR coalesce(item->>'end','') !~ '^[0-9]{1,6}$' THEN RETURN false; END IF;
      IF (item->>'end')::integer<=(item->>'start')::integer
        OR (item->>'end')::integer>char_length(source.content) THEN RETURN false; END IF;
    END IF;
  END LOOP;
  RETURN true;
END $$;

-- Structural envelope for every workstream. Value types per path belong to the
-- versioned API contract; this rejects shapes no workstream accepts.
CREATE FUNCTION becomuna_auth.launch_require_brief_changes(
  p_launch uuid,p_changes jsonb,p_assistant boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE entry record; alternative jsonb; valid boolean;
  path_format constant text:='^[a-z][A-Za-z0-9]{0,39}(\.[a-z][A-Za-z0-9]{0,39}){1,2}$';
BEGIN
  valid:=p_changes IS NOT NULL AND jsonb_typeof(p_changes)='object';
  IF valid THEN
    valid:=(p_changes-ARRAY['set','clear'])='{}'::jsonb
      AND coalesce(jsonb_typeof(p_changes->'set'),'')='object'
      AND coalesce(jsonb_typeof(p_changes->'clear'),'')='array'
      AND octet_length(p_changes::text)<=262144;
  END IF;
  IF valid IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'invalid launch brief changes' USING ERRCODE='check_violation';
  END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(p_changes->'set'))+jsonb_array_length(p_changes->'clear')
      NOT BETWEEN 1 AND 60
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes->'clear') c
      WHERE jsonb_typeof(c)<>'string' OR (p_changes->'set') ? (c#>>'{}') OR (c#>>'{}') !~ path_format) THEN
    RAISE EXCEPTION 'invalid launch brief changes' USING ERRCODE='check_violation';
  END IF;
  FOR entry IN SELECT e.key,e.value FROM jsonb_each(p_changes->'set') e LOOP
    valid:=entry.key ~ path_format AND jsonb_typeof(entry.value)='object';
    IF valid AND entry.value ? 'note' THEN
      valid:=jsonb_typeof(entry.value->'note')='string' AND char_length(entry.value->>'note') BETWEEN 1 AND 1000;
    END IF;
    IF valid THEN
      CASE coalesce(entry.value->>'state','')
        WHEN 'known' THEN
          valid:=(entry.value-ARRAY['state','value','basis','evidence','note'])='{}'::jsonb
            AND entry.value ? 'value' AND jsonb_typeof(entry.value->'value')<>'null'
            AND coalesce(entry.value->>'basis','') IN ('source','inferred','recommended','user_confirmed')
            AND NOT (p_assistant AND entry.value->>'basis'='user_confirmed')
            AND NOT (entry.value->>'basis'='source'
              AND coalesce(entry.value->'evidence','[]'::jsonb)='[]'::jsonb)
            AND becomuna_auth.launch_evidence_valid(p_launch,entry.value->'evidence');
        WHEN 'unknown' THEN
          valid:=(entry.value-ARRAY['state','note'])='{}'::jsonb;
        WHEN 'conflicted' THEN
          valid:=(entry.value-ARRAY['state','alternatives','note'])='{}'::jsonb
            AND coalesce(jsonb_typeof(entry.value->'alternatives'),'')='array';
          IF valid THEN
            valid:=jsonb_array_length(entry.value->'alternatives') BETWEEN 2 AND 5;
            FOR alternative IN SELECT a.value FROM jsonb_array_elements(entry.value->'alternatives') a LOOP
              IF jsonb_typeof(alternative)<>'object' THEN valid:=false; EXIT; END IF;
              valid:=valid AND (alternative-ARRAY['value','evidence'])='{}'::jsonb
                AND alternative ? 'value' AND jsonb_typeof(alternative->'value')<>'null'
                AND becomuna_auth.launch_evidence_valid(p_launch,alternative->'evidence');
            END LOOP;
          END IF;
        ELSE valid:=false;
      END CASE;
    END IF;
    IF valid IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'invalid launch brief field' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
END $$;

-- The only writer of brief revisions. Merges named paths into the current head
-- and refuses to alter any path that carries a current approved decision.
CREATE FUNCTION becomuna_auth.launch_write_brief(
  p_session uuid,p_actor uuid,p_target uuid,p_stream launch_workstreams,p_id uuid,
  p_changes jsonb,p_proposal uuid,p_assistant boolean
) RETURNS launch_brief_revisions LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE current_fields jsonb; merged jsonb; content_value jsonb; created launch_brief_revisions%ROWTYPE;
BEGIN
  IF p_stream.state NOT IN ('not_started','in_progress','blocked') THEN
    RAISE EXCEPTION 'workstream is under review' USING ERRCODE='check_violation';
  END IF;
  PERFORM becomuna_auth.launch_require_brief_changes(p_stream.launch_id,p_changes,p_assistant);
  SELECT r.content->'fields' INTO current_fields FROM launch_brief_revisions r
    WHERE r.workstream_id=p_stream.id AND r.revision=p_stream.brief_revision;
  current_fields:=coalesce(current_fields,'{}'::jsonb);
  merged:=(current_fields-ARRAY(SELECT jsonb_array_elements_text(p_changes->'clear')))||(p_changes->'set');
  IF merged=current_fields THEN
    RAISE EXCEPTION 'launch brief is unchanged' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS(SELECT 1 FROM launch_decisions d WHERE d.workstream_id=p_stream.id AND d.state='approved'
    AND (merged->d.path) IS DISTINCT FROM d.field) THEN
    RAISE EXCEPTION 'approved decision must be reconsidered first' USING ERRCODE='check_violation';
  END IF;
  content_value:=jsonb_build_object('fields',merged);
  INSERT INTO launch_brief_revisions(id,workstream_id,revision,schema,content,changes,digest,proposal_id,created_by)
  VALUES(p_id,p_stream.id,p_stream.brief_revision+1,'launch-brief/v1',content_value,p_changes,
    encode(sha256(convert_to(content_value::text,'UTF8')),'hex'),p_proposal,p_actor)
  RETURNING * INTO created;
  UPDATE launch_workstreams w SET brief_revision=created.revision,revision=w.revision+1,
    state=CASE WHEN w.state='not_started' THEN 'in_progress' ELSE w.state END,
    updated_by=p_actor,updated_at=clock_timestamp() WHERE w.id=p_stream.id;
  PERFORM becomuna_auth.ws06_record_event(p_session,p_target,'launch_brief.revised','launch_brief_revision',p_id,
    jsonb_build_object('workstream',p_stream.key,'revision',created.revision,'digest',created.digest,
      'proposalId',p_proposal,'paths',(SELECT jsonb_agg(paths.k ORDER BY paths.k) FROM (
        SELECT jsonb_object_keys(p_changes->'set') AS k
        UNION SELECT jsonb_array_elements_text(p_changes->'clear')) paths)));
  RETURN created;
END $$;

CREATE FUNCTION becomuna_auth.launch_open_workspace(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; added integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  IF EXISTS(SELECT 1 FROM launch_workstreams w WHERE w.launch_id=p_launch) THEN RETURN p_launch; END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  INSERT INTO launch_workstreams(id,launch_id,key,updated_by)
  SELECT gen_random_uuid(),p_launch,k,actor_id FROM unnest(ARRAY['website_brand','programs_curriculum',
    'faculty_staffing','outreach_recruitment','enrollment_registration','operational_readiness',
    'opening_readiness_review','site_operations_transition']) k
  ON CONFLICT (launch_id,key) DO NOTHING;
  GET DIAGNOSTICS added=ROW_COUNT;
  IF added>0 THEN
    PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_workspace.opened','launch_workflow',p_launch,
      jsonb_build_object('workstreams',added));
  END IF;
  RETURN p_launch;
END $$;

CREATE FUNCTION becomuna_auth.launch_read_workspace(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid
) RETURNS TABLE(id uuid,key text,state text,revision integer,brief_revision integer,blocker text,
  updated_at timestamptz,fields jsonb,decided_paths jsonb,open_proposals integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN QUERY SELECT w.id,w.key,w.state,w.revision,w.brief_revision,w.blocker,w.updated_at,
    coalesce(r.content->'fields','{}'::jsonb),
    (SELECT coalesce(jsonb_agg(d.path ORDER BY d.path),'[]'::jsonb) FROM launch_decisions d
      WHERE d.workstream_id=w.id AND d.state='approved'),
    (SELECT count(*)::integer FROM launch_proposals p WHERE p.workstream_id=w.id AND p.state='submitted')
  FROM launch_workstreams w
  LEFT JOIN launch_brief_revisions r ON r.workstream_id=w.id AND r.revision=w.brief_revision
  WHERE w.launch_id=p_launch;
END $$;

CREATE FUNCTION becomuna_auth.launch_append_input(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_id uuid,p_workstream text,p_kind text,p_label text,p_content text,p_source_uri text,
  p_document_version uuid,p_observed_at timestamptz,p_rights text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream_id uuid; input_digest text; existing launch_inputs%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  IF p_workstream IS NOT NULL THEN
    SELECT w.id INTO stream_id FROM launch_workstreams w WHERE w.launch_id=p_launch AND w.key=p_workstream;
    IF stream_id IS NULL THEN RAISE EXCEPTION 'workstream not found' USING ERRCODE='insufficient_privilege'; END IF;
  END IF;
  -- The digest is computed here, never accepted from the caller.
  input_digest:=CASE p_kind
    WHEN 'text' THEN encode(sha256(convert_to(p_content,'UTF8')),'hex')
    WHEN 'url' THEN encode(sha256(convert_to(p_source_uri,'UTF8')),'hex')
    WHEN 'document' THEN (SELECT v.digest FROM document_versions v JOIN documents d ON d.id=v.document_id
      WHERE v.id=p_document_version AND d.owner_id=p_organization) END;
  SELECT * INTO existing FROM launch_inputs i WHERE i.id=p_id;
  IF FOUND THEN
    IF existing.launch_id=p_launch AND existing.workstream_id IS NOT DISTINCT FROM stream_id
      AND existing.kind=p_kind AND existing.label=p_label AND existing.digest IS NOT DISTINCT FROM input_digest
      AND existing.document_version_id IS NOT DISTINCT FROM p_document_version
      AND existing.observed_at IS NOT DISTINCT FROM p_observed_at AND existing.rights_basis=p_rights THEN
      RETURN p_id;
    END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF input_digest IS NULL THEN
    RAISE EXCEPTION 'launch input source unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO launch_inputs(id,launch_id,workstream_id,kind,label,content,source_uri,document_version_id,
    digest,observed_at,rights_basis,created_by)
  VALUES(p_id,p_launch,stream_id,p_kind,p_label,p_content,p_source_uri,p_document_version,input_digest,
    p_observed_at,p_rights,actor_id);
  -- Audit the identity of the input, never its private text.
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_input.appended','launch_input',p_id,
    jsonb_build_object('launchId',p_launch,'workstream',p_workstream,'kind',p_kind,'digest',input_digest));
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.launch_redact_input(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_input uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; existing launch_inputs%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  SELECT * INTO existing FROM launch_inputs i WHERE i.id=p_input AND i.launch_id=p_launch FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch input not found' USING ERRCODE='insufficient_privilege'; END IF;
  IF existing.redacted_at IS NOT NULL THEN
    IF existing.redacted_by=actor_id AND existing.redaction_reason=p_reason THEN RETURN p_input; END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  UPDATE launch_inputs i SET content=NULL,source_uri=NULL,redacted_at=clock_timestamp(),
    redacted_by=actor_id,redaction_reason=p_reason WHERE i.id=p_input;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_input.redacted','launch_input',p_input,
    jsonb_build_object('launchId',p_launch,'digest',existing.digest));
  RETURN p_input;
END $$;

CREATE FUNCTION becomuna_auth.launch_list_inputs(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,p_input uuid,p_limit integer,p_after uuid
) RETURNS TABLE(id uuid,workstream text,kind text,label text,content text,source_uri text,
  document_version_id uuid,digest text,observed_at timestamptz,rights_basis text,created_by uuid,
  created_at timestamptz,redacted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN QUERY SELECT i.id,w.key,i.kind,i.label,i.content,i.source_uri,i.document_version_id,i.digest,
    i.observed_at,i.rights_basis,i.created_by,i.created_at,i.redacted_at
  FROM launch_inputs i LEFT JOIN launch_workstreams w ON w.id=i.workstream_id
  WHERE i.launch_id=p_launch AND (p_input IS NULL OR i.id=p_input)
    AND (p_after IS NULL OR (i.created_at,i.id)<(SELECT a.created_at,a.id FROM launch_inputs a
      WHERE a.id=p_after AND a.launch_id=p_launch))
  ORDER BY i.created_at DESC,i.id DESC LIMIT least(greatest(p_limit,1),100);
END $$;

CREATE FUNCTION becomuna_auth.launch_revise_brief(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_workstream text,p_id uuid,p_expected_revision integer,p_changes jsonb
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream launch_workstreams%ROWTYPE; existing launch_brief_revisions%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  stream:=becomuna_auth.launch_lock_workstream(p_launch,p_workstream);
  SELECT * INTO existing FROM launch_brief_revisions r WHERE r.id=p_id;
  IF FOUND THEN
    IF existing.workstream_id=stream.id AND existing.changes=p_changes AND existing.proposal_id IS NULL THEN
      RETURN existing.revision;
    END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF stream.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'workstream revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  existing:=becomuna_auth.launch_write_brief(p_session,actor_id,target,stream,p_id,p_changes,NULL,false);
  RETURN existing.revision;
END $$;

CREATE FUNCTION becomuna_auth.launch_list_brief_revisions(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,p_workstream text,
  p_revision integer,p_limit integer,p_after uuid
) RETURNS TABLE(id uuid,revision integer,schema text,content jsonb,changes jsonb,digest text,
  proposal_id uuid,created_by uuid,created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN QUERY SELECT r.id,r.revision,r.schema,r.content,r.changes,r.digest,r.proposal_id,r.created_by,r.created_at
  FROM launch_brief_revisions r JOIN launch_workstreams w ON w.id=r.workstream_id
  WHERE w.launch_id=p_launch AND w.key=p_workstream AND (p_revision IS NULL OR r.revision=p_revision)
    AND (p_after IS NULL OR r.revision<(SELECT a.revision FROM launch_brief_revisions a
      WHERE a.id=p_after AND a.workstream_id=w.id))
  ORDER BY r.revision DESC LIMIT least(greatest(p_limit,1),100);
END $$;

CREATE FUNCTION becomuna_auth.launch_approve_decisions(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_workstream text,p_expected_revision integer,p_ids uuid[],p_paths text[]
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream launch_workstreams%ROWTYPE; head launch_brief_revisions%ROWTYPE; matched integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  IF coalesce(cardinality(p_ids),0) NOT BETWEEN 1 AND 60 OR cardinality(p_ids)<>coalesce(cardinality(p_paths),0)
    OR (SELECT count(DISTINCT p) FROM unnest(p_paths) p)<>cardinality(p_paths) THEN
    RAISE EXCEPTION 'invalid launch decisions' USING ERRCODE='check_violation';
  END IF;
  stream:=becomuna_auth.launch_lock_workstream(p_launch,p_workstream);
  IF EXISTS(SELECT 1 FROM launch_decisions d WHERE d.id=ANY(p_ids)) THEN
    SELECT count(*) INTO matched FROM unnest(p_ids,p_paths) s(id,path)
      JOIN launch_decisions d ON d.id=s.id AND d.path=s.path AND d.workstream_id=stream.id AND d.decided_by=actor_id;
    -- One command writes its decisions in one transaction, so a replay naming
    -- only part of the original batch is a different payload.
    IF matched=cardinality(p_ids) AND matched=(SELECT count(*) FROM launch_decisions d
      WHERE d.workstream_id=stream.id AND d.decided_by=actor_id AND d.created_at=(
        SELECT b.created_at FROM launch_decisions b WHERE b.id=p_ids[1])) THEN RETURN stream.revision; END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF stream.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'workstream revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF stream.state NOT IN ('in_progress','blocked','ready_for_review') THEN
    RAISE EXCEPTION 'workstream does not accept decisions' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO head FROM launch_brief_revisions r WHERE r.workstream_id=stream.id AND r.revision=stream.brief_revision;
  IF EXISTS(SELECT 1 FROM unnest(p_paths) p WHERE (head.content->'fields'->p->>'state') IS DISTINCT FROM 'known') THEN
    RAISE EXCEPTION 'only a known value can be approved' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO launch_decisions(id,workstream_id,brief_revision_id,path,field,decided_by)
  SELECT s.id,stream.id,head.id,s.path,head.content->'fields'->s.path,actor_id FROM unnest(p_ids,p_paths) s(id,path);
  UPDATE launch_workstreams w SET revision=w.revision+1,updated_by=actor_id,updated_at=clock_timestamp()
    WHERE w.id=stream.id;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_decision.approved','launch_workstream',stream.id,
    jsonb_build_object('workstream',stream.key,'briefRevision',head.revision,'paths',to_jsonb(p_paths)));
  RETURN stream.revision+1;
END $$;

CREATE FUNCTION becomuna_auth.launch_reconsider_decision(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_workstream text,p_decision uuid,p_expected_revision integer,p_reason text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream launch_workstreams%ROWTYPE; decision launch_decisions%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  stream:=becomuna_auth.launch_lock_workstream(p_launch,p_workstream);
  SELECT * INTO decision FROM launch_decisions d WHERE d.id=p_decision AND d.workstream_id=stream.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch decision not found' USING ERRCODE='insufficient_privilege'; END IF;
  IF decision.state='reconsidered' THEN
    IF decision.reconsidered_by=actor_id AND decision.reason=p_reason THEN RETURN stream.revision; END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF stream.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'workstream revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF stream.state NOT IN ('in_progress','blocked') THEN
    RAISE EXCEPTION 'workstream is under review' USING ERRCODE='check_violation';
  END IF;
  UPDATE launch_decisions d SET state='reconsidered',reconsidered_by=actor_id,
    reconsidered_at=clock_timestamp(),reason=p_reason WHERE d.id=p_decision;
  UPDATE launch_workstreams w SET revision=w.revision+1,updated_by=actor_id,updated_at=clock_timestamp()
    WHERE w.id=stream.id;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_decision.reconsidered','launch_decision',p_decision,
    jsonb_build_object('workstream',stream.key,'path',decision.path));
  RETURN stream.revision+1;
END $$;

CREATE FUNCTION becomuna_auth.launch_list_decisions(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,p_workstream text,p_limit integer,p_after uuid
) RETURNS TABLE(id uuid,path text,field jsonb,brief_revision integer,state text,decided_by uuid,
  decided_at timestamptz,reconsidered_by uuid,reconsidered_at timestamptz,reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN QUERY SELECT d.id,d.path,d.field,r.revision,d.state,d.decided_by,d.created_at,d.reconsidered_by,
    d.reconsidered_at,d.reason
  FROM launch_decisions d JOIN launch_workstreams w ON w.id=d.workstream_id
  JOIN launch_brief_revisions r ON r.id=d.brief_revision_id
  WHERE w.launch_id=p_launch AND w.key=p_workstream
    AND (p_after IS NULL OR (d.created_at,d.id)<(SELECT a.created_at,a.id FROM launch_decisions a
      WHERE a.id=p_after AND a.workstream_id=w.id))
  ORDER BY d.created_at DESC,d.id DESC LIMIT least(greatest(p_limit,1),100);
END $$;

-- Submission never changes the brief. Nothing is applied without a human decision.
CREATE FUNCTION becomuna_auth.launch_submit_proposal(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_workstream text,p_id uuid,p_base_revision integer,p_origin text,p_changes jsonb,p_findings jsonb,p_generator jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream launch_workstreams%ROWTYPE; existing launch_proposals%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  stream:=becomuna_auth.launch_lock_workstream(p_launch,p_workstream);
  SELECT * INTO existing FROM launch_proposals p WHERE p.id=p_id;
  IF FOUND THEN
    IF existing.workstream_id=stream.id AND existing.base_brief_revision=p_base_revision
      AND existing.origin=p_origin AND existing.changes=p_changes AND existing.findings=p_findings
      AND existing.generator IS NOT DISTINCT FROM p_generator THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF stream.brief_revision IS DISTINCT FROM p_base_revision THEN
    RAISE EXCEPTION 'brief revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  PERFORM becomuna_auth.launch_require_brief_changes(p_launch,p_changes,p_origin='assistant');
  IF EXISTS(SELECT 1 FROM launch_decisions d WHERE d.workstream_id=stream.id AND d.state='approved'
    AND ((p_changes->'clear') ? d.path
      OR ((p_changes->'set') ? d.path AND (p_changes->'set'->d.path) IS DISTINCT FROM d.field))) THEN
    RAISE EXCEPTION 'approved decision must be reconsidered first' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO launch_proposals(id,workstream_id,base_brief_revision,origin,changes,findings,generator,created_by)
  VALUES(p_id,stream.id,p_base_revision,p_origin,p_changes,p_findings,p_generator,actor_id);
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_proposal.submitted','launch_proposal',p_id,
    jsonb_build_object('workstream',stream.key,'origin',p_origin,'baseBriefRevision',p_base_revision));
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.launch_decide_proposal(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_workstream text,p_proposal uuid,p_expected_revision integer,p_decision text,p_note text,p_brief_id uuid
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream launch_workstreams%ROWTYPE; proposal launch_proposals%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  IF p_decision IS NULL OR p_decision NOT IN ('applied','rejected') THEN
    RAISE EXCEPTION 'invalid proposal decision' USING ERRCODE='check_violation';
  END IF;
  stream:=becomuna_auth.launch_lock_workstream(p_launch,p_workstream);
  SELECT * INTO proposal FROM launch_proposals p WHERE p.id=p_proposal AND p.workstream_id=stream.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch proposal not found' USING ERRCODE='insufficient_privilege'; END IF;
  IF proposal.state<>'submitted' THEN
    IF proposal.state=p_decision AND proposal.decided_by=actor_id
      AND proposal.decision_note IS NOT DISTINCT FROM p_note THEN RETURN stream.revision; END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF stream.revision IS DISTINCT FROM p_expected_revision
    OR (p_decision='applied' AND proposal.base_brief_revision<>stream.brief_revision) THEN
    RAISE EXCEPTION 'workstream revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF p_decision='applied' THEN
    PERFORM becomuna_auth.launch_write_brief(p_session,actor_id,target,stream,p_brief_id,proposal.changes,
      proposal.id,proposal.origin='assistant');
  END IF;
  UPDATE launch_proposals p SET state=p_decision,decided_by=actor_id,decided_at=clock_timestamp(),
    decision_note=p_note WHERE p.id=p_proposal;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_proposal.'||p_decision,'launch_proposal',p_proposal,
    jsonb_build_object('workstream',stream.key,'origin',proposal.origin));
  RETURN (SELECT w.revision FROM launch_workstreams w WHERE w.id=stream.id);
END $$;

CREATE FUNCTION becomuna_auth.launch_list_proposals(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,p_workstream text,p_proposal uuid,
  p_limit integer,p_after uuid
) RETURNS TABLE(id uuid,base_brief_revision integer,origin text,changes jsonb,findings jsonb,generator jsonb,
  state text,created_by uuid,created_at timestamptz,decided_by uuid,decided_at timestamptz,decision_note text,
  applied_brief_revision integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN QUERY SELECT p.id,p.base_brief_revision,p.origin,p.changes,p.findings,p.generator,p.state,p.created_by,
    p.created_at,p.decided_by,p.decided_at,p.decision_note,r.revision
  FROM launch_proposals p JOIN launch_workstreams w ON w.id=p.workstream_id
  LEFT JOIN launch_brief_revisions r ON r.proposal_id=p.id
  WHERE w.launch_id=p_launch AND w.key=p_workstream AND (p_proposal IS NULL OR p.id=p_proposal)
    AND (p_after IS NULL OR (p.created_at,p.id)<(SELECT a.created_at,a.id FROM launch_proposals a
      WHERE a.id=p_after AND a.workstream_id=w.id))
  ORDER BY p.created_at DESC,p.id DESC LIMIT least(greatest(p_limit,1),100);
END $$;

-- Private workstream review. It publishes nothing and grants no authority to operate.
CREATE FUNCTION becomuna_auth.launch_transition_workstream(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_workstream text,p_expected_revision integer,p_state text,p_blocker text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream launch_workstreams%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  stream:=becomuna_auth.launch_lock_workstream(p_launch,p_workstream);
  IF stream.state=p_state AND stream.revision=p_expected_revision+1 AND stream.updated_by=actor_id
    AND stream.blocker IS NOT DISTINCT FROM p_blocker THEN RETURN stream.revision; END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF stream.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'workstream revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF coalesce((stream.state,p_state) IN (
    ('not_started','in_progress'),('not_started','blocked'),('in_progress','blocked'),('blocked','in_progress'),
    ('in_progress','ready_for_review'),('ready_for_review','in_progress'),('ready_for_review','approved'),
    ('approved','in_progress')),false)=false THEN
    RAISE EXCEPTION 'workstream transition is not allowed' USING ERRCODE='check_violation';
  END IF;
  IF p_state IN ('ready_for_review','approved') AND NOT EXISTS(
    SELECT 1 FROM launch_brief_revisions r WHERE r.workstream_id=stream.id AND r.revision=stream.brief_revision
      AND NOT EXISTS(SELECT 1 FROM jsonb_each(r.content->'fields') f WHERE f.value->>'state'<>'known')) THEN
    RAISE EXCEPTION 'workstream brief has unresolved values' USING ERRCODE='check_violation';
  END IF;
  -- Hold the prerequisite workstreams so a concurrent reopening cannot
  -- interleave. Only earlier workstreams are locked, so reviews cannot deadlock.
  IF p_state='approved' AND stream.key IN ('opening_readiness_review','site_operations_transition') THEN
    PERFORM 1 FROM launch_workstreams w WHERE w.launch_id=p_launch AND w.id<>stream.id
      AND w.key<>'site_operations_transition' ORDER BY w.key FOR SHARE;
    IF EXISTS(SELECT 1 FROM launch_workstreams w WHERE w.launch_id=p_launch AND w.state<>'approved'
      AND w.id<>stream.id AND w.key<>'site_operations_transition') THEN
      RAISE EXCEPTION 'prerequisite workstreams are not approved' USING ERRCODE='check_violation';
    END IF;
    IF stream.key='site_operations_transition' AND NOT EXISTS(
      SELECT 1 FROM operating_authorizations a WHERE a.operation_id=p_operation AND a.state='approved'
        AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())) THEN
      RAISE EXCEPTION 'operating authorization is required' USING ERRCODE='check_violation';
    END IF;
  END IF;
  -- Reopening an approved prerequisite while a later review stands would leave
  -- that review asserting something no longer true.
  IF stream.state='approved' AND EXISTS(SELECT 1 FROM launch_workstreams w WHERE w.launch_id=p_launch
    AND w.state='approved' AND w.id<>stream.id
    AND ((stream.key NOT IN ('opening_readiness_review','site_operations_transition') AND w.key='opening_readiness_review')
      OR (stream.key<>'site_operations_transition' AND w.key='site_operations_transition'))) THEN
    RAISE EXCEPTION 'a dependent review must be reopened first' USING ERRCODE='check_violation';
  END IF;
  UPDATE launch_workstreams w SET state=p_state,blocker=p_blocker,revision=w.revision+1,
    updated_by=actor_id,updated_at=clock_timestamp() WHERE w.id=stream.id;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_workstream.transitioned','launch_workstream',stream.id,
    jsonb_build_object('workstream',stream.key,'from',stream.state,'to',p_state,'briefRevision',stream.brief_revision));
  RETURN stream.revision+1;
END $$;

-- Links an approved brief revision to an output its owning domain already holds.
-- The link asserts lineage only; the output keeps its own state and approvals.
CREATE FUNCTION becomuna_auth.launch_link_output(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_workstream text,p_id uuid,p_brief_revision integer,p_kind text,p_output uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream launch_workstreams%ROWTYPE; brief_id uuid; existing launch_output_links%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  stream:=becomuna_auth.launch_lock_workstream(p_launch,p_workstream);
  SELECT r.id INTO brief_id FROM launch_brief_revisions r WHERE r.workstream_id=stream.id AND r.revision=p_brief_revision;
  SELECT * INTO existing FROM launch_output_links l WHERE l.id=p_id;
  IF FOUND THEN
    IF existing.workstream_id=stream.id AND existing.brief_revision_id IS NOT DISTINCT FROM brief_id
      AND (CASE p_kind WHEN 'website_revision' THEN existing.website_revision_id
        WHEN 'course_version' THEN existing.course_version_id
        WHEN 'document_version' THEN existing.document_version_id END)=p_output THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF brief_id IS NULL OR stream.brief_revision<>p_brief_revision THEN
    RAISE EXCEPTION 'brief revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF stream.state<>'approved' THEN
    RAISE EXCEPTION 'only an approved brief can be linked to an output' USING ERRCODE='check_violation';
  END IF;
  IF NOT coalesce(CASE p_kind
    WHEN 'website_revision' THEN EXISTS(SELECT 1 FROM website_revisions r JOIN websites s ON s.id=r.website_id
      JOIN website_bindings b ON b.website_id=s.id AND b.entity_id=target
      WHERE r.id=p_output AND s.owner_id=p_organization)
    WHEN 'course_version' THEN EXISTS(SELECT 1 FROM course_versions v JOIN courses c ON c.id=v.course_id
      WHERE v.id=p_output AND c.publisher_id=p_organization)
    WHEN 'document_version' THEN EXISTS(SELECT 1 FROM document_versions v JOIN documents d ON d.id=v.document_id
      WHERE v.id=p_output AND d.owner_id=p_organization) END,false) THEN
    RAISE EXCEPTION 'launch output not found' USING ERRCODE='insufficient_privilege';
  END IF;
  INSERT INTO launch_output_links(id,workstream_id,brief_revision_id,website_revision_id,course_version_id,
    document_version_id,created_by)
  VALUES(p_id,stream.id,brief_id,CASE WHEN p_kind='website_revision' THEN p_output END,
    CASE WHEN p_kind='course_version' THEN p_output END,CASE WHEN p_kind='document_version' THEN p_output END,actor_id);
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_output.linked','launch_output_link',p_id,
    jsonb_build_object('workstream',stream.key,'kind',p_kind,'outputId',p_output,'briefRevision',p_brief_revision));
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.launch_list_outputs(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,p_workstream text,p_limit integer,p_after uuid
) RETURNS TABLE(id uuid,kind text,output_id uuid,brief_revision integer,created_by uuid,created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN QUERY SELECT l.id,CASE WHEN l.website_revision_id IS NOT NULL THEN 'website_revision'
      WHEN l.course_version_id IS NOT NULL THEN 'course_version' ELSE 'document_version' END,
    coalesce(l.website_revision_id,l.course_version_id,l.document_version_id),r.revision,l.created_by,l.created_at
  FROM launch_output_links l JOIN launch_workstreams w ON w.id=l.workstream_id
  JOIN launch_brief_revisions r ON r.id=l.brief_revision_id
  WHERE w.launch_id=p_launch AND w.key=p_workstream
    AND (p_after IS NULL OR (l.created_at,l.id)<(SELECT a.created_at,a.id FROM launch_output_links a
      WHERE a.id=p_after AND a.workstream_id=w.id))
  ORDER BY l.created_at DESC,l.id DESC LIMIT least(greatest(p_limit,1),100);
END $$;

-- Every function starts closed; only complete commands and scoped reads open.
DO $privileges$
DECLARE routine record;
BEGIN
  FOR routine IN SELECT p.oid::regprocedure AS signature,p.proname::text AS name FROM pg_proc p
    WHERE p.pronamespace='becomuna_auth'::regnamespace AND p.proname::text=ANY(ARRAY[
      'guard_launch_input','guard_launch_decision','guard_launch_proposal','launch_workspace_scope',
      'launch_hold_open','launch_lock_workstream','launch_evidence_valid','launch_require_brief_changes',
      'launch_write_brief','launch_open_workspace','launch_read_workspace','launch_append_input',
      'launch_redact_input','launch_list_inputs','launch_revise_brief','launch_list_brief_revisions',
      'launch_approve_decisions','launch_reconsider_decision','launch_list_decisions','launch_submit_proposal',
      'launch_decide_proposal','launch_list_proposals','launch_transition_workstream','launch_link_output',
      'launch_list_outputs']) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,becomuna_app',routine.signature);
    IF routine.name=ANY(ARRAY['launch_open_workspace','launch_read_workspace','launch_append_input',
      'launch_redact_input','launch_list_inputs','launch_revise_brief','launch_list_brief_revisions',
      'launch_approve_decisions','launch_reconsider_decision','launch_list_decisions','launch_submit_proposal',
      'launch_decide_proposal','launch_list_proposals','launch_transition_workstream','launch_link_output',
      'launch_list_outputs']) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO becomuna_app',routine.signature);
    END IF;
  END LOOP;
END $privileges$;
