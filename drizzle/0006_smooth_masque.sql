ALTER TABLE "mentor_registrations" ADD COLUMN "projects" jsonb;--> statement-breakpoint
ALTER TABLE "mentor_registrations" ADD COLUMN "teach_class" boolean;--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN "challenge_solved" boolean;--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN "challenge_share_url" varchar(500);--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN "challenge_rule" varchar(1000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "challenge_solved" boolean;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "challenge_share_url" varchar(500);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "challenge_rule" varchar(1000);--> statement-breakpoint
ALTER TABLE "student_registrations" ADD CONSTRAINT "challenge_share_url_https" CHECK ("student_registrations"."challenge_share_url" ~* '^https://');--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "challenge_share_url_https" CHECK ("teamlead_registrations"."challenge_share_url" ~* '^https://');