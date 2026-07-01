-- Multi-restaurant: cada tenant puede tener varios restaurantes.
-- Esta migración convierte tenant_id → restaurant_id en todas las tablas operacionales.
-- Cada tenant existente recibe un restaurante con el mismo nombre y slug.

-- 1. Crear tabla restaurants
CREATE TABLE IF NOT EXISTS "restaurants" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "restaurants_tenant_slug_idx" ON "restaurants" ("tenant_id", "slug");

DO $$ BEGIN
  ALTER TABLE "restaurants" ADD CONSTRAINT "restaurants_tenant_id_tenants_id_fk"
    FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- 2. Crear un restaurante por cada tenant existente (mismo nombre y slug)
INSERT INTO "restaurants" ("tenant_id", "name", "slug", "active")
SELECT t."id", t."name", t."slug", t."active"
FROM "tenants" t
WHERE NOT EXISTS (
  SELECT 1 FROM "restaurants" r WHERE r."tenant_id" = t."id" AND r."slug" = t."slug"
);

-- 3. TABLES: agregar restaurant_id
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='tables' AND column_name='restaurant_id') THEN
    ALTER TABLE "tables" ADD COLUMN "restaurant_id" integer;
  END IF;
END $$;

UPDATE "tables" t
SET "restaurant_id" = r."id"
FROM "restaurants" r
WHERE r."tenant_id" = t."tenant_id"
  AND t."restaurant_id" IS NULL;

ALTER TABLE "tables" ALTER COLUMN "restaurant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "tables" ADD CONSTRAINT "tables_restaurant_id_restaurants_id_fk"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- Eliminar antigua FK y columna tenant_id de tables
ALTER TABLE "tables" DROP CONSTRAINT IF EXISTS "tables_tenant_id_tenants_id_fk";
ALTER TABLE "tables" DROP COLUMN IF EXISTS "tenant_id";

-- 4. CATEGORIES: agregar restaurant_id
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='categories' AND column_name='restaurant_id') THEN
    ALTER TABLE "categories" ADD COLUMN "restaurant_id" integer;
  END IF;
END $$;

UPDATE "categories" c
SET "restaurant_id" = r."id"
FROM "restaurants" r
WHERE r."tenant_id" = c."tenant_id"
  AND c."restaurant_id" IS NULL;

ALTER TABLE "categories" ALTER COLUMN "restaurant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "categories" ADD CONSTRAINT "categories_restaurant_id_restaurants_id_fk"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "categories" DROP CONSTRAINT IF EXISTS "categories_tenant_id_tenants_id_fk";
ALTER TABLE "categories" DROP COLUMN IF EXISTS "tenant_id";

-- 5. PRODUCTS: agregar restaurant_id
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='products' AND column_name='restaurant_id') THEN
    ALTER TABLE "products" ADD COLUMN "restaurant_id" integer;
  END IF;
END $$;

UPDATE "products" p
SET "restaurant_id" = r."id"
FROM "restaurants" r
WHERE r."tenant_id" = p."tenant_id"
  AND p."restaurant_id" IS NULL;

ALTER TABLE "products" ALTER COLUMN "restaurant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "products" ADD CONSTRAINT "products_restaurant_id_restaurants_id_fk"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_tenant_id_tenants_id_fk";
ALTER TABLE "products" DROP COLUMN IF EXISTS "tenant_id";

-- 6. BOTTLE_MEASURES: agregar restaurant_id
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='bottle_measures' AND column_name='restaurant_id') THEN
    ALTER TABLE "bottle_measures" ADD COLUMN "restaurant_id" integer;
  END IF;
END $$;

UPDATE "bottle_measures" bm
SET "restaurant_id" = r."id"
FROM "restaurants" r
WHERE r."tenant_id" = bm."tenant_id"
  AND bm."restaurant_id" IS NULL;

ALTER TABLE "bottle_measures" ALTER COLUMN "restaurant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "bottle_measures" ADD CONSTRAINT "bottle_measures_restaurant_id_restaurants_id_fk"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "bottle_measures" DROP CONSTRAINT IF EXISTS "bottle_measures_tenant_id_tenants_id_fk";
ALTER TABLE "bottle_measures" DROP COLUMN IF EXISTS "tenant_id";

-- 7. ORDERS: agregar restaurant_id
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='orders' AND column_name='restaurant_id') THEN
    ALTER TABLE "orders" ADD COLUMN "restaurant_id" integer;
  END IF;
END $$;

UPDATE "orders" o
SET "restaurant_id" = r."id"
FROM "restaurants" r
WHERE r."tenant_id" = o."tenant_id"
  AND o."restaurant_id" IS NULL;

ALTER TABLE "orders" ALTER COLUMN "restaurant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "orders" ADD CONSTRAINT "orders_restaurant_id_restaurants_id_fk"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_tenant_id_tenants_id_fk";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "tenant_id";

-- 8. WAITERS: agregar restaurant_id
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='waiters' AND column_name='restaurant_id') THEN
    ALTER TABLE "waiters" ADD COLUMN "restaurant_id" integer;
  END IF;
END $$;

UPDATE "waiters" w
SET "restaurant_id" = r."id"
FROM "restaurants" r
WHERE r."tenant_id" = w."tenant_id"
  AND w."restaurant_id" IS NULL;

ALTER TABLE "waiters" ALTER COLUMN "restaurant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "waiters" ADD CONSTRAINT "waiters_restaurant_id_restaurants_id_fk"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DROP INDEX IF EXISTS "waiters_tenant_code_idx";
CREATE UNIQUE INDEX IF NOT EXISTS "waiters_restaurant_code_idx" ON "waiters" ("restaurant_id", "code");

ALTER TABLE "waiters" DROP CONSTRAINT IF EXISTS "waiters_tenant_id_tenants_id_fk";
ALTER TABLE "waiters" DROP COLUMN IF EXISTS "tenant_id";
