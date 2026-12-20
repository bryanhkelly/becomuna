-- My contacts: the people a person keeps for themselves.
--
-- People belongs to a person. Beside the circles their classes and family
-- give them and the people of their organizations, everyone may keep their
-- own contacts: a name and, if they choose, an email, a phone, where the
-- contact works and a note. A contact is a private record of its owner. It
-- is not a person on the platform, appears in no organization's directory,
-- and only its owner reads, changes or deletes it. Deleting removes it.
--
-- Saving and deleting are audited without the contact's details, so the
-- history shows that a person changed their contacts but not what they keep.

CREATE TABLE public.personal_contacts (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  owner_person_id uuid NOT NULL REFERENCES public.persons(id),
  name text NOT NULL,
  email text,
  phone text,
  organization_name text,
  notes text,
  CONSTRAINT personal_contacts_name_check
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT personal_contacts_email_check
    CHECK (email IS NULL OR (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 254
      AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  CONSTRAINT personal_contacts_phone_check
    CHECK (phone IS NULL OR (phone = btrim(phone) AND char_length(phone) BETWEEN 3 AND 40
      AND phone ~ '^[0-9+() .-]+$')),
  CONSTRAINT personal_contacts_organization_check
    CHECK (organization_name IS NULL OR (organization_name = btrim(organization_name)
      AND char_length(organization_name) BETWEEN 1 AND 200)),
  CONSTRAINT personal_contacts_notes_check
    CHECK (notes IS NULL OR char_length(notes) BETWEEN 1 AND 2000)
);
CREATE INDEX personal_contacts_owner_idx ON public.personal_contacts (owner_person_id);
REVOKE ALL ON public.personal_contacts FROM PUBLIC, becomuna_app;

-- The signed-in person's contacts, by name.
CREATE FUNCTION becomuna_auth.my_contacts()
RETURNS TABLE (
  id uuid,
  name text,
  email text,
  phone text,
  organization_name text,
  notes text,
  updated_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT c.id, c.name, c.email, c.phone, c.organization_name, c.notes, c.updated_at
  FROM personal_contacts c
  WHERE c.owner_person_id = becomuna_auth.actor()
  ORDER BY lower(c.name), c.id
$$;

-- Adds a contact, or changes one the signed-in person keeps. Blank values
-- are saved as absent. A person keeps at most 1000 contacts.
CREATE FUNCTION becomuna_auth.save_my_contact(
  p_session uuid, p_digest text, p_contact uuid,
  p_name text, p_email text, p_phone text, p_organization text, p_notes text
) RETURNS TABLE (
  id uuid,
  name text,
  email text,
  phone text,
  organization_name text,
  notes text,
  updated_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  existing personal_contacts%ROWTYPE;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_organization text := nullif(btrim(coalesce(p_organization, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  saved personal_contacts%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_contact IS NULL THEN
    RAISE EXCEPTION 'contact is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM personal_contacts c WHERE c.id = p_contact FOR UPDATE;
  IF FOUND THEN
    IF existing.owner_person_id IS DISTINCT FROM actor_id THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE personal_contacts c SET
      name = v_name, email = v_email, phone = v_phone,
      organization_name = v_organization, notes = v_notes,
      updated_at = clock_timestamp()
    WHERE c.id = p_contact
    RETURNING * INTO saved;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtext('personal_contacts'), hashtext(actor_id::text));
    IF (SELECT count(*) FROM personal_contacts c WHERE c.owner_person_id = actor_id) >= 1000 THEN
      RAISE EXCEPTION 'contact limit reached' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO personal_contacts (id, owner_person_id, name, email, phone, organization_name, notes)
    VALUES (p_contact, actor_id, v_name, v_email, v_phone, v_organization, v_notes)
    RETURNING * INTO saved;
  END IF;
  INSERT INTO audit_events (id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), actor_id, NULL, 'personal_contact.saved', 'personal_contact',
    saved.id, clock_timestamp(), jsonb_build_object('created', existing.id IS NULL), p_session);
  RETURN QUERY SELECT saved.id, saved.name, saved.email, saved.phone,
    saved.organization_name, saved.notes, saved.updated_at;
END $$;

-- Deletes a contact the signed-in person keeps. Deleting one that is gone,
-- or that is not theirs, changes nothing and returns false.
CREATE FUNCTION becomuna_auth.delete_my_contact(p_session uuid, p_digest text, p_contact uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  removed uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  DELETE FROM personal_contacts c
  WHERE c.id = p_contact AND c.owner_person_id = actor_id
  RETURNING c.id INTO removed;
  IF removed IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO audit_events (id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), actor_id, NULL, 'personal_contact.deleted', 'personal_contact',
    removed, clock_timestamp(), '{}'::jsonb, p_session);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.my_contacts() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.save_my_contact(uuid, text, uuid, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.delete_my_contact(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_contacts() TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_my_contact(uuid, text, uuid, text, text, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.delete_my_contact(uuid, text, uuid) TO becomuna_app;
