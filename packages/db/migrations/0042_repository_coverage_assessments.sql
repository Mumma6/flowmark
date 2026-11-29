CREATE TABLE "repository_coverage_assessments" (
	"project_id" uuid NOT NULL,
	"installation_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"summary" jsonb NOT NULL,
	"support_expires_at" timestamp with time zone,
	"assessed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "repository_coverage_assessments_pk" PRIMARY KEY("project_id","installation_id","question_id")
);
--> statement-breakpoint
ALTER TABLE "repository_coverage_assessments" ADD CONSTRAINT "repository_coverage_assessments_installation_fk" FOREIGN KEY ("project_id","installation_id") REFERENCES "public"."repository_installations"("project_id","id") ON DELETE cascade ON UPDATE no action;