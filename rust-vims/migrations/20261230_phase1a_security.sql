-- Phase 1A Security Hardening — Additive & Idempotent Migration
-- Safe to run multiple times; never drops columns or deletes existing records.

ALTER TABLE otp_verifications
    ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
