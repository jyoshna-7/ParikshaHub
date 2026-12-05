CREATE TABLE "allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"shift_id" uuid NOT NULL,
	"allocated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allocations_candidate_id_unique" UNIQUE("candidate_id")
);
--> statement-breakpoint
CREATE TABLE "exam_centres" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(200) NOT NULL,
	"district_id" integer NOT NULL,
	"address" varchar(500) NOT NULL,
	"has_ground_floor" boolean DEFAULT false NOT NULL,
	"supports_scribe" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exam_shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"centre_id" uuid NOT NULL,
	"exam_date" date NOT NULL,
	"shift_number" integer NOT NULL,
	"capacity" integer NOT NULL,
	"ground_floor_capacity" integer DEFAULT 0 NOT NULL,
	"scribe_capacity" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_shift_unique" UNIQUE("centre_id","exam_date","shift_number"),
	CONSTRAINT "shift_capacity_check" CHECK ("exam_shifts"."capacity" > 0),
	CONSTRAINT "shift_ground_floor_capacity_check" CHECK ("exam_shifts"."ground_floor_capacity" BETWEEN 0 AND "exam_shifts"."capacity"),
	CONSTRAINT "shift_scribe_capacity_check" CHECK ("exam_shifts"."scribe_capacity" BETWEEN 0 AND "exam_shifts"."capacity"),
	CONSTRAINT "shift_number_check" CHECK ("exam_shifts"."shift_number" > 0)
);
--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_shift_id_exam_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."exam_shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_shifts" ADD CONSTRAINT "exam_shifts_centre_id_exam_centres_id_fk" FOREIGN KEY ("centre_id") REFERENCES "public"."exam_centres"("id") ON DELETE no action ON UPDATE no action;