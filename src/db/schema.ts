import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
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

export const staff = pgTable('staff', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  specialty: text('specialty').notNull(),
  workDays: jsonb('work_days').$type<number[]>().notNull(),
  openTime: text('open_time').notNull().default('09:00'),
  closeTime: text('close_time').notNull().default('20:00'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const shopSettings = pgTable('shop_settings', {
  id: serial('id').primaryKey(),
  shopName: text('shop_name').notNull().default('Alder Barbershop'),
  openTime: text('open_time').notNull().default('09:00'),
  closeTime: text('close_time').notNull().default('20:00'),
  cancellationCutoffHours: integer('cancellation_cutoff_hours').notNull().default(2),
  maxReschedules: integer('max_reschedules').notNull().default(2),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const shopHolidays = pgTable('shop_holidays', {
  id: serial('id').primaryKey(),
  holidayDate: text('holiday_date').notNull().unique(),
  label: text('label').notNull(),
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
  staffId: integer('staff_id').references(() => staff.id, { onDelete: 'set null' }),
  serviceId: integer('service_id')
    .references(() => services.id, { onDelete: 'restrict' })
    .notNull(),
  addonServiceId: integer('addon_service_id').references(() => services.id, {
    onDelete: 'restrict',
  }),
  pricingTier: text('pricing_tier').notNull().default('neighborhood'),
  bookingDate: text('booking_date').notNull(),
  startTime: text('start_time').notNull(),
  startMinutes: integer('start_minutes').notNull().default(540),
  endMinutes: integer('end_minutes').notNull().default(570),
  isCustomSlot: boolean('is_custom_slot').notNull().default(false),
  customStyleNote: text('custom_style_note').notNull().default(''),
  durationMinutes: integer('duration_minutes').notNull(),
  basePriceInr: integer('base_price_inr').notNull(),
  addonPriceInr: integer('addon_price_inr').notNull().default(0),
  discountInr: integer('discount_inr').notNull().default(0),
  priceInr: integer('price_inr').notNull(),
  status: text('status').notNull().default('confirmed'),
  notes: text('notes').notNull().default(''),
  rescheduleCount: integer('reschedule_count').notNull().default(0),
  notificationChannel: text('notification_channel').notNull().default('none'),
  notificationConsent: boolean('notification_consent').notNull().default(false),
  notificationPhone: text('notification_phone').notNull().default(''),
  rating: integer('rating'),
  ratingNote: text('rating_note').notNull().default(''),
  reminderDueDate: text('reminder_due_date').notNull().default(''),
  reminderSentAt: timestamp('reminder_sent_at'),
  reminderChoice: text('reminder_choice').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Database-level atomic overlap guard: every active booking locks its 5-minute intervals here.
export const bookingSlots = pgTable(
  'booking_slots',
  {
    id: serial('id').primaryKey(),
    bookingId: integer('booking_id')
      .references(() => bookings.id, { onDelete: 'cascade' })
      .notNull(),
    staffId: integer('staff_id').notNull(),
    bookingDate: text('booking_date').notNull(),
    slotMinute: integer('slot_minute').notNull(),
  },
  (table) => [
    uniqueIndex('booking_slots_unique_slot_idx').on(
      table.staffId,
      table.bookingDate,
      table.slotMinute
    ),
  ]
);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull().default(''),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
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
  staffMember: one(staff, {
    fields: [bookings.staffId],
    references: [staff.id],
  }),
  service: one(services, {
    fields: [bookings.serviceId],
    references: [services.id],
  }),
}));
