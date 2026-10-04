ALTER TABLE "uloggd_auth"."account" ADD COLUMN "provider_email" text;--> statement-breakpoint
ALTER TABLE "uloggd_auth"."account" ADD COLUMN "provider_username" text;--> statement-breakpoint
ALTER TABLE "uloggd_auth"."account" ADD COLUMN "last_sign_in_at" timestamp with time zone;