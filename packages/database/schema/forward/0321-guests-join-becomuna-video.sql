-- 0321: a guest invited by email joins the event's Becomuna video.
-- Additive; changes no row. Replaces three functions and adds one.
--
-- Someone invited at the verified address of their one active account may
-- join that event's or appointment's Becomuna-hosted video while signed in to
-- it, as an invited person may: as a participant, in the same hours, after
-- the same waiting room, and not once they decline or are removed. An address
-- without an account still opens no meeting.

-- The open guest invitations sent to a person's verified addresses, one for
-- each event whose guests have been told of it.
CREATE FUNCTION becomuna_auth.calendar_guest_invitations_of(p_person uuid)
RETURNS TABLE(event_id uuid,guest_id uuid,response_state text,responded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (g.event_id) g.event_id,g.id,g.response_state,g.responded_at
  FROM public.person_contacts mine
  JOIN public.persons me ON me.id=mine.person_id AND me.status='active'
  JOIN public.calendar_guests g ON g.email=lower(btrim(mine.value)) AND g.removed_at IS NULL
  WHERE mine.person_id=p_person AND mine.kind='email' AND mine.verified_at IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM public.person_contacts other
      JOIN public.persons p ON p.id=other.person_id AND p.status='active'
      WHERE other.kind='email' AND other.verified_at IS NOT NULL
        AND lower(btrim(other.value))=g.email AND other.person_id<>mine.person_id)
    AND becomuna_auth.calendar_guests_informed(g.event_id)
  ORDER BY g.event_id,g.invited_at,g.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_guest_invitations_of(uuid) FROM PUBLIC,becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_guest_invitations()
RETURNS TABLE(event_id uuid,guest_id uuid,response_state text,responded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT i.event_id,i.guest_id,i.response_state,i.responded_at
  FROM becomuna_auth.calendar_guest_invitations_of(becomuna_auth.actor()) i
$$;

-- As in 0169, and a guest who has not declined.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_event_meeting_attendee(
  p_person uuid,p_event uuid,p_interest uuid,p_organization uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
      SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=p_event AND cp.person_id=p_person AND cp.role='invitee'
        AND cp.response_state IS DISTINCT FROM 'declined')
    OR EXISTS(
      SELECT 1 FROM public.interest_event_registrations r
      JOIN public.prospects pr ON pr.id=r.prospect_id
      WHERE r.event_id=p_interest AND r.state IN ('registered','attended')
        AND pr.person_id=p_person AND pr.owner_id=p_organization)
    OR EXISTS(
      SELECT 1 FROM becomuna_auth.calendar_guest_invitations_of(p_person) g
      WHERE g.event_id=p_event AND g.response_state<>'declined')
$$;

-- As in 0171, and a guest who has not declined.
CREATE OR REPLACE FUNCTION becomuna_auth.appointment_meeting_access(p_actor uuid,p_event uuid)
RETURNS TABLE(calendar_event_id uuid,organization_id uuid,event_state text,
  starts_at timestamptz,ends_at timestamptz,owner boolean,attendee boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.calendar_event_id,s.organization_id,s.event_state,s.starts_at,s.ends_at,
    s.owner_person_id=p_actor,
    EXISTS(SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=s.calendar_event_id AND cp.person_id=p_actor
        AND cp.role='invitee' AND cp.response_state<>'declined')
    OR EXISTS(SELECT 1 FROM becomuna_auth.calendar_guest_invitations_of(p_actor) g
      WHERE g.event_id=s.calendar_event_id AND g.response_state<>'declined')
  FROM becomuna_auth.appointment_meeting_scope(p_event) s
$$;
