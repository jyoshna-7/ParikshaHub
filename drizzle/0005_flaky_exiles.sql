CREATE TABLE "admit_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"allocation_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" varchar(30) DEFAULT 'PENDING' NOT NULL,
	"object_key" varchar(500),
	"verification_token" uuid DEFAULT gen_random_uuid() NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error_message" varchar(1000),
	"generated_at" timestamp with time zone,
	"invalidated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admit_cards_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "admit_cards_verification_token_unique" UNIQUE("verification_token"),
	CONSTRAINT "admit_card_candidate_version_unique" UNIQUE("candidate_id","version"),
	CONSTRAINT "admit_card_status_check" CHECK ("admit_cards"."status" IN (
      'PENDING',
      'PROCESSING',
      'GENERATED',
      'FAILED',
      'INVALIDATED'
    )),
	CONSTRAINT "admit_card_version_check" CHECK ("admit_cards"."version" > 0),
	CONSTRAINT "admit_card_attempts_check" CHECK ("admit_cards"."attempts" >= 0),
	CONSTRAINT "admit_card_priority_check" CHECK ("admit_cards"."priority" BETWEEN 0 AND 10)
);
--> statement-breakpoint
ALTER TABLE "admit_cards" ADD CONSTRAINT "admit_cards_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admit_cards" ADD CONSTRAINT "admit_cards_allocation_id_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."allocations"("id") ON DELETE no action ON UPDATE no action;