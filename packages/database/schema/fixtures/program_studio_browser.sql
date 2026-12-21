-- Disposable browser regression only. A site of the platform administrator's
-- organization (0001), so Program Studio's Calendar step has a site to
-- choose.
BEGIN;

INSERT INTO sites(id,name,kind,timezone,status,owner_id)
VALUES('10000012-0000-4000-8000-000000000001','Browser studio hall','physical','America/Chicago','active',
  '10000000-0000-4000-8000-000000000001');

COMMIT;
