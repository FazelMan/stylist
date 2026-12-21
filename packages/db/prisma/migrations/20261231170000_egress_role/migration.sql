-- ADR 0075: the egress service connects as its own role. It reads the proxy list and DNS sets
-- and writes only health, heartbeat and switches; no other table. NOLOGIN here: the operator
-- gives it a password once (deploy/shared-host/README.md, «egress»):
--   ALTER ROLE stylist_egress LOGIN PASSWORD '…';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stylist_egress') THEN
    CREATE ROLE stylist_egress NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO stylist_egress;
GRANT SELECT ON "egress_proxies", "egress_dns_sets" TO stylist_egress;
GRANT SELECT, INSERT, UPDATE ON "egress_runtime", "egress_health" TO stylist_egress;
