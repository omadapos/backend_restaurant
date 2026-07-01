-- Ciclo de vida de ítems: pending → sent → voided / comped
-- Los ítems voided y comped se excluyen del total cobrable pero se conservan para reportes.

ALTER TABLE "order_items"
  ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "sent_at" timestamp,
  ADD COLUMN IF NOT EXISTS "sent_by" text,
  ADD COLUMN IF NOT EXISTS "voided_at" timestamp,
  ADD COLUMN IF NOT EXISTS "voided_by" text,
  ADD COLUMN IF NOT EXISTS "void_reason" text,
  ADD COLUMN IF NOT EXISTS "comp_type" text,
  ADD COLUMN IF NOT EXISTS "comped_at" timestamp,
  ADD COLUMN IF NOT EXISTS "comped_by" text,
  ADD COLUMN IF NOT EXISTS "approval_request_id" integer;

-- Ítems existentes en órdenes abiertas quedan pending (default).
-- FK diferida para evitar dependencia circular con approval_requests.
DO $$ BEGIN
  ALTER TABLE "order_items" ADD CONSTRAINT "order_items_approval_request_id_fk"
    FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id")
    ON DELETE SET NULL ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
