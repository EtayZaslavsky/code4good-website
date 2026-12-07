CREATE TABLE "site_feedback" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "site_feedback_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"message" varchar(2000) NOT NULL,
	"contact" varchar(254),
	"page" varchar(300),
	"lang" varchar(2),
	"viewport" varchar(20),
	"user_agent" varchar(300),
	"ip_hash" varchar(64)
);
--> statement-breakpoint
CREATE INDEX "site_feedback_created_idx" ON "site_feedback" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "site_feedback_ip_idx" ON "site_feedback" USING btree ("ip_hash","created_at");