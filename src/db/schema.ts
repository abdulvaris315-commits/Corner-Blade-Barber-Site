import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  role: text('role').notNull().default('customer'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const services = pgTable('services', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  gender: text('gender').notNull(),
  serviceKind: text('service_kind').notNull(),
  hairTypes: jsonb('hair_types').$type<string[]>().notNull(),
  badge: text('badge'),
  description: text('description').notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  neighborhoodPriceInr: integer('neighborhood_price_inr').notNull(),
  salonPriceInr: integer('salon_price_inr').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bookings = pgTable('bookings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  serviceId: integer('service_id')
    .references(() => services.id, { onDelete: 'restrict' })
    .notNull(),
  addonServiceId: integer('addon_service_id').references(() => services.id, {
    onDelete: 'restrict',
  }),
  pricingTier: text('pricing_tier').notNull().default('neighborhood'),
  bookingDate: text('booking_date').notNull(),
  startTime: text('start_time').notNull(),
  isCustomSlot: boolean('is_custom_slot').notNull().default(false),
  customStyleNote: text('custom_style_note').notNull().default(''),
  durationMinutes: integer('duration_minutes').notNull(),
  basePriceInr: integer('base_price_inr').notNull(),
  addonPriceInr: integer('addon_price_inr').notNull().default(0),
  discountInr: integer('discount_inr').notNull().default(0),
  priceInr: integer('price_inr').notNull(),
  status: text('status').notNull().default('confirmed'),
  notes: text('notes').notNull().default(''),
  rating: integer('rating'),
  ratingNote: text('rating_note').notNull().default(''),
  reminderDueDate: text('reminder_due_date').notNull().default(''),
  reminderSentAt: timestamp('reminder_sent_at'),
  reminderChoice: text('reminder_choice').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  bookings: many(bookings),
}));

export const bookingsRelations = relations(bookings, ({ one }) => ({
  customer: one(users, {
    fields: [bookings.userId],
    references: [users.id],
  }),
  service: one(services, {
    fields: [bookings.serviceId],
    references: [services.id],
  }),
}));
