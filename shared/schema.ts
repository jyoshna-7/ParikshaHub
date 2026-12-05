import {
  pgTable,
  uuid,
  varchar,
  boolean,
  timestamp,
  date,
  integer,
  check
} from "drizzle-orm/pg-core";

import { sql } from "drizzle-orm";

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