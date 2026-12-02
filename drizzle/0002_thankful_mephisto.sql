ALTER TABLE "student_registrations" ALTER COLUMN "product_lead" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "student_registrations" ALTER COLUMN "tech_lead" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "tech_lead" boolean;--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "tech_lead_why" varchar(3000);