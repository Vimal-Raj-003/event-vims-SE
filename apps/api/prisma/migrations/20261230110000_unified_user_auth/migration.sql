-- Additive, non-destructive migration for Unified VIMS Identity & Capability-Based RBAC

DO $$ BEGIN
  CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'BLOCKED', 'SUSPENDED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "DefaultPortal" AS ENUM ('ATTENDEE', 'ORGANISER', 'ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "users" (
  "id" TEXT NOT NULL,
  "full_name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "mobile" TEXT,
  "mobile_normalized" TEXT,
  "admin_login_id" TEXT,
  "password_hash" TEXT,
  "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
  "blocked_reason" TEXT,
  "email_verified_at" TIMESTAMP(3),
  "can_attend" BOOLEAN NOT NULL DEFAULT true,
  "can_organise" BOOLEAN NOT NULL DEFAULT false,
  "is_admin" BOOLEAN NOT NULL DEFAULT false,
  "default_portal" "DefaultPortal" NOT NULL DEFAULT 'ATTENDEE',
  "organiser_id" TEXT,
  "super_admin_id" TEXT,
  "last_login_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key" ON "users"("email");
CREATE UNIQUE INDEX IF NOT EXISTS "users_mobile_normalized_key" ON "users"("mobile_normalized") WHERE "mobile_normalized" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "users_admin_login_id_key" ON "users"("admin_login_id") WHERE "admin_login_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "users_organiser_id_key" ON "users"("organiser_id") WHERE "organiser_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "users_super_admin_id_key" ON "users"("super_admin_id") WHERE "super_admin_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "users_status_idx" ON "users"("status");
CREATE INDEX IF NOT EXISTS "users_can_organise_idx" ON "users"("can_organise");
CREATE INDEX IF NOT EXISTS "users_is_admin_idx" ON "users"("is_admin");

CREATE TABLE IF NOT EXISTS "organiser_applications" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "organisation" TEXT NOT NULL,
  "contact_email" TEXT NOT NULL,
  "contact_mobile" TEXT NOT NULL,
  "website_url" TEXT,
  "description" VARCHAR(1000),
  "status" "ApplicationStatus" NOT NULL DEFAULT 'PENDING',
  "rejection_reason" TEXT,
  "reviewed_by_user_id" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "organiser_applications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "organiser_applications_user_id_idx" ON "organiser_applications"("user_id");
CREATE INDEX IF NOT EXISTS "organiser_applications_status_idx" ON "organiser_applications"("status");

-- Additive nullable columns on existing tables
ALTER TABLE "super_admins" ADD COLUMN IF NOT EXISTS "admin_login_id" TEXT;
ALTER TABLE "super_admins" ADD COLUMN IF NOT EXISTS "user_id" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "super_admins_admin_login_id_key" ON "super_admins"("admin_login_id") WHERE "admin_login_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "super_admins_user_id_key" ON "super_admins"("user_id") WHERE "user_id" IS NOT NULL;

ALTER TABLE "organisers" ADD COLUMN IF NOT EXISTS "user_id" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "organisers_user_id_key" ON "organisers"("user_id") WHERE "user_id" IS NOT NULL;

ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "owner_user_id" TEXT;
CREATE INDEX IF NOT EXISTS "events_owner_user_id_idx" ON "events"("owner_user_id");

ALTER TABLE "attendees" ADD COLUMN IF NOT EXISTS "user_id" TEXT;
CREATE INDEX IF NOT EXISTS "attendees_user_id_idx" ON "attendees"("user_id");

ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "actor_user_id" TEXT;
CREATE INDEX IF NOT EXISTS "audit_logs_actor_user_id_idx" ON "audit_logs"("actor_user_id");

-- Foreign key constraints (added safely if not present)
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_organiser_id_fkey"
    FOREIGN KEY ("organiser_id") REFERENCES "organisers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_super_admin_id_fkey"
    FOREIGN KEY ("super_admin_id") REFERENCES "super_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "organiser_applications" ADD CONSTRAINT "organiser_applications_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "events" ADD CONSTRAINT "events_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "attendees" ADD CONSTRAINT "attendees_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
