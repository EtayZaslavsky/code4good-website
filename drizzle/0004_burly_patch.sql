ALTER TABLE "student_registrations" ALTER COLUMN "links" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN "cv_link" varchar(500);--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN "repos" jsonb;--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN "ai_chat_url" varchar(500);--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN "ai_chat_text" varchar(20000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "cv_link" varchar(500);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "repos" jsonb;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "ai_chat_url" varchar(500);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "ai_chat_text" varchar(20000);--> statement-breakpoint
ALTER TABLE "student_registrations" ADD CONSTRAINT "cv_link_http" CHECK ("student_registrations"."cv_link" ~* '^https?://');--> statement-breakpoint
ALTER TABLE "student_registrations" ADD CONSTRAINT "ai_chat_url_http" CHECK ("student_registrations"."ai_chat_url" ~* '^https?://');--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "cv_link_http" CHECK ("teamlead_registrations"."cv_link" ~* '^https?://');--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "ai_chat_url_http" CHECK ("teamlead_registrations"."ai_chat_url" ~* '^https?://');