-- Idempotente: añade notes a orders si no existe (PostgreSQL)
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "notes" text;
