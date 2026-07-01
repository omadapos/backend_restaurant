ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "telegram_enabled" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "telegram_bot_token" text,
  ADD COLUMN IF NOT EXISTS "telegram_chat_id" text,
  ADD COLUMN IF NOT EXISTS "telegram_notify_void_item" boolean NOT NULL DEFAULT true;
