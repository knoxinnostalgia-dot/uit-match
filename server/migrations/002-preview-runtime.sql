-- Use only on a fresh, isolated preview database, as the migration owner.
-- A NOLOGIN role becomes usable only after the owner sets its password out of band.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'uit_match_preview' THEN
    RAISE EXCEPTION 'Wrong database';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='uit_preview_runtime') THEN
    CREATE ROLE uit_preview_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='uit_preview_runtime' AND
    (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit OR
     EXISTS (SELECT FROM pg_auth_members WHERE member=pg_roles.oid))) THEN
    RAISE EXCEPTION 'Unexpected preview role permissions';
  END IF;
END $$;

SET LOCAL search_path TO uit_preview, pg_catalog;
CREATE TABLE IF NOT EXISTS preview_identity (singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton), version integer NOT NULL);
INSERT INTO preview_identity VALUES(true,1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS burst_limits (bucket TEXT PRIMARY KEY, expires_at BIGINT NOT NULL, hits INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS burst_expiry ON burst_limits(expires_at);
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['users','email_challenges'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fixture_only' AND conrelid=name::regclass) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT fixture_only CHECK (email ~ ''^[a-z0-9._+-]+@campus[.]invalid$'')', name);
    END IF;
  END LOOP;
END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA uit_preview FROM PUBLIC;
GRANT USAGE ON SCHEMA uit_preview TO uit_preview_runtime;
GRANT SELECT ON preview_identity TO uit_preview_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON users, profiles, sessions, app_usage, burst_limits, email_challenges,
 delivery_limits, swipes, matches, messages, blocks, reports, availability, date_plans, private_photos, daily_fate TO uit_preview_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA uit_preview TO uit_preview_runtime;
COMMIT;
