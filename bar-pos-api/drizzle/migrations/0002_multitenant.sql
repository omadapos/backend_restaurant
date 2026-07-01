-- Multitenant: tenants + tenant_id en tablas de negocio.
-- Datos existentes → tenant slug "principal". Restaurante "La Casona" → slug "la-casona".

CREATE TABLE IF NOT EXISTS "tenants" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "tenants_slug_unique" ON "tenants" ("slug");

INSERT INTO "tenants" ("name", "slug", "active")
SELECT 'Bar Principal', 'principal', true
WHERE NOT EXISTS (SELECT 1 FROM "tenants" WHERE "slug" = 'principal');

INSERT INTO "tenants" ("name", "slug", "active")
SELECT 'La Casona', 'la-casona', true
WHERE NOT EXISTS (SELECT 1 FROM "tenants" WHERE "slug" = 'la-casona');

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tables' AND column_name = 'tenant_id') THEN
    ALTER TABLE "tables" ADD COLUMN "tenant_id" integer;
  END IF;
END $$;

UPDATE "tables" SET "tenant_id" = (SELECT "id" FROM "tenants" WHERE "slug" = 'principal' LIMIT 1) WHERE "tenant_id" IS NULL;

ALTER TABLE "tables" ALTER COLUMN "tenant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "tables" ADD CONSTRAINT "tables_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'categories' AND column_name = 'tenant_id') THEN
    ALTER TABLE "categories" ADD COLUMN "tenant_id" integer;
  END IF;
END $$;

UPDATE "categories" SET "tenant_id" = (SELECT "id" FROM "tenants" WHERE "slug" = 'principal' LIMIT 1) WHERE "tenant_id" IS NULL;

ALTER TABLE "categories" ALTER COLUMN "tenant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "categories" ADD CONSTRAINT "categories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'tenant_id') THEN
    ALTER TABLE "products" ADD COLUMN "tenant_id" integer;
  END IF;
END $$;

UPDATE "products" p SET "tenant_id" = c."tenant_id" FROM "categories" c WHERE p."category_id" = c."id" AND p."tenant_id" IS NULL;
UPDATE "products" SET "tenant_id" = (SELECT "id" FROM "tenants" WHERE "slug" = 'principal' LIMIT 1) WHERE "tenant_id" IS NULL;

ALTER TABLE "products" ALTER COLUMN "tenant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "products" ADD CONSTRAINT "products_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bottle_measures' AND column_name = 'tenant_id') THEN
    ALTER TABLE "bottle_measures" ADD COLUMN "tenant_id" integer;
  END IF;
END $$;

UPDATE "bottle_measures" bm SET "tenant_id" = p."tenant_id" FROM "products" p WHERE bm."product_id" = p."id" AND bm."tenant_id" IS NULL;
UPDATE "bottle_measures" SET "tenant_id" = (SELECT "id" FROM "tenants" WHERE "slug" = 'principal' LIMIT 1) WHERE "tenant_id" IS NULL;

ALTER TABLE "bottle_measures" ALTER COLUMN "tenant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "bottle_measures" ADD CONSTRAINT "bottle_measures_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'tenant_id') THEN
    ALTER TABLE "orders" ADD COLUMN "tenant_id" integer;
  END IF;
END $$;

UPDATE "orders" o SET "tenant_id" = COALESCE(
  (SELECT t."tenant_id" FROM "tables" t WHERE t."id" = o."table_id" LIMIT 1),
  (SELECT "id" FROM "tenants" WHERE "slug" = 'principal' LIMIT 1)
) WHERE o."tenant_id" IS NULL;

ALTER TABLE "orders" ALTER COLUMN "tenant_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "orders" ADD CONSTRAINT "orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'tenant_id') THEN
      ALTER TABLE "users" ADD COLUMN "tenant_id" integer;
    END IF;
    UPDATE "users" SET "tenant_id" = (SELECT "id" FROM "tenants" WHERE "slug" = 'principal' LIMIT 1) WHERE "tenant_id" IS NULL;
    ALTER TABLE "users" ALTER COLUMN "tenant_id" SET NOT NULL;
    ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_username_unique";
    ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_username_key";
    CREATE UNIQUE INDEX IF NOT EXISTS "users_tenant_username_idx" ON "users" ("tenant_id", "username");
    BEGIN
      ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null;
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'waiters') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'waiters' AND column_name = 'tenant_id') THEN
      ALTER TABLE "waiters" ADD COLUMN "tenant_id" integer;
    END IF;
    UPDATE "waiters" SET "tenant_id" = (SELECT "id" FROM "tenants" WHERE "slug" = 'principal' LIMIT 1) WHERE "tenant_id" IS NULL;
    ALTER TABLE "waiters" ALTER COLUMN "tenant_id" SET NOT NULL;
    ALTER TABLE "waiters" DROP CONSTRAINT IF EXISTS "waiters_code_unique";
    ALTER TABLE "waiters" DROP CONSTRAINT IF EXISTS "waiters_code_key";
    DROP INDEX IF EXISTS "waiters_code_unique";
    CREATE UNIQUE INDEX IF NOT EXISTS "waiters_tenant_code_idx" ON "waiters" ("tenant_id", "code");
    BEGIN
      ALTER TABLE "waiters" ADD CONSTRAINT "waiters_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null;
    END;
  END IF;
END $$;
