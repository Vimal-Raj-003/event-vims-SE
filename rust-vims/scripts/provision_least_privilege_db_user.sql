-- =============================================================================
-- VIMS Events — H-04 Least-Privilege PostgreSQL Runtime Role Provisioning
-- =============================================================================
-- PURPOSE:
--   Creates a dedicated non-superuser runtime role (`vims_app`) for `vims-api`
--   so the Rust backend NEVER connects as the `postgres` superuser.
--
-- IMPORTANT — DO NOT RUN AUTOMATICALLY WITHOUT DBA / OWNER APPROVAL:
--   1. Replace `CHANGE_ME_STRONG_32_CHAR_PASSWORD` with a freshly generated
--      secret (>= 32 random characters).
--   2. Run this script as a PostgreSQL superuser / schema owner during a
--      controlled maintenance window:
--        psql -h <DB_HOST> -p <DB_PORT> -U postgres -d event_vims_se \
--             -v ON_ERROR_STOP=1 -f provision_least_privilege_db_user.sql
--   3. Update `DATABASE_URL` in your production secret manager to:
--        postgresql://vims_app:<PASSWORD>@<DB_HOST>:<DB_PORT>/event_vims_se?sslmode=require
--      (Use `sslmode=verify-full&sslrootcert=/path/to/ca.crt` where a CA bundle is available.)
--   4. Restart `vims-api` and verify health + login + event queries.
-- =============================================================================

BEGIN;

-- 1. Create dedicated least-privilege runtime role (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vims_app') THEN
        CREATE ROLE vims_app WITH
            LOGIN
            PASSWORD 'CHANGE_ME_STRONG_32_CHAR_PASSWORD'
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOREPLICATION
            CONNECTION LIMIT 50;
    ELSE
        ALTER ROLE vims_app WITH
            LOGIN
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOREPLICATION
            CONNECTION LIMIT 50;
    END IF;
END
$$;

-- 2. Ensure runtime-queried `login_activity` table & index exist under the DBA/migration owner
--    (vims_app intentionally has NO CREATE privilege on schema `public`.)
CREATE TABLE IF NOT EXISTS public.login_activity (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    full_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    mobile TEXT NOT NULL DEFAULT '',
    portal TEXT NOT NULL,
    action TEXT NOT NULL,
    event_slug TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_activity_created_at
    ON public.login_activity (created_at DESC);

-- 3. Harden schema privileges (allow USAGE only, explicitly block CREATE/DDL)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON DATABASE event_vims_se FROM vims_app;
REVOKE ALL ON SCHEMA public FROM vims_app;

GRANT CONNECT ON DATABASE event_vims_se TO vims_app;
GRANT USAGE ON SCHEMA public TO vims_app;

-- 4. Grant ONLY DML permissions (SELECT, INSERT, UPDATE, DELETE) on the 27 runtime tables.
--    Note: `_prisma_migrations` is intentionally EXCLUDED so the runtime app cannot tamper
--    with migration history or execute DDL.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.activities,
    public.announcements,
    public.attendees,
    public.audit_logs,
    public.chat_messages,
    public.connection_notes,
    public.connection_requests,
    public.conversations,
    public.data_deletion_requests,
    public.event_field_config,
    public.event_rules,
    public.events,
    public.login_activity,
    public.match_scores,
    public.notifications,
    public.organiser_applications,
    public.organiser_settings,
    public.organisers,
    public.otp_verifications,
    public.platform_settings,
    public.profile_views,
    public.push_subscriptions,
    public.refresh_tokens,
    public.saved_contacts,
    public.super_admins,
    public.support_tickets,
    public.users
TO vims_app;

-- 5. Grant sequence USAGE/SELECT (currently none; future-proofs serial/identity columns)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vims_app;

-- 6. Ensure future tables/sequences created by migrations under the current owner inherit DML
--    without granting TRUNCATE, TRIGGER, REFERENCES, or DDL ownership.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vims_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO vims_app;

COMMIT;

-- =============================================================================
-- POST-PROVISIONING VERIFICATION QUERIES (run after COMMIT)
-- =============================================================================
-- 1. Confirm role flags are all `f` (false):
--    SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
--    FROM pg_roles WHERE rolname = 'vims_app';
--
-- 2. Confirm vims_app CANNOT create tables or modify `_prisma_migrations`:
--    SELECT has_schema_privilege('vims_app', 'public', 'CREATE') AS can_create_in_public,
--           has_table_privilege('vims_app', 'public._prisma_migrations', 'INSERT') AS can_write_migrations,
--           has_table_privilege('vims_app', 'public.events', 'SELECT') AS can_read_events;
--    Expected: can_create_in_public = f, can_write_migrations = f, can_read_events = t.
