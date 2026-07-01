-- Terminales POS: cada instalación del Electron tiene un appKey único.
-- El mesero solo ingresa su PIN; la app envía el appKey y el backend
-- resuelve el restaurante sin exponer tenantSlug ni restaurantSlug.

CREATE TABLE IF NOT EXISTS "pos_terminals" (
  "id" serial PRIMARY KEY NOT NULL,
  "restaurant_id" integer NOT NULL,
  "name" text NOT NULL,
  "app_key" text NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "pos_terminals_app_key_unique" ON "pos_terminals" ("app_key");

DO $$ BEGIN
  ALTER TABLE "pos_terminals" ADD CONSTRAINT "pos_terminals_restaurant_id_restaurants_id_fk"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- Insertar un terminal demo por cada restaurante existente
INSERT INTO "pos_terminals" ("restaurant_id", "name", "app_key", "active")
SELECT
  r."id",
  'Terminal Principal',
  gen_random_uuid()::text,
  true
FROM "restaurants" r
WHERE NOT EXISTS (
  SELECT 1 FROM "pos_terminals" pt WHERE pt."restaurant_id" = r."id"
);
