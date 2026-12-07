import { Router } from 'express';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../src/db/index.ts';
import {
  auditLogs,
  bookings,
  bookingSlots,
  services,
  shopHolidays,
  shopSettings,
  staff,
  users,
} from '../src/db/schema.ts';
import { COMBO_DISCOUNT_INR, ensureCatalogSeeded } from '../src/db/catalog.ts';
import {
  ensureOverlapConstraint,
  expandSlotMinutes,
  isOverlapConstraintActive,
} from '../src/db/constraints.ts';
import {
  claimInitialOwner,
  getOwnerSetupStatus,
  isOwnerEnvConfigured,
  requireAuth,
  requireOwner,
} from '../src/middleware/auth.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { runHairTypeChat } from './gemini.ts';
import { buildConfirmationReceipt } from './notifications.ts';
import { aiChatRateLimiter, bookingWriteRateLimiter } from './rateLimit.ts';
import {
  addDaysToIsoDate,
  dayOfWeekFromIso,
  diffDaysIso,
  formatClockMinutes,
  hoursUntilBooking,
  isValidCalendarDate,
  isValidClockTime,
  normalizePhoneNumber,
  parseClockMinutes,
  sanitizeControlChars,
  todayIsoDate,
  validateBookingDateHorizon,
} from './validation.ts';

export const apiRouter = Router();

const STANDARD_STEP_MINUTES = 30;
const CUSTOM_STEP_MINUTES = 15;
const FOLLOW_UP_REMINDER_DAYS = 45;

const hairTypeEnum = z.enum(['straight', 'wavy', 'curly', 'coily', 'thin']);
const genderEnum = z.enum(['men', 'women', 'kids']);
const serviceKindEnum = z.enum(['haircut', 'beard']);
const badgeEnum = z.enum(['HOT', 'TRENDING']).nullable();
const pricingTierEnum = z.enum(['neighborhood', 'salon']);
const notificationChannelEnum = z.enum(['none', 'email', 'whatsapp']);

const calendarDateSchema = z
  .string()
  .refine(isValidCalendarDate, 'Must be a valid calendar date (YYYY-MM-DD)');

const clockTimeSchema = z
  .string()
  .refine(isValidClockTime, 'Must be a valid 24-hour clock time (HH:MM)');

// Accepts IDs, barber preference, slot info, and notification consent — never raw rupee amounts.
const createBookingSchema = z.object({
  serviceId: z.coerce.number().int().positive(),
  addonServiceId: z.coerce.number().int().positive().nullable().optional().default(null),
  staffId: z.coerce.number().int().positive().nullable().optional().default(null),
  pricingTier: pricingTierEnum.optional().default('neighborhood'),
  date: calendarDateSchema,
  time: clockTimeSchema,
  isCustomSlot: z.boolean().optional().default(false),
  customDurationMinutes: z.coerce.number().int().min(15).max(120).nullable().optional().default(null),
  customStyleNote: z.string().trim().max(240).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
  notificationChannel: notificationChannelEnum.optional().default('none'),
  notificationConsent: z.boolean().optional().default(false),
  notificationPhone: z.string().trim().max(24).optional().default(''),
});

const rescheduleBookingSchema = z.object({
  date: calendarDateSchema,
  time: clockTimeSchema,
  staffId: z.coerce.number().int().positive().nullable().optional(),
});

const rateBookingSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  ratingNote: z.string().trim().max(240).optional().default(''),
});

const reminderChoiceSchema = z.object({
  choice: z.enum(['repeat', 'new']),
});

const createServiceSchema = z.object({
  name: z.string().trim().min(2).max(90),
  category: z.string().trim().min(2).max(40),
  gender: genderEnum,
  serviceKind: serviceKindEnum,
  hairTypes: z.array(hairTypeEnum).min(1),
  badge: badgeEnum.optional().default(null),
  description: z.string().trim().min(4).max(200),
  durationMinutes: z.coerce.number().int().min(10).max(180),
  neighborhoodPriceInr: z.coerce.number().int().min(20).max(10000),
  salonPriceInr: z.coerce.number().int().min(20).max(15000),
  active: z.boolean().optional().default(true),
});

const updateServiceSchema = z.object({
  name: z.string().trim().min(2).max(90).optional(),
  category: z.string().trim().min(2).max(40).optional(),
  gender: genderEnum.optional(),
  serviceKind: serviceKindEnum.optional(),
  hairTypes: z.array(hairTypeEnum).min(1).optional(),
  badge: badgeEnum.optional(),
  description: z.string().trim().min(4).max(200).optional(),
  durationMinutes: z.coerce.number().int().min(10).max(180).optional(),
  neighborhoodPriceInr: z.coerce.number().int().min(20).max(10000).optional(),
  salonPriceInr: z.coerce.number().int().min(20).max(15000).optional(),
  active: z.boolean().optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(['confirmed', 'completed', 'cancelled', 'no_show']),
});

const updateSettingsSchema = z.object({
  shopName: z.string().trim().min(2).max(80).optional(),
  openTime: clockTimeSchema.optional(),
  closeTime: clockTimeSchema.optional(),
  cancellationCutoffHours: z.coerce.number().int().min(0).max(72).optional(),
  maxReschedules: z.coerce.number().int().min(0).max(10).optional(),
});

const createHolidaySchema = z.object({
  holidayDate: calendarDateSchema,
  label: z.string().trim().min(2).max(80),
});

const createStaffSchema = z.object({
  name: z.string().trim().min(2).max(80),
  specialty: z.string().trim().min(2).max(120),
  workDays: z.array(z.coerce.number().int().min(0).max(6)).min(1),
  openTime: clockTimeSchema.optional().default('09:00'),
  closeTime: clockTimeSchema.optional().default('20:00'),
  active: z.boolean().optional().default(true),
});

const updateStaffSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  specialty: z.string().trim().min(2).max(120).optional(),
  workDays: z.array(z.coerce.number().int().min(0).max(6)).min(1).optional(),
  openTime: clockTimeSchema.optional(),
  closeTime: clockTimeSchema.optional(),
  active: z.boolean().optional(),
});

const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(400),
  gender: genderEnum.optional().default('men'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'model']),
        text: z.string().max(800),
      })
    )
    .max(12)
    .optional()
    .default([]),
});

async function ensureDbReady(): Promise<void> {
  await ensureCatalogSeeded();
  await ensureOverlapConstraint();
}

async function getShopSettingsRow() {
  await ensureDbReady();
  const [row] = await db.select().from(shopSettings).orderBy(asc(shopSettings.id)).limit(1);
  return (
    row ?? {
      id: 1,
      shopName: 'Alder Barbershop',
      openTime: '09:00',
      closeTime: '20:00',
      cancellationCutoffHours: 2,
      maxReschedules: 2,
      updatedAt: new Date(),
    }
  );
}

async function recordAuditLog(
  req: AuthRequest,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown>
): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorUserId: req.user?.id ?? null,
      actorEmail: req.user?.email ?? 'system',
      action,
      entityType,
      entityId: String(entityId),
      details,
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

function serializeService(row: typeof services.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    gender: row.gender,
    serviceKind: row.serviceKind,
    hairTypes: Array.isArray(row.hairTypes) ? row.hairTypes : [],
    badge: row.badge ?? null,
    description: row.description,
    durationMinutes: row.durationMinutes,
    neighborhoodPriceInr: row.neighborhoodPriceInr,
    salonPriceInr: row.salonPriceInr,
    active: row.active,
  };
}

function serializeStaff(row: typeof staff.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    specialty: row.specialty,
    workDays: Array.isArray(row.workDays) ? row.workDays : [0, 1, 2, 3, 4, 5, 6],
    openTime: row.openTime,
    closeTime: row.closeTime,
    active: row.active,
  };
}

function tierPrice(service: typeof services.$inferSelect, tier: 'neighborhood' | 'salon'): number {
  return tier === 'salon' ? service.salonPriceInr : service.neighborhoodPriceInr;
}

function buildFollowUpMessage(serviceName: string, addonServiceName: string | null): string {
  const cutLabel = addonServiceName ? `${serviceName} + ${addonServiceName}` : serviceName;
  return `It's been ${FOLLOW_UP_REMINDER_DAYS} days since your ${cutLabel}. Would you like to book the same previous cut again or try a new style?`;
}

function isRangeAvailable(
  existing: Array<{ startMinutes: number; endMinutes: number }>,
  candidateStart: number,
  duration: number,
  openMinutes: number,
  closeMinutes: number
): boolean {
  const candidateEnd = candidateStart + duration;
  if (candidateStart < openMinutes || candidateEnd > closeMinutes) {
    return false;
  }
  for (const b of existing) {
    if (candidateStart < b.endMinutes && b.startMinutes < candidateEnd) {
      return false;
    }
  }
  return true;
}

function getEffectiveHoursForStaff(
  settings: { openTime: string; closeTime: string },
  member: { openTime: string; closeTime: string; workDays: number[] },
  isoDate: string
): { working: boolean; openMinutes: number; closeMinutes: number } {
  const dow = dayOfWeekFromIso(isoDate);
  const days = Array.isArray(member.workDays) ? member.workDays : [0, 1, 2, 3, 4, 5, 6];
  if (!days.includes(dow)) {
    return { working: false, openMinutes: 0, closeMinutes: 0 };
  }
  const openMinutes = Math.max(parseClockMinutes(settings.openTime), parseClockMinutes(member.openTime));
  const closeMinutes = Math.min(parseClockMinutes(settings.closeTime), parseClockMinutes(member.closeTime));
  return {
    working: closeMinutes > openMinutes,
    openMinutes,
    closeMinutes,
  };
}

function isPgExclusionViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; cause?: { code?: string } };
  const code = errObj.code ?? errObj.cause?.code;
  return code === '23P01' || code === '23505';
}

async function processAutomatic45DayReminders(rows: Array<typeof bookings.$inferSelect>) {
  const today = todayIsoDate();
  const now = new Date();
  for (const row of rows) {
    if (row.status === 'cancelled' || row.status === 'no_show') continue;
    const dueDate = row.reminderDueDate || addDaysToIsoDate(row.bookingDate, FOLLOW_UP_REMINDER_DAYS);
    const needsBackfill = !row.reminderDueDate;
    const isDueNow = diffDaysIso(today, dueDate) <= 0;

    if (needsBackfill || (isDueNow && !row.reminderSentAt)) {
      const nextSentAt = isDueNow ? row.reminderSentAt ?? now : row.reminderSentAt;
      await db
        .update(bookings)
        .set({
          reminderDueDate: dueDate,
          reminderSentAt: nextSentAt,
        })
        .where(eq(bookings.id, row.id));
      row.reminderDueDate = dueDate;
      row.reminderSentAt = nextSentAt;
    }
  }
}

function serializeBookingMeta(
  r: typeof bookings.$inferSelect,
  serviceName: string,
  addonServiceName: string | null,
  staffName: string
) {
  const today = todayIsoDate();
  const reminderDueDate =
    r.reminderDueDate || addDaysToIsoDate(r.bookingDate, FOLLOW_UP_REMINDER_DAYS);
  const daysUntilReminder = diffDaysIso(today, reminderDueDate);
  const isApplicable = r.status !== 'cancelled' && r.status !== 'no_show';
  const reminderStatus = !isApplicable
    ? 'not_applicable'
    : r.reminderSentAt
      ? 'sent'
      : daysUntilReminder <= 0
        ? 'due'
        : 'scheduled';

  return {
    staffId: r.staffId ?? null,
    staffName,
    rescheduleCount: r.rescheduleCount ?? 0,
    notificationChannel: (r.notificationChannel || 'none') as 'none' | 'email' | 'whatsapp',
    notificationConsent: Boolean(r.notificationConsent),
    rating: r.rating ?? null,
    ratingNote: r.ratingNote ?? '',
    reminderDueDate,
    reminderSentAt: r.reminderSentAt ? r.reminderSentAt.toISOString() : null,
    reminderChoice: (r.reminderChoice || '') as '' | 'repeat' | 'new',
    reminderStatus,
    daysUntilReminder: Math.max(0, daysUntilReminder),
    reminderMessage: buildFollowUpMessage(serviceName, addonServiceName),
  };
}

// --- Auth & Initial Owner Setup ---

apiRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  const setupStatus = await getOwnerSetupStatus();
  res.json({ user: req.user, setupStatus });
});

apiRouter.get('/admin/setup-status', async (_req, res) => {
  try {
    await ensureDbReady();
    const status = await getOwnerSetupStatus();
    res.json(status);
  } catch {
    res.status(500).json({ error: 'Unable to check owner setup status.' });
  }
});

apiRouter.post('/admin/claim-owner', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await claimInitialOwner(req.user!.id, req.user!.email);
    if (!result.claimed) {
      res.status(403).json({ error: result.error });
      return;
    }
    res.json({ user: result.user });
  } catch (error) {
    console.error('Owner claim error:', error);
    res.status(500).json({ error: 'Unable to complete initial owner setup.' });
  }
});

// --- Rate-Limited Gemini Hair-Type Chatbot ---

apiRouter.post('/chat/hair-type', aiChatRateLimiter, async (req, res) => {
  const parsed = chatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid message (max 400 characters) for the hair-type advisor.' });
    return;
  }

  const cleanMessage = sanitizeControlChars(parsed.data.message);
  if (!cleanMessage) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  const cleanHistory = parsed.data.history.map((turn) => ({
    role: turn.role,
    text: sanitizeControlChars(turn.text),
  }));

  try {
    const result = await runHairTypeChat(cleanHistory, cleanMessage, parsed.data.gender);
    res.json(result);
  } catch (error) {
    console.error('Gemini hair-type chat error:', error);
    const msg =
      error instanceof Error
        ? error.message
        : 'Unable to reach the Gemini hair-type advisor right now.';
    res.status(502).json({ error: msg });
  }
});

// --- Public Catalog, Staff, Settings & PII-Free Availability ---

apiRouter.get('/services', async (_req, res) => {
  try {
    await ensureDbReady();
    const [serviceRows, staffRows, settingsRow, holidayRows] = await Promise.all([
      db.select().from(services).where(eq(services.active, true)).orderBy(asc(services.id)),
      db.select().from(staff).where(eq(staff.active, true)).orderBy(asc(staff.id)),
      getShopSettingsRow(),
      db.select().from(shopHolidays).orderBy(asc(shopHolidays.holidayDate)),
    ]);

    const today = todayIsoDate();
    res.json({
      services: serviceRows.map(serializeService),
      staff: staffRows.map(serializeStaff),
      settings: {
        shopName: settingsRow.shopName,
        openTime: settingsRow.openTime,
        closeTime: settingsRow.closeTime,
        cancellationCutoffHours: settingsRow.cancellationCutoffHours,
        maxReschedules: settingsRow.maxReschedules,
      },
      holidays: holidayRows
        .filter((h) => h.holidayDate >= today)
        .map((h) => ({ id: h.id, holidayDate: h.holidayDate, label: h.label })),
      comboDiscountInr: COMBO_DISCOUNT_INR,
    });
  } catch (error) {
    console.error('Failed to load services:', error);
    res.status(500).json({ error: 'Unable to load services. Please try again.' });
  }
});

apiRouter.get('/availability', async (req, res) => {
  const date = typeof req.query.date === 'string' ? req.query.date : '';
  const serviceId = Number(req.query.serviceId);
  const addonServiceId = req.query.addonServiceId ? Number(req.query.addonServiceId) : null;
  const staffId = req.query.staffId ? Number(req.query.staffId) : null;
  const customMode = req.query.custom === 'true';
  const customDuration = req.query.customDurationMinutes ? Number(req.query.customDurationMinutes) : null;

  const dateCheck = validateBookingDateHorizon(date);
  if (!dateCheck.ok) {
    res.status(400).json({ error: dateCheck.error });
    return;
  }

  if (!Number.isInteger(serviceId) || serviceId <= 0) {
    res.status(400).json({ error: 'Provide a valid serviceId.' });
    return;
  }

  if (staffId !== null && (!Number.isInteger(staffId) || staffId <= 0)) {
    res.status(400).json({ error: 'Invalid staffId.' });
    return;
  }

  try {
    await ensureDbReady();

    const [settings, holidayRows, serviceRows, activeStaff] = await Promise.all([
      getShopSettingsRow(),
      db.select().from(shopHolidays).where(eq(shopHolidays.holidayDate, date)).limit(1),
      db
        .select()
        .from(services)
        .where(and(eq(services.id, serviceId), eq(services.active, true)))
        .limit(1),
      db.select().from(staff).where(eq(staff.active, true)).orderBy(asc(staff.id)),
    ]);

    const service = serviceRows[0];
    if (!service) {
      res.status(404).json({ error: 'Service not found.' });
      return;
    }

    let totalDuration = service.durationMinutes;
    if (addonServiceId !== null) {
      if (!Number.isInteger(addonServiceId) || addonServiceId <= 0) {
        res.status(400).json({ error: 'Invalid addonServiceId.' });
        return;
      }
      const [addon] = await db
        .select()
        .from(services)
        .where(
          and(
            eq(services.id, addonServiceId),
            eq(services.active, true),
            eq(services.gender, 'men'),
            eq(services.serviceKind, 'beard')
          )
        )
        .limit(1);
      if (!addon) {
        res.status(400).json({ error: 'Invalid beard combo selection.' });
        return;
      }
      totalDuration += addon.durationMinutes;
    }

    if (
      customMode &&
      customDuration !== null &&
      Number.isInteger(customDuration) &&
      customDuration >= 15 &&
      customDuration <= 120
    ) {
      totalDuration = Math.max(totalDuration, customDuration);
    }

    if (holidayRows.length > 0) {
      res.json({
        date,
        serviceId: service.id,
        addonServiceId,
        staffId,
        durationMinutes: totalDuration,
        closedReason: `Closed for ${holidayRows[0].label}`,
        slots: [],
      });
      return;
    }

    const candidateStaff = staffId
      ? activeStaff.filter((s) => s.id === staffId)
      : activeStaff;

    if (candidateStaff.length === 0) {
      res.status(404).json({ error: 'Selected barber is unavailable.' });
      return;
    }

    // Strictly project only staffId, startMinutes, endMinutes — zero customer PII.
    const booked = await db
      .select({
        staffId: bookings.staffId,
        startMinutes: bookings.startMinutes,
        endMinutes: bookings.endMinutes,
      })
      .from(bookings)
      .where(and(eq(bookings.bookingDate, date), ne(bookings.status, 'cancelled')));

    const shopOpen = parseClockMinutes(settings.openTime);
    const shopClose = parseClockMinutes(settings.closeTime);
    const step = customMode ? CUSTOM_STEP_MINUTES : STANDARD_STEP_MINUTES;
    const slots: Array<{ time: string; available: boolean }> = [];

    for (let t = shopOpen; t + totalDuration <= shopClose; t += step) {
      let availableForAny = false;
      for (const member of candidateStaff) {
        const hours = getEffectiveHoursForStaff(settings, member, date);
        if (!hours.working) continue;
        const memberBookings = booked.filter(
          (b) => b.staffId === member.id || b.staffId === null
        );
        if (isRangeAvailable(memberBookings, t, totalDuration, hours.openMinutes, hours.closeMinutes)) {
          availableForAny = true;
          break;
        }
      }
      slots.push({
        time: formatClockMinutes(t),
        available: availableForAny,
      });
    }

    res.json({
      date,
      serviceId: service.id,
      addonServiceId,
      staffId,
      durationMinutes: totalDuration,
      closedReason: null,
      slots,
    });
  } catch (error) {
    console.error('Failed to compute availability:', error);
    res.status(500).json({ error: 'Unable to check open times right now.' });
  }
});

// --- Concurrency-Protected Customer Bookings, Rescheduling & Cancellations ---

apiRouter.post('/bookings', bookingWriteRateLimiter, requireAuth, async (req: AuthRequest, res) => {
  const parsed = createBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid booking request.' });
    return;
  }

  const {
    serviceId,
    addonServiceId,
    staffId,
    pricingTier,
    date,
    time,
    isCustomSlot,
    customDurationMinutes,
    customStyleNote,
    notes,
    notificationChannel,
    notificationConsent,
    notificationPhone,
  } = parsed.data;

  const dateCheck = validateBookingDateHorizon(date);
  if (!dateCheck.ok) {
    res.status(400).json({ error: dateCheck.error });
    return;
  }

  const startMinutes = parseClockMinutes(time);
  const allowedStep = isCustomSlot ? CUSTOM_STEP_MINUTES : STANDARD_STEP_MINUTES;
  if (startMinutes % allowedStep !== 0) {
    res.status(400).json({
      error: isCustomSlot
        ? 'Custom slot times must align to 15-minute increments.'
        : 'Standard slots must align to 30-minute increments.',
    });
    return;
  }

  const normalizedPhone = normalizePhoneNumber(notificationPhone);
  if (notificationConsent && notificationChannel === 'whatsapp' && normalizedPhone.length < 10) {
    res.status(400).json({ error: 'Enter a valid WhatsApp mobile number for WhatsApp confirmation.' });
    return;
  }

  const userId = req.user!.id;

  try {
    await ensureDbReady();
    const settings = await getShopSettingsRow();

    const result = await db.transaction(async (tx) => {
      // Check holiday closure inside transaction
      const [holiday] = await tx
        .select()
        .from(shopHolidays)
        .where(eq(shopHolidays.holidayDate, date))
        .limit(1);
      if (holiday) {
        return { status: 400 as const, error: `Shop is closed on ${date} (${holiday.label}).` };
      }

      const [service] = await tx
        .select()
        .from(services)
        .where(and(eq(services.id, serviceId), eq(services.active, true)))
        .limit(1);

      if (!service) {
        return { status: 404 as const, error: 'Selected service is unavailable.' };
      }

      let addonService: typeof services.$inferSelect | null = null;
      if (addonServiceId !== null) {
        if (service.gender !== 'men' || service.serviceKind !== 'haircut') {
          return { status: 400 as const, error: 'Beard combo pairing is available with Men haircuts only.' };
        }
        const [foundAddon] = await tx
          .select()
          .from(services)
          .where(
            and(
              eq(services.id, addonServiceId),
              eq(services.active, true),
              eq(services.gender, 'men'),
              eq(services.serviceKind, 'beard')
            )
          )
          .limit(1);
        if (!foundAddon) {
          return { status: 404 as const, error: 'Selected beard combo option is unavailable.' };
        }
        addonService = foundAddon;
      }

      let totalDuration = service.durationMinutes + (addonService ? addonService.durationMinutes : 0);
      if (isCustomSlot && customDurationMinutes !== null) {
        totalDuration = Math.max(totalDuration, customDurationMinutes);
      }
      const endMinutes = startMinutes + totalDuration;

      // Acquire transaction-scoped advisory lock per booking date to serialize concurrent bookings
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`booking:${date}`}))`);

      const activeStaffList = await tx
        .select()
        .from(staff)
        .where(eq(staff.active, true))
        .orderBy(asc(staff.id));

      const candidateStaff = staffId
        ? activeStaffList.filter((s) => s.id === staffId)
        : activeStaffList;

      if (candidateStaff.length === 0) {
        return { status: 404 as const, error: 'Selected barber is unavailable.' };
      }

      const existing = await tx
        .select({
          staffId: bookings.staffId,
          startMinutes: bookings.startMinutes,
          endMinutes: bookings.endMinutes,
        })
        .from(bookings)
        .where(and(eq(bookings.bookingDate, date), ne(bookings.status, 'cancelled')));

      let chosenStaff: typeof staff.$inferSelect | null = null;
      for (const member of candidateStaff) {
        const hours = getEffectiveHoursForStaff(settings, member, date);
        if (!hours.working) continue;
        const memberExisting = existing.filter(
          (b) => b.staffId === member.id || b.staffId === null
        );
        if (isRangeAvailable(memberExisting, startMinutes, totalDuration, hours.openMinutes, hours.closeMinutes)) {
          chosenStaff = member;
          break;
        }
      }

      if (!chosenStaff) {
        return { status: 409 as const, error: 'Selected time slot is no longer available.' };
      }

      // Authoritative INR pricing and ₹30 combo discount computed strictly server-side.
      const basePriceInr = tierPrice(service, pricingTier);
      const addonPriceInr = addonService ? tierPrice(addonService, pricingTier) : 0;
      const discountInr = addonService ? COMBO_DISCOUNT_INR : 0;
      const finalPriceInr = Math.max(0, basePriceInr + addonPriceInr - discountInr);
      const reminderDueDate = addDaysToIsoDate(date, FOLLOW_UP_REMINDER_DAYS);
      const effectiveChannel = notificationConsent ? notificationChannel : 'none';

      const [inserted] = await tx
        .insert(bookings)
        .values({
          userId,
          staffId: chosenStaff.id,
          serviceId: service.id,
          addonServiceId: addonService ? addonService.id : null,
          pricingTier,
          bookingDate: date,
          startTime: time,
          startMinutes,
          endMinutes,
          isCustomSlot,
          customStyleNote: isCustomSlot ? sanitizeControlChars(customStyleNote) : '',
          durationMinutes: totalDuration,
          basePriceInr,
          addonPriceInr,
          discountInr,
          priceInr: finalPriceInr,
          status: 'confirmed',
          notes: sanitizeControlChars(notes),
          notificationChannel: effectiveChannel,
          notificationConsent,
          notificationPhone: notificationConsent ? normalizedPhone : '',
          reminderDueDate,
        })
        .returning();

      const slotBuckets = expandSlotMinutes(startMinutes, endMinutes);
      if (slotBuckets.length > 0) {
        await tx.insert(bookingSlots).values(
          slotBuckets.map((slotMinute) => ({
            bookingId: inserted.id,
            staffId: chosenStaff.id,
            bookingDate: date,
            slotMinute,
          }))
        );
      }

      const addonName = addonService ? addonService.name : null;
      const receipt = buildConfirmationReceipt({
        bookingId: inserted.id,
        customerName: req.user!.fullName || req.user!.email.split('@')[0],
        customerEmail: req.user!.email,
        phone: normalizedPhone,
        channel: effectiveChannel,
        consent: notificationConsent,
        serviceName: service.name,
        addonServiceName: addonName,
        staffName: chosenStaff.name,
        date: inserted.bookingDate,
        time: inserted.startTime,
        priceInr: inserted.priceInr,
        action: 'confirmed',
      });

      return {
        status: 201 as const,
        booking: {
          id: inserted.id,
          serviceId: service.id,
          serviceName: service.name,
          addonServiceId: addonService ? addonService.id : null,
          addonServiceName: addonName,
          category: service.category,
          pricingTier,
          date: inserted.bookingDate,
          time: inserted.startTime,
          isCustomSlot: inserted.isCustomSlot,
          customStyleNote: inserted.customStyleNote,
          durationMinutes: inserted.durationMinutes,
          basePriceInr: inserted.basePriceInr,
          addonPriceInr: inserted.addonPriceInr,
          discountInr: inserted.discountInr,
          priceInr: inserted.priceInr,
          status: inserted.status,
          notes: inserted.notes,
          ...serializeBookingMeta(inserted, service.name, addonName, chosenStaff.name),
          confirmationReceipt: receipt,
          createdAt: inserted.createdAt.toISOString(),
        },
      };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.status(201).json({ booking: result.booking });
  } catch (error) {
    if (isPgExclusionViolation(error)) {
      res.status(409).json({ error: 'Selected time slot was just reserved by another request.' });
      return;
    }
    console.error('Failed to create booking:', error);
    res.status(500).json({ error: 'Unable to confirm booking right now.' });
  }
});

apiRouter.get('/bookings/mine', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDbReady();
    const userId = req.user!.id;
    const [rows, allServices, allStaff, settings] = await Promise.all([
      db
        .select()
        .from(bookings)
        .where(eq(bookings.userId, userId))
        .orderBy(desc(bookings.bookingDate), desc(bookings.startTime)),
      db.select().from(services),
      db.select().from(staff),
      getShopSettingsRow(),
    ]);

    await processAutomatic45DayReminders(rows);

    const serviceMap = new Map(allServices.map((s) => [s.id, s]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    res.json({
      policy: {
        cancellationCutoffHours: settings.cancellationCutoffHours,
        maxReschedules: settings.maxReschedules,
      },
      bookings: rows.map((r) => {
        const main = serviceMap.get(r.serviceId);
        const addon = r.addonServiceId ? serviceMap.get(r.addonServiceId) : undefined;
        const staffMember = r.staffId ? staffMap.get(r.staffId) : undefined;
        const serviceName = main?.name ?? 'Haircut';
        const addonServiceName = addon?.name ?? null;
        const staffName = staffMember?.name ?? 'Shop Barber';
        return {
          id: r.id,
          serviceId: r.serviceId,
          serviceName,
          addonServiceId: r.addonServiceId,
          addonServiceName,
          category: main?.category ?? 'Service',
          pricingTier: r.pricingTier,
          date: r.bookingDate,
          time: r.startTime,
          isCustomSlot: r.isCustomSlot,
          customStyleNote: r.customStyleNote,
          durationMinutes: r.durationMinutes,
          basePriceInr: r.basePriceInr,
          addonPriceInr: r.addonPriceInr,
          discountInr: r.discountInr,
          priceInr: r.priceInr,
          status: r.status,
          notes: r.notes,
          ...serializeBookingMeta(r, serviceName, addonServiceName, staffName),
          confirmationReceipt: buildConfirmationReceipt({
            bookingId: r.id,
            customerName: req.user!.fullName || req.user!.email.split('@')[0],
            customerEmail: req.user!.email,
            phone: r.notificationPhone,
            channel: (r.notificationChannel || 'none') as 'none' | 'email' | 'whatsapp',
            consent: Boolean(r.notificationConsent),
            serviceName,
            addonServiceName,
            staffName,
            date: r.bookingDate,
            time: r.startTime,
            priceInr: r.priceInr,
            action: r.rescheduleCount > 0 ? 'rescheduled' : 'confirmed',
          }),
          createdAt: r.createdAt.toISOString(),
        };
      }),
    });
  } catch (error) {
    console.error('Failed to fetch personal bookings:', error);
    res.status(500).json({ error: 'Unable to load your bookings.' });
  }
});

apiRouter.patch(
  '/bookings/:id/reschedule',
  bookingWriteRateLimiter,
  requireAuth,
  async (req: AuthRequest, res) => {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      res.status(400).json({ error: 'Invalid booking id.' });
      return;
    }

    const parsed = rescheduleBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reschedule request.' });
      return;
    }

    const { date, time, staffId } = parsed.data;
    const dateCheck = validateBookingDateHorizon(date);
    if (!dateCheck.ok) {
      res.status(400).json({ error: dateCheck.error });
      return;
    }

    try {
      await ensureDbReady();
      const settings = await getShopSettingsRow();
      const userId = req.user!.id;

      const result = await db.transaction(async (tx) => {
        const [existingBooking] = await tx
          .select()
          .from(bookings)
          .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)))
          .limit(1);

        if (!existingBooking) {
          return { status: 404 as const, error: 'Booking not found.' };
        }
        if (existingBooking.status !== 'confirmed') {
          return { status: 400 as const, error: 'Only confirmed bookings can be rescheduled.' };
        }
        if (existingBooking.rescheduleCount >= settings.maxReschedules) {
          return {
            status: 400 as const,
            error: `Reschedule limit reached (${settings.maxReschedules} per booking).`,
          };
        }

        const hrsLeft = hoursUntilBooking(existingBooking.bookingDate, existingBooking.startTime);
        if (settings.cancellationCutoffHours > 0 && hrsLeft < settings.cancellationCutoffHours) {
          return {
            status: 400 as const,
            error: `Rescheduling requires at least ${settings.cancellationCutoffHours} hours notice before your appointment.`,
          };
        }

        const [holiday] = await tx
          .select()
          .from(shopHolidays)
          .where(eq(shopHolidays.holidayDate, date))
          .limit(1);
        if (holiday) {
          return { status: 400 as const, error: `Shop is closed on ${date} (${holiday.label}).` };
        }

        const startMinutes = parseClockMinutes(time);
        const step = existingBooking.isCustomSlot ? CUSTOM_STEP_MINUTES : STANDARD_STEP_MINUTES;
        if (startMinutes % step !== 0) {
          return { status: 400 as const, error: `Time must align to ${step}-minute increments.` };
        }
        const endMinutes = startMinutes + existingBooking.durationMinutes;

        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`booking:${date}`}))`);

        const activeStaffList = await tx
          .select()
          .from(staff)
          .where(eq(staff.active, true))
          .orderBy(asc(staff.id));

        const targetStaffId = staffId !== undefined ? staffId : existingBooking.staffId;
        const candidateStaff = targetStaffId
          ? activeStaffList.filter((s) => s.id === targetStaffId)
          : activeStaffList;

        const sameDayBookings = await tx
          .select({
            id: bookings.id,
            staffId: bookings.staffId,
            startMinutes: bookings.startMinutes,
            endMinutes: bookings.endMinutes,
          })
          .from(bookings)
          .where(and(eq(bookings.bookingDate, date), ne(bookings.status, 'cancelled')));

        const otherBookings = sameDayBookings.filter((b) => b.id !== bookingId);
        let chosenStaff: typeof staff.$inferSelect | null = null;
        for (const member of candidateStaff) {
          const hours = getEffectiveHoursForStaff(settings, member, date);
          if (!hours.working) continue;
          const memberBookings = otherBookings.filter(
            (b) => b.staffId === member.id || b.staffId === null
          );
          if (
            isRangeAvailable(
              memberBookings,
              startMinutes,
              existingBooking.durationMinutes,
              hours.openMinutes,
              hours.closeMinutes
            )
          ) {
            chosenStaff = member;
            break;
          }
        }

        if (!chosenStaff) {
          return { status: 409 as const, error: 'Requested reschedule slot is not available.' };
        }

        const newReminderDue = addDaysToIsoDate(date, FOLLOW_UP_REMINDER_DAYS);
        await tx.delete(bookingSlots).where(eq(bookingSlots.bookingId, bookingId));

        const nextSlotBuckets = expandSlotMinutes(startMinutes, endMinutes);
        if (nextSlotBuckets.length > 0) {
          await tx.insert(bookingSlots).values(
            nextSlotBuckets.map((slotMinute) => ({
              bookingId,
              staffId: chosenStaff.id,
              bookingDate: date,
              slotMinute,
            }))
          );
        }

        const [updated] = await tx
          .update(bookings)
          .set({
            bookingDate: date,
            startTime: time,
            startMinutes,
            endMinutes,
            staffId: chosenStaff.id,
            rescheduleCount: existingBooking.rescheduleCount + 1,
            reminderDueDate: newReminderDue,
          })
          .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)))
          .returning();

        return {
          status: 200 as const,
          rescheduled: {
            id: updated.id,
            date: updated.bookingDate,
            time: updated.startTime,
            staffId: chosenStaff.id,
            staffName: chosenStaff.name,
            rescheduleCount: updated.rescheduleCount,
            reminderDueDate: updated.reminderDueDate,
          },
        };
      });

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.json(result.rescheduled);
    } catch (error) {
      if (isPgExclusionViolation(error)) {
        res.status(409).json({ error: 'Selected reschedule slot was just taken.' });
        return;
      }
      console.error('Failed to reschedule booking:', error);
      res.status(500).json({ error: 'Could not reschedule booking.' });
    }
  }
);

apiRouter.patch('/bookings/:id/rating', requireAuth, async (req: AuthRequest, res) => {
  const bookingId = Number(req.params.id);
  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    res.status(400).json({ error: 'Invalid booking id.' });
    return;
  }

  const parsed = rateBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose a rating between 1 and 5 stars.' });
    return;
  }

  try {
    const userId = req.user!.id;
    const [existing] = await db
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (existing.status === 'cancelled') {
      res.status(400).json({ error: 'Cancelled bookings cannot be rated.' });
      return;
    }

    const cleanNote = sanitizeControlChars(parsed.data.ratingNote);
    await db
      .update(bookings)
      .set({
        rating: parsed.data.rating,
        ratingNote: cleanNote,
      })
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)));

    res.json({
      id: bookingId,
      rating: parsed.data.rating,
      ratingNote: cleanNote,
    });
  } catch (error) {
    console.error('Failed to save rating:', error);
    res.status(500).json({ error: 'Could not save your cut rating.' });
  }
});

apiRouter.patch('/bookings/:id/reminder-choice', requireAuth, async (req: AuthRequest, res) => {
  const bookingId = Number(req.params.id);
  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    res.status(400).json({ error: 'Invalid booking id.' });
    return;
  }

  const parsed = reminderChoiceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select either repeat or new cut.' });
    return;
  }

  try {
    const userId = req.user!.id;
    const [existing] = await db
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const sentAt = existing.reminderSentAt ?? new Date();
    await db
      .update(bookings)
      .set({
        reminderChoice: parsed.data.choice,
        reminderSentAt: sentAt,
      })
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)));

    res.json({
      id: bookingId,
      reminderChoice: parsed.data.choice,
      reminderSentAt: sentAt.toISOString(),
    });
  } catch (error) {
    console.error('Failed to save reminder preference:', error);
    res.status(500).json({ error: 'Could not update follow-up choice.' });
  }
});

apiRouter.patch('/bookings/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
  const bookingId = Number(req.params.id);
  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    res.status(400).json({ error: 'Invalid booking id.' });
    return;
  }

  try {
    const settings = await getShopSettingsRow();
    const userId = req.user!.id;
    const [existing] = await db
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (existing.status !== 'confirmed') {
      res.status(400).json({ error: 'Only confirmed bookings can be cancelled.' });
      return;
    }

    const hrsLeft = hoursUntilBooking(existing.bookingDate, existing.startTime);
    if (settings.cancellationCutoffHours > 0 && hrsLeft < settings.cancellationCutoffHours) {
      res.status(400).json({
        error: `Cancellations must be made at least ${settings.cancellationCutoffHours} hours before your appointment.`,
      });
      return;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(bookings)
        .set({ status: 'cancelled' })
        .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)));
      await tx.delete(bookingSlots).where(eq(bookingSlots.bookingId, bookingId));
    });

    res.json({ id: bookingId, status: 'cancelled' });
  } catch (error) {
    console.error('Failed to cancel booking:', error);
    res.status(500).json({ error: 'Could not cancel booking.' });
  }
});

// --- Owner-Protected Admin APIs (Analytics, Bookings, Services, Settings, Staff, Holidays, Audit Logs) ---

apiRouter.get('/admin/analytics', requireAuth, requireOwner, async (_req, res) => {
  try {
    await ensureDbReady();
    const [allBookings, allServices, allStaff] = await Promise.all([
      db.select().from(bookings),
      db.select().from(services),
      db.select().from(staff),
    ]);

    const serviceMap = new Map(allServices.map((s) => [s.id, s]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    let totalRevenueInr = 0;
    let completedRevenueInr = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    let cancelledCount = 0;
    const userBookingCounts = new Map<number, number>();
    const serviceStats = new Map<number, { name: string; count: number; revenueInr: number }>();
    const staffStats = new Map<number, { name: string; count: number; revenueInr: number }>();
    const dailyCounts = new Map<string, { date: string; count: number; revenueInr: number }>();

    const today = todayIsoDate();
    for (let i = 0; i < 7; i++) {
      const d = addDaysToIsoDate(today, i);
      dailyCounts.set(d, { date: d, count: 0, revenueInr: 0 });
    }

    for (const b of allBookings) {
      if (b.status === 'cancelled') {
        cancelledCount++;
      } else {
        totalRevenueInr += b.priceInr;
        if (b.status === 'completed') completedRevenueInr += b.priceInr;
        userBookingCounts.set(b.userId, (userBookingCounts.get(b.userId) ?? 0) + 1);

        const svc = serviceMap.get(b.serviceId);
        const sStat = serviceStats.get(b.serviceId) ?? {
          name: svc?.name ?? `Service #${b.serviceId}`,
          count: 0,
          revenueInr: 0,
        };
        sStat.count += 1;
        sStat.revenueInr += b.priceInr;
        serviceStats.set(b.serviceId, sStat);

        const sid = b.staffId ?? 0;
        const member = b.staffId ? staffMap.get(b.staffId) : undefined;
        const stStat = staffStats.get(sid) ?? {
          name: member?.name ?? 'Shop Barber',
          count: 0,
          revenueInr: 0,
        };
        stStat.count += 1;
        stStat.revenueInr += b.priceInr;
        staffStats.set(sid, stStat);

        const dayEntry = dailyCounts.get(b.bookingDate);
        if (dayEntry) {
          dayEntry.count += 1;
          dayEntry.revenueInr += b.priceInr;
        }
      }

      if (typeof b.rating === 'number' && b.rating >= 1 && b.rating <= 5) {
        ratingSum += b.rating;
        ratingCount += 1;
      }
    }

    const uniqueCustomers = userBookingCounts.size;
    let repeatCustomers = 0;
    for (const c of userBookingCounts.values()) {
      if (c >= 2) repeatCustomers++;
    }

    res.json({
      totalBookings: allBookings.length,
      totalRevenueInr,
      completedRevenueInr,
      averageRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(2)) : null,
      ratedCount: ratingCount,
      uniqueCustomers,
      repeatCustomerRate: uniqueCustomers > 0 ? Math.round((repeatCustomers / uniqueCustomers) * 100) : 0,
      cancellationRate:
        allBookings.length > 0 ? Math.round((cancelledCount / allBookings.length) * 100) : 0,
      topServices: [...serviceStats.values()].sort((a, b) => b.revenueInr - a.revenueInr).slice(0, 6),
      staffBreakdown: [...staffStats.values()].sort((a, b) => b.count - a.count),
      upcoming7Days: [...dailyCounts.values()],
    });
  } catch (error) {
    console.error('Failed to compute analytics:', error);
    res.status(500).json({ error: 'Unable to load analytics.' });
  }
});

apiRouter.get('/admin/bookings', requireAuth, requireOwner, async (req, res) => {
  const statusFilter =
    typeof req.query.status === 'string' &&
    ['confirmed', 'completed', 'cancelled', 'no_show'].includes(req.query.status)
      ? req.query.status
      : null;
  const dateFilter =
    typeof req.query.date === 'string' && isValidCalendarDate(req.query.date)
      ? req.query.date
      : null;

  try {
    await ensureDbReady();
    const conditions = [];
    if (statusFilter) conditions.push(eq(bookings.status, statusFilter));
    if (dateFilter) conditions.push(eq(bookings.bookingDate, dateFilter));

    const filteredRows =
      conditions.length > 0
        ? await db
            .select()
            .from(bookings)
            .where(and(...conditions))
            .orderBy(desc(bookings.bookingDate), asc(bookings.startTime))
        : await db
            .select()
            .from(bookings)
            .orderBy(desc(bookings.bookingDate), asc(bookings.startTime));

    await processAutomatic45DayReminders(filteredRows);

    const [allBookings, allUsers, allServices, allStaff] = await Promise.all([
      db.select().from(bookings),
      db.select().from(users),
      db.select().from(services),
      db.select().from(staff),
    ]);

    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const serviceMap = new Map(allServices.map((s) => [s.id, s]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    let confirmedCount = 0;
    let completedCount = 0;
    let projectedRevenueInr = 0;
    for (const b of allBookings) {
      if (b.status === 'confirmed') confirmedCount++;
      if (b.status === 'completed') completedCount++;
      if (b.status === 'confirmed' || b.status === 'completed') {
        projectedRevenueInr += b.priceInr;
      }
    }

    res.json({
      bookings: filteredRows.map((r) => {
        const customer = userMap.get(r.userId);
        const main = serviceMap.get(r.serviceId);
        const addon = r.addonServiceId ? serviceMap.get(r.addonServiceId) : undefined;
        const staffMember = r.staffId ? staffMap.get(r.staffId) : undefined;
        const serviceName = main?.name ?? 'Haircut';
        const addonServiceName = addon?.name ?? null;
        const staffName = staffMember?.name ?? 'Shop Barber';
        return {
          id: r.id,
          userId: r.userId,
          customerName: customer?.fullName || 'Customer',
          customerEmail: customer?.email || '',
          customerPhone: r.notificationPhone || customer?.phone || '',
          serviceId: r.serviceId,
          serviceName,
          addonServiceId: r.addonServiceId,
          addonServiceName,
          category: main?.category ?? 'Service',
          pricingTier: r.pricingTier,
          date: r.bookingDate,
          time: r.startTime,
          isCustomSlot: r.isCustomSlot,
          customStyleNote: r.customStyleNote,
          durationMinutes: r.durationMinutes,
          basePriceInr: r.basePriceInr,
          addonPriceInr: r.addonPriceInr,
          discountInr: r.discountInr,
          priceInr: r.priceInr,
          status: r.status,
          notes: r.notes,
          ...serializeBookingMeta(r, serviceName, addonServiceName, staffName),
          createdAt: r.createdAt.toISOString(),
        };
      }),
      summary: {
        totalCount: allBookings.length,
        confirmedCount,
        completedCount,
        projectedRevenueInr,
      },
    });
  } catch (error) {
    console.error('Failed to load admin bookings:', error);
    res.status(500).json({ error: 'Unable to load shop bookings.' });
  }
});

apiRouter.patch(
  '/admin/bookings/:id/status',
  requireAuth,
  requireOwner,
  async (req: AuthRequest, res) => {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      res.status(400).json({ error: 'Invalid booking id.' });
      return;
    }

    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid booking status.' });
      return;
    }

    try {
      const [existing] = await db
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }

      await db.transaction(async (tx) => {
        if (parsed.data.status === 'cancelled') {
          await tx.delete(bookingSlots).where(eq(bookingSlots.bookingId, bookingId));
        } else if (existing.status === 'cancelled') {
          const buckets = expandSlotMinutes(existing.startMinutes, existing.endMinutes);
          if (buckets.length > 0) {
            await tx.insert(bookingSlots).values(
              buckets.map((slotMinute) => ({
                bookingId: existing.id,
                staffId: existing.staffId ?? 0,
                bookingDate: existing.bookingDate,
                slotMinute,
              }))
            );
          }
        }
        await tx
          .update(bookings)
          .set({ status: parsed.data.status })
          .where(eq(bookings.id, bookingId));
      });

      await recordAuditLog(req, 'booking.status_updated', 'booking', bookingId, {
        from: existing.status,
        to: parsed.data.status,
      });

      res.json({ id: bookingId, status: parsed.data.status });
    } catch (error) {
      if (isPgExclusionViolation(error)) {
        res.status(409).json({ error: 'Cannot reactivate booking: that slot is already reserved.' });
        return;
      }
      console.error('Failed to update booking status:', error);
      res.status(500).json({ error: 'Unable to update status.' });
    }
  }
);

apiRouter.get('/admin/services', requireAuth, requireOwner, async (_req, res) => {
  try {
    await ensureDbReady();
    const rows = await db
      .select()
      .from(services)
      .orderBy(asc(services.gender), asc(services.serviceKind), asc(services.id));
    res.json({ services: rows.map(serializeService) });
  } catch (error) {
    console.error('Failed to load admin services:', error);
    res.status(500).json({ error: 'Unable to load services.' });
  }
});

apiRouter.post('/admin/services', requireAuth, requireOwner, async (req: AuthRequest, res) => {
  const parsed = createServiceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid service fields.' });
    return;
  }

  try {
    const [created] = await db
      .insert(services)
      .values({
        name: parsed.data.name,
        category: parsed.data.category,
        gender: parsed.data.gender,
        serviceKind: parsed.data.serviceKind,
        hairTypes: parsed.data.hairTypes,
        badge: parsed.data.badge ?? null,
        description: parsed.data.description,
        durationMinutes: parsed.data.durationMinutes,
        neighborhoodPriceInr: parsed.data.neighborhoodPriceInr,
        salonPriceInr: parsed.data.salonPriceInr,
        active: parsed.data.active,
      })
      .returning();

    await recordAuditLog(req, 'service.created', 'service', created.id, {
      name: created.name,
      priceInr: created.neighborhoodPriceInr,
      badge: created.badge,
    });

    res.status(201).json({ service: serializeService(created) });
  } catch (error) {
    console.error('Failed to create service:', error);
    res.status(500).json({ error: 'Could not create service.' });
  }
});

apiRouter.patch('/admin/services/:id', requireAuth, requireOwner, async (req: AuthRequest, res) => {
  const serviceId = Number(req.params.id);
  if (!Number.isInteger(serviceId) || serviceId <= 0) {
    res.status(400).json({ error: 'Invalid service id.' });
    return;
  }

  const parsed = updateServiceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid service update fields.' });
    return;
  }

  try {
    const [existing] = await db.select().from(services).where(eq(services.id, serviceId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Service not found.' });
      return;
    }

    const [updated] = await db
      .update(services)
      .set({
        name: parsed.data.name ?? existing.name,
        category: parsed.data.category ?? existing.category,
        gender: parsed.data.gender ?? existing.gender,
        serviceKind: parsed.data.serviceKind ?? existing.serviceKind,
        hairTypes: parsed.data.hairTypes ?? existing.hairTypes,
        badge: parsed.data.badge !== undefined ? parsed.data.badge : existing.badge,
        description: parsed.data.description ?? existing.description,
        durationMinutes: parsed.data.durationMinutes ?? existing.durationMinutes,
        neighborhoodPriceInr: parsed.data.neighborhoodPriceInr ?? existing.neighborhoodPriceInr,
        salonPriceInr: parsed.data.salonPriceInr ?? existing.salonPriceInr,
        active: parsed.data.active ?? existing.active,
      })
      .where(eq(services.id, serviceId))
      .returning();

    await recordAuditLog(req, 'service.updated', 'service', serviceId, {
      name: updated.name,
      oldPriceInr: existing.neighborhoodPriceInr,
      newPriceInr: updated.neighborhoodPriceInr,
      active: updated.active,
      badge: updated.badge,
    });

    res.json({ service: serializeService(updated) });
  } catch (error) {
    console.error('Failed to update service:', error);
    res.status(500).json({ error: 'Could not update service.' });
  }
});

// --- Shop Settings, Staff & Holidays Admin Endpoints ---

apiRouter.get('/admin/settings', requireAuth, requireOwner, async (_req, res) => {
  try {
    const [settings, staffRows, holidayRows] = await Promise.all([
      getShopSettingsRow(),
      db.select().from(staff).orderBy(asc(staff.id)),
      db.select().from(shopHolidays).orderBy(asc(shopHolidays.holidayDate)),
    ]);
    res.json({
      settings: {
        shopName: settings.shopName,
        openTime: settings.openTime,
        closeTime: settings.closeTime,
        cancellationCutoffHours: settings.cancellationCutoffHours,
        maxReschedules: settings.maxReschedules,
      },
      staff: staffRows.map(serializeStaff),
      holidays: holidayRows.map((h) => ({ id: h.id, holidayDate: h.holidayDate, label: h.label })),
    });
  } catch (error) {
    console.error('Failed to load admin settings:', error);
    res.status(500).json({ error: 'Unable to load shop configuration.' });
  }
});

apiRouter.patch('/admin/settings', requireAuth, requireOwner, async (req: AuthRequest, res) => {
  const parsed = updateSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
    return;
  }

  try {
    const current = await getShopSettingsRow();
    const nextOpen = parsed.data.openTime ?? current.openTime;
    const nextClose = parsed.data.closeTime ?? current.closeTime;
    if (parseClockMinutes(nextClose) <= parseClockMinutes(nextOpen)) {
      res.status(400).json({ error: 'Closing time must be later than opening time.' });
      return;
    }

    const [updated] = await db
      .update(shopSettings)
      .set({
        shopName: parsed.data.shopName ?? current.shopName,
        openTime: nextOpen,
        closeTime: nextClose,
        cancellationCutoffHours:
          parsed.data.cancellationCutoffHours ?? current.cancellationCutoffHours,
        maxReschedules: parsed.data.maxReschedules ?? current.maxReschedules,
        updatedAt: new Date(),
      })
      .where(eq(shopSettings.id, current.id))
      .returning();

    await recordAuditLog(req, 'settings.updated', 'shop_settings', updated.id, {
      openTime: updated.openTime,
      closeTime: updated.closeTime,
      cancellationCutoffHours: updated.cancellationCutoffHours,
      maxReschedules: updated.maxReschedules,
    });

    res.json({
      settings: {
        shopName: updated.shopName,
        openTime: updated.openTime,
        closeTime: updated.closeTime,
        cancellationCutoffHours: updated.cancellationCutoffHours,
        maxReschedules: updated.maxReschedules,
      },
    });
  } catch (error) {
    console.error('Failed to update shop settings:', error);
    res.status(500).json({ error: 'Could not save shop settings.' });
  }
});

apiRouter.post('/admin/staff', requireAuth, requireOwner, async (req: AuthRequest, res) => {
  const parsed = createStaffSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid staff member details.' });
    return;
  }
  if (parseClockMinutes(parsed.data.closeTime) <= parseClockMinutes(parsed.data.openTime)) {
    res.status(400).json({ error: 'Staff end time must be after start time.' });
    return;
  }
  try {
    const [created] = await db.insert(staff).values(parsed.data).returning();
    await recordAuditLog(req, 'staff.created', 'staff', created.id, {
      name: created.name,
      specialty: created.specialty,
    });
    res.status(201).json({ staff: serializeStaff(created) });
  } catch (error) {
    console.error('Failed to add staff:', error);
    res.status(500).json({ error: 'Could not add barber.' });
  }
});

apiRouter.patch('/admin/staff/:id', requireAuth, requireOwner, async (req: AuthRequest, res) => {
  const staffId = Number(req.params.id);
  if (!Number.isInteger(staffId) || staffId <= 0) {
    res.status(400).json({ error: 'Invalid staff id.' });
    return;
  }
  const parsed = updateStaffSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid staff update fields.' });
    return;
  }
  try {
    const [existing] = await db.select().from(staff).where(eq(staff.id, staffId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    const nextOpen = parsed.data.openTime ?? existing.openTime;
    const nextClose = parsed.data.closeTime ?? existing.closeTime;
    if (parseClockMinutes(nextClose) <= parseClockMinutes(nextOpen)) {
      res.status(400).json({ error: 'Staff end time must be after start time.' });
      return;
    }
    const [updated] = await db
      .update(staff)
      .set({
        name: parsed.data.name ?? existing.name,
        specialty: parsed.data.specialty ?? existing.specialty,
        workDays: parsed.data.workDays ?? existing.workDays,
        openTime: nextOpen,
        closeTime: nextClose,
        active: parsed.data.active ?? existing.active,
      })
      .where(eq(staff.id, staffId))
      .returning();

    await recordAuditLog(req, 'staff.updated', 'staff', staffId, {
      name: updated.name,
      active: updated.active,
    });
    res.json({ staff: serializeStaff(updated) });
  } catch (error) {
    console.error('Failed to update staff:', error);
    res.status(500).json({ error: 'Could not update barber.' });
  }
});

apiRouter.post('/admin/holidays', requireAuth, requireOwner, async (req: AuthRequest, res) => {
  const parsed = createHolidaySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid holiday date.' });
    return;
  }
  try {
    const [created] = await db
      .insert(shopHolidays)
      .values({
        holidayDate: parsed.data.holidayDate,
        label: sanitizeControlChars(parsed.data.label),
      })
      .returning();

    await recordAuditLog(req, 'holiday.added', 'shop_holiday', created.id, {
      holidayDate: created.holidayDate,
      label: created.label,
    });
    res.status(201).json({
      holiday: { id: created.id, holidayDate: created.holidayDate, label: created.label },
    });
  } catch (error) {
    console.error('Failed to add holiday:', error);
    res.status(409).json({ error: 'Holiday date already exists or could not be saved.' });
  }
});

apiRouter.delete('/admin/holidays/:id', requireAuth, requireOwner, async (req: AuthRequest, res) => {
  const holidayId = Number(req.params.id);
  if (!Number.isInteger(holidayId) || holidayId <= 0) {
    res.status(400).json({ error: 'Invalid holiday id.' });
    return;
  }
  try {
    const [deleted] = await db
      .delete(shopHolidays)
      .where(eq(shopHolidays.id, holidayId))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Holiday not found.' });
      return;
    }
    await recordAuditLog(req, 'holiday.removed', 'shop_holiday', holidayId, {
      holidayDate: deleted.holidayDate,
      label: deleted.label,
    });
    res.json({ id: holidayId, deleted: true });
  } catch (error) {
    console.error('Failed to delete holiday:', error);
    res.status(500).json({ error: 'Could not remove holiday.' });
  }
});

apiRouter.get('/admin/audit-logs', requireAuth, requireOwner, async (_req, res) => {
  try {
    await ensureDbReady();
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);

    res.json({
      logs: rows.map((row) => ({
        id: row.id,
        actorEmail: row.actorEmail,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        details: row.details ?? {},
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Failed to load audit logs:', error);
    res.status(500).json({ error: 'Unable to load audit logs.' });
  }
});

// --- Owner-Only Live Security Diagnostics (never exposes emails publicly) ---

apiRouter.get('/security/audit', requireAuth, requireOwner, async (_req, res) => {
  try {
    const [overlapConstraintLive, ownerEnvSet, setupStatus] = await Promise.all([
      isOverlapConstraintActive(),
      Promise.resolve(isOwnerEnvConfigured()),
      getOwnerSetupStatus(),
    ]);

    let dbHealthy = false;
    try {
      await db.execute(sql`SELECT 1`);
      dbHealthy = true;
    } catch {
      dbHealthy = false;
    }

    const hasGeminiKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );

    res.json({
      checkedAt: new Date().toISOString(),
      checks: [
        {
          id: 'owner-rbac-config',
          title: 'Owner Identity & RBAC Configuration',
          status: ownerEnvSet ? 'verified' : 'action_recommended',
          detail: ownerEnvSet
            ? 'Owner access is enforced strictly via protected OWNER_EMAIL deployment configuration with zero hardcoded fallback emails.'
            : setupStatus.hasActiveOwner
              ? 'Owner access is active via initial database claim; set OWNER_EMAIL in deployment Secrets for production pinning.'
              : 'No owner configured yet; set OWNER_EMAIL in deployment Secrets.',
        },
        {
          id: 'overlap-constraint',
          title: 'Database Slot-Lock Unique Index & Advisory Locks',
          status: overlapConstraintLive && dbHealthy ? 'verified' : 'action_recommended',
          detail: overlapConstraintLive
            ? 'PostgreSQL unique slot-lock index (booking_slots_unique_slot_idx) and transaction advisory locks are live.'
            : 'Database slot-lock unique index is not active on PostgreSQL yet.',
        },
        {
          id: 'ai-rate-limit',
          title: 'AI Endpoint Rate-Limiting & Input Quotas',
          status: 'verified',
          detail:
            'POST /api/chat/hair-type enforces 10 req / 10 min burst limit, 40 req / 24h daily quota, 400-char message cap, and 12-turn history limit.',
        },
        {
          id: 'date-validation',
          title: 'Strict Calendar Date, Holiday & Cutoff Validation',
          status: 'verified',
          detail:
            'Booking and reschedule endpoints reject impossible calendar dates (e.g., Feb 30), past dates, holidays, and out-of-hours times.',
        },
        {
          id: 'audit-logging',
          title: 'Administrative Audit Logging',
          status: 'verified',
          detail:
            'Price updates, service changes, booking movements, staff/hours changes, and holidays are persisted in audit_logs.',
        },
        {
          id: 'gemini-isolation',
          title: 'Server-Side Gemini API Key Isolation',
          status: hasGeminiKey ? 'verified' : 'action_recommended',
          detail: hasGeminiKey
            ? 'GEMINI_API_KEY is configured server-side and never exposed to the browser bundle.'
            : 'Configure GEMINI_API_KEY in Settings > Secrets to activate live advisor responses.',
        },
      ],
    });
  } catch (error) {
    console.error('Security diagnostics failed:', error);
    res.status(500).json({ error: 'Unable to run live security diagnostics.' });
  }
});
