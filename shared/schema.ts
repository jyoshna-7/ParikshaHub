import {
  pgTable,
  uuid,
  varchar,
  boolean,
  timestamp,
  date,
  integer,
  check,
  unique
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