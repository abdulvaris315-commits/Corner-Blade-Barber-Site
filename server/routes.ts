import { Router } from 'express';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../src/db/index.ts';
import { bookings, services, users } from '../src/db/schema.ts';
import { COMBO_DISCOUNT_INR, ensureCatalogSeeded } from '../src/db/catalog.ts';
import { getConfiguredOwnerEmail, requireAuth, requireOwner } from '../src/middleware/auth.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { runHairTypeChat } from './gemini.ts';

export const apiRouter = Router();

const SHOP_OPEN_MINUTES = 9 * 60;
const SHOP_CLOSE_MINUTES = 20 * 60;
const STANDARD_STEP_MINUTES = 30;
const CUSTOM_STEP_MINUTES = 15;
const FOLLOW_UP_REMINDER_DAYS = 45;

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^\d{2}:\d{2}$/;

const hairTypeEnum = z.enum(['straight', 'wavy', 'curly', 'coily', 'thin']);
const genderEnum = z.enum(['men', 'women', 'kids']);
const serviceKindEnum = z.enum(['haircut', 'beard']);
const badgeEnum = z.enum(['HOT', 'TRENDING']).nullable();
const pricingTierEnum = z.enum(['neighborhood', 'salon']);

// Accepts IDs, tier, and custom slot preferences only — never raw rupee amounts.
const createBookingSchema = z.object({
  serviceId: z.coerce.number().int().positive(),
  addonServiceId: z.coerce.number().int().positive().nullable().optional().default(null),
  pricingTier: pricingTierEnum.optional().default('neighborhood'),
  date: z.string().regex(dateRegex, 'Date must be YYYY-MM-DD'),
  time: z.string().regex(timeRegex, 'Time must be HH:MM'),
  isCustomSlot: z.boolean().optional().default(false),
  customDurationMinutes: z.coerce.number().int().min(15).max(120).nullable().optional().default(null),
  customStyleNote: z.string().trim().max(240).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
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

const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(600),
  gender: genderEnum.optional().default('men'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'model']),
        text: z.string().max(1200),
      })
    )
    .max(20)
    .optional()
    .default([]),
});

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function todayIsoDate(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / (1000 * 60 * 60 * 24));
}

function buildFollowUpMessage(serviceName: string, addonServiceName: string | null): string {
  const cutLabel = addonServiceName ? `${serviceName} + ${addonServiceName}` : serviceName;
  return `It's been ${FOLLOW_UP_REMINDER_DAYS} days since your ${cutLabel}. Would you like to book the same previous cut again or try a new style?`;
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

function tierPrice(service: typeof services.$inferSelect, tier: 'neighborhood' | 'salon'): number {
  return tier === 'salon' ? service.salonPriceInr : service.neighborhoodPriceInr;
}

function isSlotAvailable(
  existing: Array<{ startTime: string; durationMinutes: number }>,
  candidateStart: number,
  duration: number
): boolean {
  const candidateEnd = candidateStart + duration;
  if (candidateStart < SHOP_OPEN_MINUTES || candidateEnd > SHOP_CLOSE_MINUTES) {
    return false;
  }
  for (const b of existing) {
    const bStart = parseMinutes(b.startTime);
    const bEnd = bStart + b.durationMinutes;
    if (candidateStart < bEnd && bStart < candidateEnd) {
      return false;
    }
  }
  return true;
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
  addonServiceName: string | null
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
    rating: r.rating ?? null,
    ratingNote: r.ratingNote ?? '',
    reminderDueDate,
    reminderSentAt: r.reminderSentAt ? r.reminderSentAt.toISOString() : null,
    reminderChoice: r.reminderChoice || '',
    reminderStatus,
    daysUntilReminder: Math.max(0, daysUntilReminder),
    reminderMessage: buildFollowUpMessage(serviceName, addonServiceName),
  };
}

apiRouter.get('/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

apiRouter.post('/chat/hair-type', async (req, res) => {
  const parsed = chatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid message for the hair-type advisor.' });
    return;
  }

  try {
    const result = await runHairTypeChat(
      parsed.data.history,
      parsed.data.message,
      parsed.data.gender
    );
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

apiRouter.get('/services', async (_req, res) => {
  try {
    await ensureCatalogSeeded();
    const rows = await db
      .select()
      .from(services)
      .where(eq(services.active, true))
      .orderBy(asc(services.id));

    res.json({
      services: rows.map(serializeService),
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
  const customMode = req.query.custom === 'true';
  const customDuration = req.query.customDurationMinutes ? Number(req.query.customDurationMinutes) : null;

  if (!dateRegex.test(date) || !Number.isInteger(serviceId) || serviceId <= 0) {
    res.status(400).json({ error: 'Provide a valid date (YYYY-MM-DD) and serviceId.' });
    return;
  }

  try {
    await ensureCatalogSeeded();

    const serviceRows = await db
      .select()
      .from(services)
      .where(and(eq(services.id, serviceId), eq(services.active, true)))
      .limit(1);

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
      const addonRows = await db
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
      if (!addonRows[0]) {
        res.status(400).json({ error: 'Invalid beard combo selection.' });
        return;
      }
      totalDuration += addonRows[0].durationMinutes;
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

    // Strictly project only startTime & durationMinutes — zero customer PII.
    const booked = await db
      .select({
        startTime: bookings.startTime,
        durationMinutes: bookings.durationMinutes,
      })
      .from(bookings)
      .where(and(eq(bookings.bookingDate, date), ne(bookings.status, 'cancelled')));

    const step = customMode ? CUSTOM_STEP_MINUTES : STANDARD_STEP_MINUTES;
    const slots: Array<{ time: string; available: boolean }> = [];
    for (let t = SHOP_OPEN_MINUTES; t + totalDuration <= SHOP_CLOSE_MINUTES; t += step) {
      slots.push({
        time: formatMinutes(t),
        available: isSlotAvailable(booked, t, totalDuration),
      });
    }

    res.json({
      date,
      serviceId: service.id,
      addonServiceId,
      durationMinutes: totalDuration,
      slots,
    });
  } catch (error) {
    console.error('Failed to compute availability:', error);
    res.status(500).json({ error: 'Unable to check open times right now.' });
  }
});

apiRouter.post('/bookings', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid booking request.' });
    return;
  }

  const {
    serviceId,
    addonServiceId,
    pricingTier,
    date,
    time,
    isCustomSlot,
    customDurationMinutes,
    customStyleNote,
    notes,
  } = parsed.data;

  const userId = req.user!.id;
  const startMinutes = parseMinutes(time);
  const allowedStep = isCustomSlot ? CUSTOM_STEP_MINUTES : STANDARD_STEP_MINUTES;

  if (Number.isNaN(startMinutes) || startMinutes % allowedStep !== 0) {
    res.status(400).json({
      error: isCustomSlot
        ? 'Custom slot times must align to 15-minute increments.'
        : 'Standard slots must align to 30-minute increments.',
    });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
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

      const existing = await tx
        .select({
          startTime: bookings.startTime,
          durationMinutes: bookings.durationMinutes,
        })
        .from(bookings)
        .where(and(eq(bookings.bookingDate, date), ne(bookings.status, 'cancelled')));

      if (!isSlotAvailable(existing, startMinutes, totalDuration)) {
        return { status: 409 as const, error: 'Selected time slot is no longer available.' };
      }

      // Authoritative INR pricing and ₹30 combo discount computed strictly server-side.
      const basePriceInr = tierPrice(service, pricingTier);
      const addonPriceInr = addonService ? tierPrice(addonService, pricingTier) : 0;
      const discountInr = addonService ? COMBO_DISCOUNT_INR : 0;
      const finalPriceInr = Math.max(0, basePriceInr + addonPriceInr - discountInr);
      const reminderDueDate = addDaysToIsoDate(date, FOLLOW_UP_REMINDER_DAYS);

      const [inserted] = await tx
        .insert(bookings)
        .values({
          userId,
          serviceId: service.id,
          addonServiceId: addonService ? addonService.id : null,
          pricingTier,
          bookingDate: date,
          startTime: time,
          isCustomSlot,
          customStyleNote: isCustomSlot ? customStyleNote : '',
          durationMinutes: totalDuration,
          basePriceInr,
          addonPriceInr,
          discountInr,
          priceInr: finalPriceInr,
          status: 'confirmed',
          notes,
          reminderDueDate,
        })
        .returning();

      const addonName = addonService ? addonService.name : null;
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
          ...serializeBookingMeta(inserted, service.name, addonName),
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
    console.error('Failed to create booking:', error);
    res.status(500).json({ error: 'Unable to confirm booking right now.' });
  }
});

apiRouter.get('/bookings/mine', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const rows = await db
      .select()
      .from(bookings)
      .where(eq(bookings.userId, userId))
      .orderBy(desc(bookings.bookingDate), desc(bookings.startTime));

    await processAutomatic45DayReminders(rows);

    const allServices = await db.select().from(services);
    const serviceMap = new Map(allServices.map((s) => [s.id, s]));

    res.json({
      bookings: rows.map((r) => {
        const main = serviceMap.get(r.serviceId);
        const addon = r.addonServiceId ? serviceMap.get(r.addonServiceId) : undefined;
        const serviceName = main?.name ?? 'Haircut';
        const addonServiceName = addon?.name ?? null;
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
          ...serializeBookingMeta(r, serviceName, addonServiceName),
          createdAt: r.createdAt.toISOString(),
        };
      }),
    });
  } catch (error) {
    console.error('Failed to fetch personal bookings:', error);
    res.status(500).json({ error: 'Unable to load your bookings.' });
  }
});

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

    await db
      .update(bookings)
      .set({
        rating: parsed.data.rating,
        ratingNote: parsed.data.ratingNote,
      })
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)));

    res.json({
      id: bookingId,
      rating: parsed.data.rating,
      ratingNote: parsed.data.ratingNote,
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

    await db
      .update(bookings)
      .set({ status: 'cancelled' })
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)));

    res.json({ id: bookingId, status: 'cancelled' });
  } catch (error) {
    console.error('Failed to cancel booking:', error);
    res.status(500).json({ error: 'Could not cancel booking.' });
  }
});

apiRouter.get('/admin/bookings', requireAuth, requireOwner, async (req, res) => {
  const statusFilter =
    typeof req.query.status === 'string' &&
    ['confirmed', 'completed', 'cancelled', 'no_show'].includes(req.query.status)
      ? req.query.status
      : null;
  const dateFilter =
    typeof req.query.date === 'string' && dateRegex.test(req.query.date) ? req.query.date : null;

  try {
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

    const [allBookings, allUsers, allServices] = await Promise.all([
      db.select().from(bookings),
      db.select().from(users),
      db.select().from(services),
    ]);

    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const serviceMap = new Map(allServices.map((s) => [s.id, s]));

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
        const serviceName = main?.name ?? 'Haircut';
        const addonServiceName = addon?.name ?? null;
        return {
          id: r.id,
          userId: r.userId,
          customerName: customer?.fullName || 'Customer',
          customerEmail: customer?.email || '',
          customerPhone: customer?.phone || '',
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
          ...serializeBookingMeta(r, serviceName, addonServiceName),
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

apiRouter.patch('/admin/bookings/:id/status', requireAuth, requireOwner, async (req, res) => {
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
    const updated = await db
      .update(bookings)
      .set({ status: parsed.data.status })
      .where(eq(bookings.id, bookingId))
      .returning({ id: bookings.id });

    if (updated.length === 0) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    res.json({ id: bookingId, status: parsed.data.status });
  } catch (error) {
    console.error('Failed to update booking status:', error);
    res.status(500).json({ error: 'Unable to update status.' });
  }
});

apiRouter.get('/admin/services', requireAuth, requireOwner, async (_req, res) => {
  try {
    await ensureCatalogSeeded();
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

apiRouter.post('/admin/services', requireAuth, requireOwner, async (req, res) => {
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

    res.status(201).json({ service: serializeService(created) });
  } catch (error) {
    console.error('Failed to create service:', error);
    res.status(500).json({ error: 'Could not create service.' });
  }
});

apiRouter.patch('/admin/services/:id', requireAuth, requireOwner, async (req, res) => {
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

    res.json({ service: serializeService(updated) });
  } catch (error) {
    console.error('Failed to update service:', error);
    res.status(500).json({ error: 'Could not update service.' });
  }
});

apiRouter.get('/security/audit', (_req, res) => {
  const ownerEmail = getConfiguredOwnerEmail();
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  res.json({
    checks: [
      {
        id: 'firebase-rbac',
        title: 'Firebase Google Auth & Server RBAC',
        status: 'verified',
        detail: `All protected routes verify Firebase ID tokens via Firebase Admin SDK on the server. Owner endpoints require role = owner (assigned to ${ownerEmail}) and return HTTP 403 for customers.`,
      },
      {
        id: 'cloudsql-orm',
        title: 'Cloud SQL PostgreSQL & Parameterized Drizzle ORM',
        status: 'verified',
        detail:
          'Application data persists in Cloud SQL for PostgreSQL via Drizzle ORM with parameterized queries and connection pooling.',
      },
      {
        id: 'idor',
        title: 'Private Data & User Scoping',
        status: 'verified',
        detail:
          'Customer booking reads, cut ratings, reminder responses, and cancellations enforce WHERE user_id = req.user.id on the server.',
      },
      {
        id: 'pii-availability',
        title: 'PII-Free Public Availability & Custom Slot Validation',
        status: 'verified',
        detail:
          'Public /api/availability selects only start_time and duration_minutes to compute both standard 30-min and custom 15-min haircut slots without customer PII.',
      },
      {
        id: 'server-pricing',
        title: 'Authoritative Server-Side INR Pricing & Combo Discounts',
        status: 'verified',
        detail:
          'POST /api/bookings accepts only serviceId, optional addonServiceId, pricingTier, and slot info—never raw rupee amounts. Authoritative INR rates and ₹30 combo discounts are calculated inside a PostgreSQL transaction.',
      },
      {
        id: 'gemini-isolation',
        title: 'Server-Side Gemini API Isolation',
        status: hasGeminiKey ? 'verified' : 'action_recommended',
        detail: hasGeminiKey
          ? 'Hair-type chatbot calls Gemini (gemini-4-hydrogen) exclusively from server routes using process.env.GEMINI_API_KEY.'
          : 'Hair-type chatbot runs server-side only; configure GEMINI_API_KEY in Settings > Secrets to activate live responses.',
      },
    ],
  });
});
