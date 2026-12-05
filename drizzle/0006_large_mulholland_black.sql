CREATE TABLE "outbox_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_type" varchar(100) NOT NULL,
	"event_version" integer DEFAULT 1 NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"correlation_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"payload" jsonb NOT NULL,
	"status" varchar(30) DEFAULT 'PENDING' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" varchar(1000),
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outbox_status_check" CHECK ("outbox_events"."status" IN (
      'PENDING',
      'PUBLISHED',
      'FAILED'
    )),
	CONSTRAINT "outbox_attempts_check" CHECK ("outbox_events"."attempts" >= 0),
	CONSTRAINT "outbox_event_version_check" CHECK ("outbox_events"."event_version" > 0)
);
--> statement-breakpoint
CREATE INDEX "outbox_pending_events_idx" ON "outbox_events" USING btree ("status","next_attempt_at","created_at");