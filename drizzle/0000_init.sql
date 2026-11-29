CREATE TYPE "public"."mentor_availability" AS ENUM('semester', 'pointintime');--> statement-breakpoint
CREATE TYPE "public"."student_track" AS ENUM('CS-Entrepreneurship', 'CS-Cognition', 'CS-Single');--> statement-breakpoint
CREATE TABLE "mentor_registrations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "mentor_registrations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(120) NOT NULL,
	"phone" varchar(25) NOT NULL,
	"email" varchar(254),
	"expertise" varchar(300),
	"availability" "mentor_availability",
	"links" varchar(500),
	"ip_hash" varchar(64),
	"user_agent" varchar(300)
);
--> statement-breakpoint
CREATE TABLE "ngo_registrations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ngo_registrations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(120) NOT NULL,
	"phone" varchar(25) NOT NULL,
	"org_name" varchar(200) NOT NULL,
	"email" varchar(254),
	"need" varchar(5000) NOT NULL,
	"ip_hash" varchar(64),
	"user_agent" varchar(300)
);
--> statement-breakpoint
CREATE TABLE "student_registrations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "student_registrations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(120) NOT NULL,
	"phone" varchar(25) NOT NULL,
	"email" varchar(254) NOT NULL,
	"track" "student_track" NOT NULL,
	"year" smallint NOT NULL,
	"industry_exp" boolean NOT NULL,
	"industry_roles" varchar(3000),
	"side_project" boolean,
	"project_details" varchar(3000),
	"grade_intro" smallint,
	"grade_ds" smallint,
	"grade_c" smallint,
	"grade_adv" smallint,
	"grade_algo" smallint,
	"extra_skills" varchar(3000),
	"leadership_exp" boolean NOT NULL,
	"leadership_details" varchar(3000),
	"tech_lead" boolean NOT NULL,
	"tech_lead_why" varchar(3000),
	"product_lead" boolean NOT NULL,
	"product_lead_why" varchar(3000),
	"task_preferences" varchar(3000) NOT NULL,
	"motivation" varchar(3000) NOT NULL,
	"one_liner" varchar(300) NOT NULL,
	"links" varchar(500) NOT NULL,
	"anything_else" varchar(3000),
	"ip_hash" varchar(64),
	"user_agent" varchar(300),
	CONSTRAINT "year_range" CHECK ("student_registrations"."year" between 1 and 4),
	CONSTRAINT "grade_intro_range" CHECK ("student_registrations"."grade_intro" between 0 and 100),
	CONSTRAINT "grade_ds_range" CHECK ("student_registrations"."grade_ds" between 0 and 100),
	CONSTRAINT "grade_c_range" CHECK ("student_registrations"."grade_c" between 0 and 100),
	CONSTRAINT "grade_adv_range" CHECK ("student_registrations"."grade_adv" between 0 and 100),
	CONSTRAINT "grade_algo_range" CHECK ("student_registrations"."grade_algo" between 0 and 100),
	CONSTRAINT "links_http" CHECK ("student_registrations"."links" ~* '^https?://')
);
--> statement-breakpoint
CREATE TABLE "teamlead_registrations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "teamlead_registrations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(120) NOT NULL,
	"phone" varchar(25) NOT NULL,
	"email" varchar(254),
	"program" varchar(200),
	"experience" varchar(3000),
	"links" varchar(500),
	"ip_hash" varchar(64),
	"user_agent" varchar(300)
);
--> statement-breakpoint
CREATE INDEX "mentor_registrations_ip_idx" ON "mentor_registrations" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "ngo_registrations_ip_idx" ON "ngo_registrations" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "student_registrations_created_idx" ON "student_registrations" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "student_registrations_ip_idx" ON "student_registrations" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "teamlead_registrations_ip_idx" ON "teamlead_registrations" USING btree ("ip_hash","created_at");