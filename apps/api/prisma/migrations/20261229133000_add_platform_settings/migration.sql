CREATE TABLE IF NOT EXISTS "platform_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "platform_name" TEXT NOT NULL DEFAULT 'VIMS Event Networking',
    "support_email" TEXT NOT NULL DEFAULT 'admin@vims-enterprise.com',
    "retention_months" INTEGER NOT NULL DEFAULT 12,
    "allow_organiser_self_signup" BOOLEAN NOT NULL DEFAULT true,
    "card_to_card_qr_enabled" BOOLEAN NOT NULL DEFAULT false,
    "cross_event_networking_enabled" BOOLEAN NOT NULL DEFAULT false,
    "multi_language_enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_admin_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
);
