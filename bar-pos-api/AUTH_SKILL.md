---
name: helioystems-auth
description: Spec canónica de autenticación, sesiones y roles para apps Helioystems (NovaPOS, OmadaPOS, Bar POS, futuros). Usar cada vez que arranques un proyecto nuevo con login o refactorices auth en uno existente. Stack: Fastify + Drizzle + PostgreSQL (backend), React/Next.js/Electron (frontend).
---

# Helioystems — Auth & Identity Skill

> Cumplir esta spec garantiza que toda app Helioystems se comporte igual y que los bugs históricos (`branchId=0`, login PIN sin JWT, contratos de payload inconsistentes) no vuelvan.

---

## 1. Cuándo aplicar este skill

**SÍ aplica:**
- Arrancar un proyecto nuevo con login/sesión
- Refactorizar auth en una app Helioystems existente
- Agregar un tipo de login nuevo (PIN, magic link, OAuth) a una app
- Diseñar las tablas de usuarios/roles para un nuevo POS o dashboard

**NO aplica:**
- SSO entre plataformas (no soportado por diseño actual; si lo necesitas, eleva la spec antes)
- Permisos finos por recurso/ABAC (este skill es solo roles; si necesitas `invoice.create`, eleva la spec)

---

## 2. Decisiones arquitectónicas no negociables

1. **No hay servicio central de auth.** Cada app maneja su propia DB de usuarios. La consistencia es a nivel de código (paquetes compartidos), no de infraestructura.
2. **Identidad vs Membresía están separadas.** `users` guarda la persona; `memberships` guarda *"este user pertenece a este tenant/branch con este role"*. Un user puede tener N memberships.
3. **JWT corto + Refresh rotativo.** Access token 15 min en memoria; refresh token 30 días en httpOnly cookie (web) o `safeStorage` (Electron). Cada refresh **rota** el refresh token.
4. **Roles como datos, jerarquía como config.** Nunca `if (role === 'admin')`. Siempre `hasRole(user, 'manager')` que respeta la jerarquía declarada por la app.
5. **`branchId` es `string | null`, NUNCA `0`.** `null` = acceso a todas las branches del tenant. Cualquier payload con `branchId: 0` está roto.
6. **PIN devuelve JWT completo.** Login por PIN tiene el **mismo contrato de respuesta** que login por email/password. No existe "PIN devuelve solo flag de éxito".
7. **Validación con Zod compartida.** Todos los payloads (login, refresh, PIN, change-password) tienen un único schema Zod exportado por `@helioystems/auth-core`. Backend y frontend importan el mismo.
8. **Multi-tenant siempre.** Aunque la app sea single-tenant al inicio, el schema y el JWT incluyen `tenantId`. Migrar después es costoso.

---

## 3. Paquetes (monorepo pnpm workspaces o turborepo)

```
packages/
├── auth-core/        Schema Drizzle, tipos, jerarquía de roles, JWT helpers, Zod schemas
├── auth-fastify/     Plugin Fastify: authenticate, requireRole, requireTenant, requireBranch
├── auth-react/       Hooks: useAuth, <Can>, <RequireRole>, <AuthProvider>
└── auth-electron/    Wrapper para safeStorage + IPC al main process
```

Cada app instala los que necesita:

```jsonc
// novapos-api/package.json
"dependencies": {
  "@helioystems/auth-core": "workspace:*",
  "@helioystems/auth-fastify": "workspace:*"
}

// novapos-dashboard/package.json
"dependencies": {
  "@helioystems/auth-core": "workspace:*",
  "@helioystems/auth-react": "workspace:*"
}

// omadapos-electron/package.json
"dependencies": {
  "@helioystems/auth-core": "workspace:*",
  "@helioystems/auth-react": "workspace:*",
  "@helioystems/auth-electron": "workspace:*"
}
```

---

## 4. Drizzle schema canónico

Copiar **literal** en cada app. Si una columna no aplica, dejarla; nunca quitar columnas del core.

```typescript
// packages/auth-core/src/schema.ts
import { pgTable, text, uuid, boolean, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

// La persona
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),  // null si solo usa PIN
  pinHash: text('pin_hash'),            // null si solo usa password
  name: text('name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  emailVerifiedAt: timestamp('email_verified_at'),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// La empresa cliente
export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  plan: text('plan').notNull().default('basic'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// Sucursales del tenant
export const branches = pgTable('branches', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  code: text('code').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ({
  tenantCodeUnique: uniqueIndex('branches_tenant_code_unique').on(t.tenantId, t.code),
}));

// Un user pertenece a un tenant con un role; opcionalmente acotado a una branch
export const memberships = pgTable('memberships', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }),  // null = todas las branches
  role: text('role').notNull(),  // slug; validado contra hierarchy en runtime
  isActive: boolean('is_active').notNull().default(true),
  invitedAt: timestamp('invited_at').notNull().defaultNow(),
  acceptedAt: timestamp('accepted_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ({
  // Un user solo puede tener UNA membership por (tenant, branch)
  userTenantBranchUnique: uniqueIndex('memberships_user_tenant_branch_unique')
    .on(t.userId, t.tenantId, t.branchId),
}));

// Un refresh token activo
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  membershipId: uuid('membership_id').notNull().references(() => memberships.id, { onDelete: 'cascade' }),
  refreshTokenHash: text('refresh_token_hash').notNull(),
  device: text('device'),       // 'web' | 'electron-pos' | 'mobile' | string libre
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at').notNull().defaultNow(),
});

// Para rate limit y auditoría
export const loginAttempts = pgTable('login_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  identifier: text('identifier').notNull(),  // email o userId (para PIN)
  ipAddress: text('ip_address'),
  success: boolean('success').notNull(),
  reason: text('reason'),  // 'wrong_password' | 'user_inactive' | 'rate_limited' | 'ok'
  attemptedAt: timestamp('attempted_at').notNull().defaultNow(),
});
```

---

## 5. Contrato JWT (canónico, jamás modificar claims sin migración)

```typescript
// packages/auth-core/src/jwt.ts
export type AccessTokenClaims = {
  sub: string;        // users.id
  tid: string;        // tenants.id (de la membership activa)
  bid: string | null; // branches.id, null = tenant-wide
  mid: string;        // memberships.id
  role: string;       // memberships.role (slug)
  email: string;      // users.email (solo UX, NUNCA confíes para authz)
  iat: number;
  exp: number;        // iat + 15min
};

export type RefreshTokenClaims = {
  sub: string;  // users.id
  sid: string;  // sessions.id
  iat: number;
  exp: number;  // iat + 30 días
};
```

**Regla de oro:** si tu API recibe un JWT con `bid: 0`, `bid: ""` o `bid` ausente, lo rechaza con 401. `bid` solo puede ser un UUID válido o `null` literal.

---

## 6. Jerarquía de roles (cada app define la suya)

```typescript
// packages/auth-core/src/roles.ts
export type RoleConfig = {
  level: number;
  inherits: string[];
  label: string;
};

export type RoleHierarchy = Record<string, RoleConfig>;

// Engine compartido — usar siempre, nunca comparar role === '...'
export function hasRole(
  userRole: string,
  requiredRole: string,
  hierarchy: RoleHierarchy
): boolean {
  const userLevel = hierarchy[userRole]?.level ?? -1;
  const requiredLevel = hierarchy[requiredRole]?.level ?? Infinity;
  return userLevel >= requiredLevel;
}

export function isValidRole(role: string, hierarchy: RoleHierarchy): boolean {
  return role in hierarchy;
}
```

Ejemplos de jerarquía por app:

```typescript
// NovaPOS (supermercado)
export const novaposRoles: RoleHierarchy = {
  super_admin: { level: 100, inherits: ['owner'],       label: 'Super Admin' },
  owner:       { level: 80,  inherits: ['store_admin'], label: 'Propietario' },
  store_admin: { level: 60,  inherits: ['manager'],     label: 'Admin de tienda' },
  manager:     { level: 40,  inherits: ['supervisor'],  label: 'Gerente' },
  supervisor:  { level: 20,  inherits: ['cashier'],     label: 'Supervisor' },
  cashier:     { level: 0,   inherits: [],              label: 'Cajero' },
};

// Bar POS
export const barposRoles: RoleHierarchy = {
  super_admin: { level: 100, inherits: ['owner'],    label: 'Super Admin' },
  owner:       { level: 80,  inherits: ['manager'],  label: 'Dueño' },
  manager:     { level: 60,  inherits: ['bartender'],label: 'Gerente' },
  bartender:   { level: 40,  inherits: ['waiter'],   label: 'Bartender' },
  waiter:      { level: 20,  inherits: [],           label: 'Mesero' },
};
```

---

## 7. Schemas Zod (compartidos backend ↔ frontend)

```typescript
// packages/auth-core/src/schemas.ts
import { z } from 'zod';

export const loginEmailSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  tenantSlug: z.string().min(1),  // qué tenant quiere entrar
});

export const loginPinSchema = z.object({
  pin: z.string().regex(/^\d{4,8}$/),
  tenantSlug: z.string().min(1),
  branchCode: z.string().min(1),  // terminal sabe a qué branch pertenece
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(20),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8),
  newPassword: z.string().min(8).max(128),
});

// Respuesta canónica (TODOS los logins devuelven esto, NO importa el método)
export const authResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    name: z.string(),
  }),
  membership: z.object({
    id: z.string().uuid(),
    tenantId: z.string().uuid(),
    branchId: z.string().uuid().nullable(),
    role: z.string(),
  }),
});

export type AuthResponse = z.infer<typeof authResponseSchema>;
```

---

## 8. Flujos de autenticación

### 8.1 Email + Password

```
POST /auth/login
Body: { email, password, tenantSlug }
1. Buscar user por email; si !user → 401 'invalid_credentials' (mismo mensaje que password mal)
2. argon2.verify(passwordHash, password); si false → 401 'invalid_credentials'
3. Si !user.isActive → 401 'user_inactive'
4. Buscar membership activa del user en ese tenantSlug; si !membership → 403 'no_membership'
5. Crear session row con refreshTokenHash
6. Firmar AccessToken (15m) + RefreshToken (30d)
7. Responder AuthResponse
```

### 8.2 PIN (terminal POS en Electron)

```
POST /auth/pin
Body: { pin, tenantSlug, branchCode }
1. Buscar branch por (tenantSlug, branchCode); si !branch → 401
2. Buscar memberships de esa branch con pinHash; iterar argon2.verify hasta encontrar
3. Si no match → 401 'invalid_pin'
4. Crear session con device='electron-pos'
5. Responder AuthResponse  ← MISMO CONTRATO QUE EMAIL LOGIN
```

> ⚠️ **Bug histórico evitado:** OmadaPOS antes devolvía solo `{ success: true, userId }`. Está prohibido. PIN devuelve `AuthResponse` completa.

### 8.3 Refresh

```
POST /auth/refresh
Cookie/Body: refreshToken
1. Verificar firma JWT del refreshToken
2. Buscar session por sid; si !session OR session.revokedAt OR session.expiresAt < now → 401
3. argon2.verify(session.refreshTokenHash, refreshToken); si false → 401 (token reuse → revocar TODAS las sessions del user, alarmar)
4. Generar nuevo refreshToken; actualizar session.refreshTokenHash y session.lastUsedAt
5. Firmar nuevo accessToken
6. Responder { accessToken, refreshToken } (cookie httpOnly o body según cliente)
```

### 8.4 Logout

```
POST /auth/logout
Auth: required
1. Buscar session por sid del refreshToken
2. Marcar session.revokedAt = now
3. Clear cookies
4. Responder 204
```

---

## 9. API del plugin Fastify

```typescript
// packages/auth-fastify/src/index.ts
import { authPlugin } from '@helioystems/auth-fastify';

await app.register(authPlugin, {
  jwtSecret: process.env.JWT_SECRET!,
  accessTokenTtl: '15m',
  refreshTokenTtl: '30d',
  hierarchy: novaposRoles,
  db: drizzleInstance,
  cookieDomain: process.env.COOKIE_DOMAIN,  // ej '.helioystems.com'
});

// En tus rutas:
app.get('/products', {
  preHandler: [app.authenticate, app.requireRole('manager')],
}, async (req) => {
  // req.user → AccessTokenClaims completo
  // req.user.tid siempre disponible
  // req.user.bid puede ser null (acceso tenant-wide)
});

app.post('/branches/:branchId/products', {
  preHandler: [
    app.authenticate,
    app.requireRole('store_admin'),
    app.requireBranch(),  // valida que req.params.branchId esté en req.user.bid o req.user.bid === null
  ],
}, handler);
```

**Decoradores expuestos:**
- `app.authenticate` — verifica JWT; popula `req.user`
- `app.requireRole(role)` — 403 si `!hasRole(req.user.role, role, hierarchy)`
- `app.requireTenant()` — valida que `req.params.tenantId === req.user.tid`
- `app.requireBranch()` — valida que `req.params.branchId === req.user.bid` o `req.user.bid === null`

---

## 10. API React

```tsx
// app provider — root
import { AuthProvider } from '@helioystems/auth-react';
import { novaposRoles } from '@/config/roles';

<AuthProvider apiUrl={env.API_URL} hierarchy={novaposRoles}>
  <App />
</AuthProvider>

// hook en componentes
const { user, membership, isLoading, isAuthenticated, login, logout, refresh } = useAuth();

// guard declarativo por rol
<Can role="manager">
  <EditPriceButton />
</Can>

// página entera protegida
<RequireRole role="owner" fallback={<NotAuthorized />}>
  <SettingsPage />
</RequireRole>

// para Next.js middleware
export { authMiddleware } from '@helioystems/auth-react/next';
```

---

## 11. Electron específico

```typescript
// packages/auth-electron/src/main.ts
import { safeStorage, ipcMain } from 'electron';

ipcMain.handle('auth:saveRefresh', (_, token: string) => {
  return safeStorage.encryptString(token).toString('base64');
});

ipcMain.handle('auth:loadRefresh', (_, encrypted: string) => {
  return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
});

// renderer usa estos handlers vía preload bridge — NUNCA localStorage para refresh token
```

`branchId` y `tenantSlug` se configuran al activar la terminal (archivo de config local o variable de entorno) — NO se hardcodean.

---

## 12. Migración desde apps existentes

### NovaPOS (ya tiene auth funcionando)
1. Crear paquete `@helioystems/auth-core` extrayendo el schema actual; reconciliar diferencias con esta spec
2. Migración Drizzle: agregar columnas faltantes (`pinHash`, `emailVerifiedAt`, etc.) con default null
3. Reemplazar el código de JWT actual por el del paquete
4. Verificar que el JWT en producción contenga `bid` (puede ser `null`); si es `0`, migrar a `null`

### OmadaPOS (Electron + API JS)
1. Migrar API a TypeScript o exponer `@helioystems/auth-core` vía build CommonJS
2. Reemplazar endpoint PIN para que devuelva `AuthResponse` completa
3. Renderer: reemplazar `localStorage` por IPC al main con `safeStorage`
4. Eliminar el bug histórico del `branchId=0` payload

### Bar POS
1. Si schema actual coincide razonablemente: instalar paquetes y refactor incremental
2. Si schema diverge mucho: crear nuevo schema con esta spec; script de migración de datos

---

## 13. Anti-patrones (errores históricos a evitar)

| ❌ Mal | ✅ Bien |
|--------|--------|
| `branchId: 0` para tenant-wide | `branchId: null` |
| Login PIN devuelve `{ success: true }` | Devuelve `AuthResponse` completa |
| `if (role === 'admin')` | `hasRole(role, 'admin', hierarchy)` |
| Access token en `localStorage` | En memoria o sessionStorage |
| Refresh token en `localStorage` | httpOnly cookie (web) o `safeStorage` (Electron) |
| JWT secret en código o `.env` versionado | Variable de entorno inyectada por el orquestador |
| Mensajes de error específicos ("usuario no existe") | Mensaje genérico `'invalid_credentials'` |
| Roles hardcoded en frontend | Importados de `@helioystems/auth-core` |
| Cada app define su propio shape de JWT | Todas usan `AccessTokenClaims` del core |
| Validación distinta back vs front | Mismo schema Zod en ambos |

---

## 14. Checklist antes de mergear

- [ ] Login email/password retorna `AuthResponse` con todos los campos
- [ ] Login PIN retorna **mismo** `AuthResponse`
- [ ] Refresh **rota** el refresh token (no es el mismo string)
- [ ] Logout marca `session.revokedAt`
- [ ] `branchId` jamás aparece como `0` ni `""` en ningún payload
- [ ] JWT contiene `tid`, `bid`, `mid`, `role`, `email`, `sub`
- [ ] Frontend usa `<Can>` / `<RequireRole>` en lugar de checks inline
- [ ] Tests cubren: login OK, password mal, refresh OK, refresh con token revocado, `requireRole` con rol insuficiente, token reuse detection
- [ ] Rate limit en `/auth/login` y `/auth/pin` (5 intentos / 15 min por IP+identifier)
- [ ] `argon2id` para todos los hashes (password y PIN)
- [ ] `JWT_SECRET` rotable sin invalidar sessions (usar `kid` header si lo necesitas)
- [ ] Headers de seguridad: `helmet` con `strict-transport-security`, `x-content-type-options`, `referrer-policy`

---

## 15. Estructura de archivos recomendada por app

```
novapos-api/
├── src/
│   ├── modules/
│   │   └── auth/
│   │       ├── auth.routes.ts       # POST /login, /pin, /refresh, /logout
│   │       ├── auth.service.ts      # lógica de negocio
│   │       └── auth.test.ts         # tests con fastify.inject + vi.mock
│   ├── config/
│   │   └── roles.ts                 # importa novaposRoles
│   └── plugins/
│       └── auth.ts                  # registra @helioystems/auth-fastify

novapos-dashboard/
├── src/
│   ├── app/
│   │   └── layout.tsx               # <AuthProvider>
│   ├── config/
│   │   └── roles.ts                 # mismo novaposRoles (importado del core)
│   └── middleware.ts                # authMiddleware del paquete
```

---

## 16. Referencia rápida — qué importar de dónde

| Necesidad | Importar de |
|-----------|-------------|
| Schema Drizzle | `@helioystems/auth-core/schema` |
| Tipos JWT | `@helioystems/auth-core` |
| `hasRole`, `isValidRole` | `@helioystems/auth-core` |
| Schemas Zod | `@helioystems/auth-core/schemas` |
| Plugin Fastify | `@helioystems/auth-fastify` |
| `useAuth`, `<Can>` | `@helioystems/auth-react` |
| `safeStorage` bridge | `@helioystems/auth-electron` |
