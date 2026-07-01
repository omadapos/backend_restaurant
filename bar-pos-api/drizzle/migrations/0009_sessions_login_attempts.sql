CREATE TABLE IF NOT EXISTS "sessions" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" integer REFERENCES "users"("id") ON DELETE CASCADE,
  "waiter_id" integer REFERENCES "waiters"("id") ON DELETE CASCADE,
  "restaurant_id" integer NOT NULL REFERENCES "restaurants"("id") ON DELETE CASCADE,
  "refresh_token_hash" text NOT NULL,
  "device" text,
  "ip_address" text,
  "user_agent" text,
  "expires_at" timestamp NOT NULL,
  "revoked_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "last_used_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "login_attempts" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL,
  "ip_address" text,
  "success" boolean NOT NULL,
  "reason" text,
  "attempted_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_user_id_idx" ON "sessions"("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_waiter_id_idx" ON "sessions"("waiter_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_expires_at_idx" ON "sessions"("expires_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "login_attempts_identifier_idx" ON "login_attempts"("identifier");
