-- Estación de impresión por categoría: bar | kitchen | none
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "print_station" text NOT NULL DEFAULT 'bar';
