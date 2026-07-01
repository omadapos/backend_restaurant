-- Migración: agregar categorías y productos del backup a Billares (restaurant_id = 3)
-- Fuente: bar-pos-db-20260502-151535.dump
-- Fecha: 2026-05-06

BEGIN;

-- ============================================================
-- 1. CREAR NUEVAS CATEGORÍAS (las que no existen en Billares)
-- ============================================================

INSERT INTO categories (restaurant_id, name, color, icon, sort_order, is_bottle_category, active) VALUES
  (3, 'Ron',         '#7c3aed', '🥃', 10, true,  true),
  (3, 'Aguardiente', '#16a34a', '🍹', 11, true,  true),
  (3, 'Whiskey',     '#dc2626', '🥃', 12, true,  true),
  (3, 'Tequila',     '#7c3aed', '🍹', 13, true,  true),
  (3, 'Cognac',      '#7c3aed', '🍹', 14, true,  true),
  (3, 'Gin',         '#0891b2', '🍹', 15, true,  true),
  (3, 'Vino',        '#9333ea', '🍷', 16, false, true),
  (3, 'Speciales',   '#64748b', '🌟', 17, true,  true),
  (3, 'Comida',      '#16a34a', '🍽️', 18, false, true),
  (3, 'Sodas',       '#0891b2', '🥤', 19, false, true),
  (3, 'Mecato',      '#dc2626', '🍿', 20, false, true);

-- ============================================================
-- 2. PRODUCTOS PARA CATEGORÍAS EXISTENTES (solo los que faltan)
-- ============================================================

-- Cervezas (id: 7) — faltan: Beer, Michelada
INSERT INTO products (restaurant_id, category_id, name, price, active) VALUES
  (3, 7, 'Beer',      6, true),
  (3, 7, 'Michelada', 7, true);

-- Cócteles (id: 8) — faltan todos excepto Mojito, Piña Colada, Margarita
INSERT INTO products (restaurant_id, category_id, name, price, active) VALUES
  (3, 8, 'Baileys',        12, true),
  (3, 8, 'Blue Hawaiians', 10, true),
  (3, 8, 'Cosmopolitan',   12, true),
  (3, 8, 'Espreso Martini',12, true),
  (3, 8, 'Jagermeister',   10, true),
  (3, 8, 'Long Island',    12, true),
  (3, 8, 'Margarita Añeja',14, true),
  (3, 8, 'Margarita R',    12, true),
  (3, 8, 'Mongolian',      12, true),
  (3, 8, 'Orgasmo',        12, true),
  (3, 8, 'Sambuca',         8, true),
  (3, 8, 'Sangria',        10, true),
  (3, 8, 'Sex On The Beach',10, true),
  (3, 8, 'Teta Resbalosa', 10, true);

-- ============================================================
-- 3. PRODUCTOS PARA LAS NUEVAS CATEGORÍAS
--    (usando subqueries para obtener los IDs recién insertados)
-- ============================================================

-- RON
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Capitán Morgan',       0),
    ('Ron 8 Viejo de Caldas',0),
    ('Ron Medellín 12',      0),
    ('Ron Medellín 8',       0),
    ('Ron Medellín',         0),
    ('Ron Viejo de Caldas',  0)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Ron';

-- AGUARDIENTE
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Aguardiente Amarillo', 0),
    ('Aguardiente Tapa Azul',0),
    ('Aguardiente Tapa Roja',0),
    ('Aguardiente Tapa Verde',0)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Aguardiente';

-- WHISKEY
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Amaretto',      0),
    ('Black Label',   0),
    ('Blue Label',    0),
    ('Buchanan''s',   0),
    ('Buchanan''s 18',0),
    ('Chivas',        0),
    ('Chivas 18',     0),
    ('Crown Royal',   0),
    ('Fire Ball',     0),
    ('Gold Label',    0),
    ('Jack Daniel''s',0),
    ('Old Parr',      0),
    ('Old Parr 18',   0),
    ('Red Label',     0)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Whiskey';

-- TEQUILA
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('1800',              0),
    ('1942',              0),
    ('Casa Amigos',       0),
    ('Clase Azul',        0),
    ('Don Julio 70',      0),
    ('Don Julio Añejo',   0),
    ('Don Julio Reposado',0),
    ('Jose Cuervo',       0),
    ('Patron Añejo',      0),
    ('Patron Reposado',   0),
    ('Tequila José Cuervo',0)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Tequila';

-- COGNAC
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Grand Marnier', 0),
    ('Hennessy',      0),
    ('Hennessy VSOP', 0),
    ('Remix VSOP',    0),
    ('Remix XO',      0)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Cognac';

-- GIN
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Bombay',    0),
    ('Hendricks', 0),
    ('Tangueray', 0)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Gin';

-- VINO
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Vino Blanco', 9),
    ('Vino Rojo',   9),
    ('Vino Rosado', 9)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Vino';

-- SPECIALES (botellas especiales)
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Casa Amigos Blanco', 0),
    ('Patron Silver',      0),
    ('Real Zepeda',        0)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Speciales';

-- COMIDA
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Adición',           4),
    ('Almojábana',        3),
    ('Arepa',             3),
    ('Butifarra',        12),
    ('Buñuelo',           3),
    ('Camarones al Ajillo',18),
    ('Carne Asada',      20),
    ('Chicharrón',        9),
    ('Chicken Fingers',  14),
    ('Chicken Wings',    14),
    ('Criollas',          6),
    ('Empanada',          4),
    ('Hamburguesa',      15),
    ('Pandequeso',        3),
    ('Papa',              6),
    ('Pastel de Pollo',   4),
    ('Picada',           35),
    ('Picada Grande',    45),
    ('Picada Pequeña',   15),
    ('Pollo a la Plancha',15),
    ('Salchichón',        5),
    ('Salchipapas',      14),
    ('Torta de Carne',    8),
    ('Tostones Mixtos',  20)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Comida';

-- SODAS (excluyendo Agua Natural que ya existe en Billares)
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Agua con Limón',     3),
    ('Agua Pequeña',       1),
    ('Aromática',          2),
    ('Bretana',            4),
    ('Bretana Michelada',  5),
    ('Café',               2),
    ('Café con Leche',     3),
    ('Clamato',            2),
    ('Clamato Michelada',  3),
    ('Cranberry',          3),
    ('Gatorade',           3),
    ('Malta',              4),
    ('Perrier',            4),
    ('Perrier Michelada',  5),
    ('Piña',               2),
    ('Red Bull',           5),
    ('Sodas',              3)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Sodas';

-- MECATO
INSERT INTO products (restaurant_id, category_id, name, price, active)
SELECT 3, c.id, p.name, p.price, true
FROM categories c,
  (VALUES
    ('Chicles', 3),
    ('Maní',    3),
    ('Papitas', 3)
  ) AS p(name, price)
WHERE c.restaurant_id = 3 AND c.name = 'Mecato';

COMMIT;
