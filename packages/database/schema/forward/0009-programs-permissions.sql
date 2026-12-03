-- Keep internal enrollment checks private to their owning security-definer commands.
REVOKE ALL ON FUNCTION becomuna_auth.assert_class_enrollment_eligible(uuid,uuid,uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.enrollment_actor_may_represent(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
