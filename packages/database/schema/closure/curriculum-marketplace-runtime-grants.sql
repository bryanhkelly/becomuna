-- Proposed exact activation grants: apply only with the coordinated migration.
-- The runtime login receives authority through SET LOCAL ROLE becomuna_app.
GRANT EXECUTE ON FUNCTION becomuna_auth.list_curriculum_marketplace(uuid,text,uuid,text,integer,uuid),
  becomuna_auth.list_acquired_curriculum(uuid,text,uuid,integer,uuid),
  becomuna_auth.list_managed_curriculum_listings(uuid,text,uuid,integer,uuid),
  becomuna_auth.grant_curriculum_distribution_right(uuid,text,uuid,uuid,uuid,uuid,timestamptz),
  becomuna_auth.revoke_curriculum_distribution_right(uuid,text,uuid,uuid),
  becomuna_auth.propose_curriculum_distribution(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,timestamptz,timestamptz,uuid),
  becomuna_auth.accept_curriculum_distribution(uuid,text,uuid),
  becomuna_auth.withdraw_curriculum_listing(uuid,text,uuid,uuid),
  becomuna_auth.submit_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.fulfill_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.accrue_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid),
  becomuna_auth.list_curriculum_supplier_payables(uuid,text,uuid,integer,uuid),
  becomuna_auth.review_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid,uuid,text,numeric,uuid),
  becomuna_auth.propose_curriculum_revenue_share(uuid,text,uuid,uuid,uuid,integer,timestamptz),
  becomuna_auth.decide_curriculum_revenue_share(uuid,text,uuid,uuid,text),
  becomuna_auth.list_curriculum_revenue_shares(uuid,text,uuid,integer,uuid),
  becomuna_auth.publish_offering(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text,integer,boolean,uuid[]),
  becomuna_auth.publish_offering_price(uuid,text,uuid,uuid,uuid,numeric,text,timestamptz),
  becomuna_auth.retire_offering_price(uuid,text,uuid,uuid,uuid,timestamptz),
  becomuna_auth.list_offering_prices(uuid,text,uuid,uuid,integer,uuid)
  TO becomuna_app;
