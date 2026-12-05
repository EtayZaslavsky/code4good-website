ALTER TYPE "public"."student_track" ADD VALUE IF NOT EXISTS 'CS-Masters';--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN IF NOT EXISTS "least_interested" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN IF NOT EXISTS "least_interested" varchar(3000);