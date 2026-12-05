CREATE TABLE "answer_sheets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"shift_id" uuid NOT NULL,
	"sheet_number" integer NOT NULL,
	"object_key" varchar(500) NOT NULL,
	"checksum" varchar(64) NOT NULL,
	"answers" jsonb,
	"status" varchar(30) DEFAULT 'UPLOADED' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error_message" varchar(1000),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "answer_sheets_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "answer_sheet_batch_number_unique" UNIQUE("batch_id","sheet_number"),
	CONSTRAINT "answer_sheet_candidate_shift_unique" UNIQUE("candidate_id","shift_id"),
	CONSTRAINT "answer_sheet_number_check" CHECK ("answer_sheets"."sheet_number" > 0),
	CONSTRAINT "answer_sheet_attempts_check" CHECK ("answer_sheets"."attempts" >= 0),
	CONSTRAINT "answer_sheet_status_check" CHECK ("answer_sheets"."status" IN (
      'UPLOADED',
      'PROCESSING',
      'PROCESSED',
      'REVIEW_REQUIRED',
      'FAILED'
    ))
);
--> statement-breakpoint
CREATE TABLE "scan_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hub_id" varchar(100) NOT NULL,
	"external_batch_id" varchar(150) NOT NULL,
	"expected_sheets" integer NOT NULL,
	"status" varchar(30) DEFAULT 'UPLOADING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "scan_batch_hub_external_unique" UNIQUE("hub_id","external_batch_id"),
	CONSTRAINT "scan_batch_expected_sheets_check" CHECK ("scan_batches"."expected_sheets" > 0),
	CONSTRAINT "scan_batch_status_check" CHECK ("scan_batches"."status" IN ('UPLOADING', 'COMPLETED'))
);
--> statement-breakpoint
ALTER TABLE "answer_sheets" ADD CONSTRAINT "answer_sheets_batch_id_scan_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."scan_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_sheets" ADD CONSTRAINT "answer_sheets_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_sheets" ADD CONSTRAINT "answer_sheets_shift_id_exam_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."exam_shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "answer_sheet_status_idx" ON "answer_sheets" USING btree ("status");