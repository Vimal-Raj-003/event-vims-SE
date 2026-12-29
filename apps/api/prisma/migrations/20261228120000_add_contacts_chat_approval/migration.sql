-- AlterEnum: Add PENDING_APPROVAL and REJECTED to EventStatus
ALTER TYPE "EventStatus" ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL';
ALTER TYPE "EventStatus" ADD VALUE IF NOT EXISTS 'REJECTED';

-- AlterTable: events approval audit fields
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "reviewed_by_admin_id" TEXT;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "reviewed_at" TIMESTAMP(3);

-- CreateTable: saved_contacts (persisted visiting card scans & manual contacts)
CREATE TABLE IF NOT EXISTS "saved_contacts" (
    "id" TEXT NOT NULL,
    "attendee_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "designation" TEXT NOT NULL DEFAULT '',
    "company" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "industry" TEXT NOT NULL DEFAULT '',
    "website_url" TEXT,
    "notes" VARCHAR(500),
    "source" TEXT NOT NULL DEFAULT 'ocr',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "saved_contacts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "saved_contacts_attendee_id_event_id_idx" ON "saved_contacts"("attendee_id", "event_id");
CREATE INDEX IF NOT EXISTS "saved_contacts_attendee_id_created_at_idx" ON "saved_contacts"("attendee_id", "created_at");

-- CreateTable: conversations (1:1 event-scoped attendee networking chat)
CREATE TABLE IF NOT EXISTS "conversations" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "participant_a_id" TEXT NOT NULL,
    "participant_b_id" TEXT NOT NULL,
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "conversations_event_id_participant_a_id_participant_b_id_key" ON "conversations"("event_id", "participant_a_id", "participant_b_id");
CREATE INDEX IF NOT EXISTS "conversations_event_id_last_message_at_idx" ON "conversations"("event_id", "last_message_at");
CREATE INDEX IF NOT EXISTS "conversations_participant_a_id_idx" ON "conversations"("participant_a_id");
CREATE INDEX IF NOT EXISTS "conversations_participant_b_id_idx" ON "conversations"("participant_b_id");

-- CreateTable: chat_messages
CREATE TABLE IF NOT EXISTS "chat_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "chat_messages_conversation_id_created_at_idx" ON "chat_messages"("conversation_id", "created_at");
CREATE INDEX IF NOT EXISTS "chat_messages_sender_id_idx" ON "chat_messages"("sender_id");

-- Foreign Keys
DO $$ BEGIN
  ALTER TABLE "saved_contacts" ADD CONSTRAINT "saved_contacts_attendee_id_fkey" FOREIGN KEY ("attendee_id") REFERENCES "attendees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "saved_contacts" ADD CONSTRAINT "saved_contacts_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "conversations" ADD CONSTRAINT "conversations_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "conversations" ADD CONSTRAINT "conversations_participant_a_id_fkey" FOREIGN KEY ("participant_a_id") REFERENCES "attendees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "conversations" ADD CONSTRAINT "conversations_participant_b_id_fkey" FOREIGN KEY ("participant_b_id") REFERENCES "attendees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "attendees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
