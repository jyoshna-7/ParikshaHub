import {
  pgTable,
  uuid,
  varchar,
  boolean,
  timestamp,
  date,
  integer,
  check,
  unique,
  jsonb,
  index
} from "drizzle-orm/pg-core";

import { sql } from "drizzle-orm";

// 1. Candidates Table

export const candidates = pgTable("candidates", {
  id: uuid("id").defaultRandom().primaryKey(),

  name: varchar("name", { length: 150 }).notNull(),

  email: varchar("email", { length: 255 })
    .notNull()
    .unique(),

  dateOfBirth: date("date_of_birth").notNull(),

  districtPreference1: integer("district_preference_1").notNull(),
  districtPreference2: integer("district_preference_2").notNull(),
  districtPreference3: integer("district_preference_3").notNull(),

  needsGroundFloor: boolean("needs_ground_floor")
    .default(false)
    .notNull(),

  needsScribe: boolean("needs_scribe")
    .default(false)
    .notNull(),

  feeWaiver: boolean("fee_waiver")
    .default(false)
    .notNull(),

  photoKey: varchar("photo_key", { length: 500 }),

  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull()
});

// 2. Payments Table

export const payments = pgTable("payments", {
  id: uuid("id").defaultRandom().primaryKey(),

  candidateId: uuid("candidate_id")
    .notNull()
    .unique()
    .references(() => candidates.id),

  amount: integer("amount").notNull(),

  status: varchar("status", { length: 30 })
    .default("PENDING")
    .notNull(),

  idempotencyKey: varchar("idempotency_key", { length: 255 })
    .notNull()
    .unique(),

  gatewayPaymentId: varchar("gateway_payment_id", { length: 255 })
    .unique(),

  paidAt: timestamp("paid_at", { withTimezone: true }),

  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()

}, (table) => [
  check(
    "payments_status_check",
    sql`${table.status} IN ('PENDING', 'PAID', 'FAILED', 'WAIVED')`
  ),

  check(
    "payments_amount_check",
    sql`${table.amount} >= 0`
  )
]);

// 3. Exam Centres Table

export const examCentres = pgTable("exam_centres", {
  id: uuid("id").defaultRandom().primaryKey(),

  name: varchar("name", { length: 200 }).notNull(),

  districtId: integer("district_id").notNull(),

  address: varchar("address", { length: 500 }).notNull(),

  hasGroundFloor: boolean("has_ground_floor")
    .default(false)
    .notNull(),

  supportsScribe: boolean("supports_scribe")
    .default(false)
    .notNull(),

  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull()
});

// 4. Exam Shifts Table

export const examShifts = pgTable("exam_shifts", {
  id: uuid("id").defaultRandom().primaryKey(),

  centreId: uuid("centre_id")
    .notNull()
    .references(() => examCentres.id),

  examDate: date("exam_date").notNull(),

  shiftNumber: integer("shift_number").notNull(),

  capacity: integer("capacity").notNull(),

  groundFloorCapacity: integer("ground_floor_capacity")
    .default(0)
    .notNull(),

  scribeCapacity: integer("scribe_capacity")
    .default(0)
    .notNull(),

  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull()

}, (table) => [
  check(
    "shift_capacity_check",
    sql`${table.capacity} > 0`
  ),

  check(
    "shift_ground_floor_capacity_check",
    sql`${table.groundFloorCapacity} BETWEEN 0 AND ${table.capacity}`
  ),

  check(
    "shift_scribe_capacity_check",
    sql`${table.scribeCapacity} BETWEEN 0 AND ${table.capacity}`
  ),

  check(
    "shift_number_check",
    sql`${table.shiftNumber} > 0`
  ),

  unique("exam_shift_unique").on(
    table.centreId,
    table.examDate,
    table.shiftNumber
  )
]);

// 5. Allocations Table

export const allocations = pgTable("allocations", {
  id: uuid("id").defaultRandom().primaryKey(),

  candidateId: uuid("candidate_id")
    .notNull()
    .unique()
    .references(() => candidates.id),

  shiftId: uuid("shift_id")
    .notNull()
    .references(() => examShifts.id),

  allocatedAt: timestamp("allocated_at", {
    withTimezone: true
  })
    .defaultNow()
    .notNull()
});

// 6. Admit Cards Table

export const admitCards = pgTable("admit_cards", {
  id: uuid("id").defaultRandom().primaryKey(),

  candidateId: uuid("candidate_id")
    .notNull()
    .references(() => candidates.id),

  allocationId: uuid("allocation_id")
    .notNull()
    .references(() => allocations.id),

  version: integer("version")
    .default(1)
    .notNull(),

  status: varchar("status", { length: 30 })
    .default("PENDING")
    .notNull(),

  objectKey: varchar("object_key", { length: 500 })
    .unique(),

  verificationToken: uuid("verification_token")
    .defaultRandom()
    .notNull()
    .unique(),

  priority: integer("priority")
    .default(0)
    .notNull(),

  attempts: integer("attempts")
    .default(0)
    .notNull(),

  errorMessage: varchar("error_message", { length: 1000 }),

  generatedAt: timestamp("generated_at", {
    withTimezone: true
  }),

  invalidatedAt: timestamp("invalidated_at", {
    withTimezone: true
  }),

  createdAt: timestamp("created_at", {
    withTimezone: true
  })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp("updated_at", {
    withTimezone: true
  })
    .defaultNow()
    .notNull()

}, (table) => [
  unique("admit_card_candidate_version_unique").on(
    table.candidateId,
    table.version
  ),

  check(
    "admit_card_status_check",
    sql`${table.status} IN (
      'PENDING',
      'PROCESSING',
      'GENERATED',
      'FAILED',
      'INVALIDATED'
    )`
  ),

  check(
    "admit_card_version_check",
    sql`${table.version} > 0`
  ),

  check(
    "admit_card_attempts_check",
    sql`${table.attempts} >= 0`
  ),

  check(
    "admit_card_priority_check",
    sql`${table.priority} BETWEEN 0 AND 10`
  )
]);

// 7. Transactional Outbox Events Table

export const outboxEvents = pgTable("outbox_events", {
  id: uuid("id").defaultRandom().primaryKey(),

  eventType: varchar("event_type", { length: 100 })
    .notNull(),

  eventVersion: integer("event_version")
    .default(1)
    .notNull(),

  aggregateId: uuid("aggregate_id").notNull(),

  correlationId: uuid("correlation_id")
    .defaultRandom()
    .notNull(),

  payload: jsonb("payload").notNull(),

  status: varchar("status", { length: 30 })
    .default("PENDING")
    .notNull(),

  attempts: integer("attempts")
    .default(0)
    .notNull(),

  nextAttemptAt: timestamp("next_attempt_at", {
    withTimezone: true
  })
    .defaultNow()
    .notNull(),

  lastError: varchar("last_error", { length: 1000 }),

  publishedAt: timestamp("published_at", {
    withTimezone: true
  }),

  createdAt: timestamp("created_at", {
    withTimezone: true
  })
    .defaultNow()
    .notNull()

}, (table) => [
  check(
    "outbox_status_check",
    sql`${table.status} IN (
      'PENDING',
      'PUBLISHED',
      'FAILED'
    )`
  ),

  check(
    "outbox_attempts_check",
    sql`${table.attempts} >= 0`
  ),

  check(
    "outbox_event_version_check",
    sql`${table.eventVersion} > 0`
  ),

  index("outbox_pending_events_idx").on(
    table.status,
    table.nextAttemptAt,
    table.createdAt
  )
]);

export const scanBatches = pgTable("scan_batches", {
  id: uuid("id").defaultRandom().primaryKey(),

  hubId: varchar("hub_id", {
    length: 100
  }).notNull(),

  externalBatchId: varchar("external_batch_id", {
    length: 150
  }).notNull(),

  expectedSheets: integer("expected_sheets").notNull(),

  status: varchar("status", {
    length: 30
  }).default("UPLOADING").notNull(),

  createdAt: timestamp("created_at", {
    withTimezone: true
  }).defaultNow().notNull(),

  completedAt: timestamp("completed_at", {
    withTimezone: true
  })

}, (table) => [
  unique("scan_batch_hub_external_unique").on(
    table.hubId,
    table.externalBatchId
  ),

  check(
    "scan_batch_expected_sheets_check",
    sql`${table.expectedSheets} > 0`
  ),

  check(
    "scan_batch_status_check",
    sql`${table.status} IN ('UPLOADING', 'COMPLETED')`
  )
]);


export const answerSheets = pgTable("answer_sheets", {
  id: uuid("id").defaultRandom().primaryKey(),

  batchId: uuid("batch_id")
    .notNull()
    .references(() => scanBatches.id),

  candidateId: uuid("candidate_id")
    .notNull()
    .references(() => candidates.id),

  shiftId: uuid("shift_id")
    .notNull()
    .references(() => examShifts.id),

  sheetNumber: integer("sheet_number").notNull(),

  objectKey: varchar("object_key", {
    length: 500
  }).notNull().unique(),

  checksum: varchar("checksum", {
    length: 64
  }).notNull(),

  answers: jsonb("answers"),

  status: varchar("status", {
    length: 30
  }).default("UPLOADED").notNull(),

  attempts: integer("attempts").default(0).notNull(),

  errorMessage: varchar("error_message", {
    length: 1000
  }),

  createdAt: timestamp("created_at", {
    withTimezone: true
  }).defaultNow().notNull(),

  processedAt: timestamp("processed_at", {
    withTimezone: true
  })

}, (table) => [
  unique("answer_sheet_batch_number_unique").on(
    table.batchId,
    table.sheetNumber
  ),

  unique("answer_sheet_candidate_shift_unique").on(
    table.candidateId,
    table.shiftId
  ),

  check(
    "answer_sheet_number_check",
    sql`${table.sheetNumber} > 0`
  ),

  check(
    "answer_sheet_attempts_check",
    sql`${table.attempts} >= 0`
  ),

  check(
    "answer_sheet_status_check",
    sql`${table.status} IN (
      'UPLOADED',
      'PROCESSING',
      'PROCESSED',
      'REVIEW_REQUIRED',
      'FAILED'
    )`
  ),

  index("answer_sheet_status_idx").on(
    table.status
  )
]);

export const answerKeys = pgTable("answer_keys", {
  id: uuid("id").defaultRandom().primaryKey(),
  version: integer("version").notNull().unique(),
  keys: jsonb("keys").notNull(),
  reason: varchar("reason", { length: 500 }).notNull(),
  createdAt: timestamp("created_at", {
    withTimezone: true
  }).defaultNow().notNull()
});

export const examResults = pgTable("exam_results", {
  id: uuid("id").defaultRandom().primaryKey(),
  sheetId: uuid("sheet_id").notNull()
    .references(() => answerSheets.id),
  candidateId: uuid("candidate_id").notNull()
    .references(() => candidates.id),
  shiftId: uuid("shift_id").notNull()
    .references(() => examShifts.id),
  keyVersion: integer("key_version").notNull()
    .references(() => answerKeys.version),
  normalisationVersion: integer("normalisation_version")
    .notNull(),
  rawMarks: integer("raw_marks_quarters").notNull(),
  normalisedMarks: integer("normalised_marks_cents").notNull(),
  correct: integer("correct").notNull(),
  wrong: integer("wrong").notNull(),
  blank: integer("blank").notNull(),
  dropped: integer("dropped").notNull(),
  rank: integer("rank").notNull(),
  explanation: jsonb("explanation").notNull(),
  createdAt: timestamp("created_at", {
    withTimezone: true
  }).defaultNow().notNull()
}, table => [
  unique("result_sheet_version_unique").on(
    table.sheetId,
    table.keyVersion,
    table.normalisationVersion
  )
]);
