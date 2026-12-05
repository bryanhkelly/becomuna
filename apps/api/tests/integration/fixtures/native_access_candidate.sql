-- Disposable WS01 fixture: seed only; native schema and commands come from canonical migration 0054.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'becomuna_test_ws01' THEN
    RAISE EXCEPTION 'native access candidate requires disposable WS01 test database';
  END IF;
END
$guard$;

INSERT INTO auth_identities (id, account_id, issuer, subject) VALUES
  ('f1000000-0000-4000-8000-0000000001c0', 'f1000000-0000-4000-8000-0000000000a0', 'urn:becomuna:native', 'learner-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c1', 'f1000000-0000-4000-8000-0000000000a1', 'urn:becomuna:native', 'teacher-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c2', 'f1000000-0000-4000-8000-0000000000a2', 'urn:becomuna:native', 'guardian-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c3', 'f1000000-0000-4000-8000-0000000000a3', 'urn:becomuna:native', 'learner-b@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c4', 'f1000000-0000-4000-8000-0000000000a4', 'urn:becomuna:native', 'teacher-b@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c5', 'f1000000-0000-4000-8000-0000000000a5', 'urn:becomuna:native', 'finance-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c6', 'f1000000-0000-4000-8000-0000000000a6', 'urn:becomuna:native', 'staff-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c7', 'f1000000-0000-4000-8000-0000000000a7', 'urn:becomuna:native', 'outsider@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c8', 'f1000000-0000-4000-8000-0000000000a8', 'urn:becomuna:native', 'disabled-user@example.invalid');

INSERT INTO native_access_credentials (id, account_id, email, credential_hash, expires_at) VALUES
  ('f1000000-0000-4000-8000-0000000001d0', 'f1000000-0000-4000-8000-0000000000a0', 'learner-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d1', 'f1000000-0000-4000-8000-0000000000a1', 'teacher-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d2', 'f1000000-0000-4000-8000-0000000000a2', 'guardian-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d3', 'f1000000-0000-4000-8000-0000000000a3', 'learner-b@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d4', 'f1000000-0000-4000-8000-0000000000a4', 'teacher-b@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d5', 'f1000000-0000-4000-8000-0000000000a5', 'finance-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d6', 'f1000000-0000-4000-8000-0000000000a6', 'staff-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d7', 'f1000000-0000-4000-8000-0000000000a7', 'outsider@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d8', 'f1000000-0000-4000-8000-0000000000a8', 'disabled-user@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years');

COMMIT;
