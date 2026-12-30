-- OPTIONAL. Migration owner only, on a separate NEW project after 001 and 002.
-- Never run against an existing synthetic preview or an unrelated database.
BEGIN;
SET LOCAL search_path TO pg_catalog, uit_preview;
LOCK TABLE uit_preview.preview_identity, uit_preview.users, uit_preview.email_challenges,
  uit_preview.app_usage, uit_preview.delivery_limits, uit_preview.burst_limits IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF current_database() <> 'uit_match_preview'
     OR NOT EXISTS (SELECT FROM preview_identity WHERE singleton AND version=1)
     OR EXISTS (SELECT FROM users) OR EXISTS (SELECT FROM email_challenges)
     OR EXISTS (SELECT FROM app_usage) OR EXISTS (SELECT FROM delivery_limits)
     OR EXISTS (SELECT FROM burst_limits) THEN
    RAISE EXCEPTION 'A fresh isolated preview database is required';
  END IF;
END $$;
ALTER TABLE uit_preview.users ADD CONSTRAINT owner_test_only CHECK (email ~ '^mail-[0-9a-f]{48}@campus[.]invalid$');
ALTER TABLE uit_preview.email_challenges ADD CONSTRAINT owner_test_only CHECK (email ~ '^mail-[0-9a-f]{48}@campus[.]invalid$');
CREATE UNIQUE INDEX one_test_account ON uit_preview.users ((true));
UPDATE uit_preview.preview_identity SET version=2 WHERE singleton;
COMMIT;
