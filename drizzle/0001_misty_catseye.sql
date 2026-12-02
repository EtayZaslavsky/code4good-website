ALTER TABLE "student_registrations" ALTER COLUMN "tech_lead" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "track" "student_track";--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "year" smallint;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "industry_exp" boolean;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "industry_roles" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "side_project" boolean;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "project_details" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "grade_intro" smallint;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "grade_ds" smallint;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "grade_c" smallint;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "grade_adv" smallint;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "grade_algo" smallint;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "extra_skills" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "leadership_exp" boolean;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "leadership_details" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "product_lead" boolean;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "product_lead_why" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "task_preferences" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "motivation" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "one_liner" varchar(300);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "anything_else" varchar(3000);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" RENAME COLUMN "links" TO "teamlead_links";--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "links" varchar(500);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "year_range" CHECK ("teamlead_registrations"."year" between 1 and 4);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "grade_intro_range" CHECK ("teamlead_registrations"."grade_intro" between 0 and 100);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "grade_ds_range" CHECK ("teamlead_registrations"."grade_ds" between 0 and 100);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "grade_c_range" CHECK ("teamlead_registrations"."grade_c" between 0 and 100);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "grade_adv_range" CHECK ("teamlead_registrations"."grade_adv" between 0 and 100);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "grade_algo_range" CHECK ("teamlead_registrations"."grade_algo" between 0 and 100);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD CONSTRAINT "links_http" CHECK ("teamlead_registrations"."links" ~* '^https?://');