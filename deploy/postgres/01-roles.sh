#!/bin/sh
# Runs once, when the production data volume is created (docker-entrypoint-initdb.d).
# Decision Q52 and M1.12: the application never connects as a superuser.
#   stylist          LOGIN, owner of database stylist, NOSUPERUSER NOBYPASSRLS (API, worker, migrations)
#   stylist_app      NOLOGIN, the RLS role the API switches to per shop (needs ADMIN to be granted)
#   stylist_grafana  NOLOGIN, SELECT on schema reporting; stylist_grafana_login is its login
set -eu
: "${APP_DB_PASSWORD:?}" "${GRAFANA_DB_PASSWORD:?}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v app_pw="$APP_DB_PASSWORD" -v grafana_pw="$GRAFANA_DB_PASSWORD" <<'SQL'
CREATE ROLE stylist LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_pw';
CREATE DATABASE stylist OWNER stylist;
REVOKE ALL ON DATABASE stylist FROM PUBLIC;
CREATE ROLE stylist_app NOLOGIN NOBYPASSRLS;
GRANT stylist_app TO stylist WITH ADMIN OPTION;
CREATE ROLE stylist_grafana NOLOGIN;
GRANT stylist_grafana TO stylist WITH ADMIN OPTION;
CREATE ROLE stylist_grafana_login LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'grafana_pw' IN ROLE stylist_grafana;
GRANT CONNECT ON DATABASE stylist TO stylist_grafana;
SQL
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname stylist <<'SQL'
ALTER SCHEMA public OWNER TO stylist;
SQL
