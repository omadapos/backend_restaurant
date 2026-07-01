ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "currency_locale" text NOT NULL DEFAULT 'es-CO';

UPDATE "restaurants" SET "currency_locale" = CASE
  WHEN "currency" = 'USD' THEN 'en-US'
  WHEN "currency" = 'MXN' THEN 'es-MX'
  WHEN "currency" = 'EUR' THEN 'es-ES'
  WHEN "currency" = 'ARS' THEN 'es-AR'
  WHEN "currency" = 'BRL' THEN 'pt-BR'
  ELSE 'es-CO'
END;
