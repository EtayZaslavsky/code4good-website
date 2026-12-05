CREATE TABLE "coordinator_questions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "coordinator_questions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"session_id" varchar(36) NOT NULL,
	"question" varchar(500) NOT NULL,
	"answer" varchar(4000) NOT NULL,
	"model" varchar(60),
	"ip_hash" varchar(64)
);
--> statement-breakpoint
ALTER TABLE "student_registrations" ADD COLUMN "coordinator_session" varchar(36);--> statement-breakpoint
ALTER TABLE "teamlead_registrations" ADD COLUMN "coordinator_session" varchar(36);--> statement-breakpoint
CREATE INDEX "coordinator_questions_session_idx" ON "coordinator_questions" USING btree ("session_id","id");--> statement-breakpoint
CREATE INDEX "coordinator_questions_ip_idx" ON "coordinator_questions" USING btree ("ip_hash","created_at");