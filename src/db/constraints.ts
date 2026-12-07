import { createPool } from './index.ts';

export const SLOT_BUCKET_MINUTES = 5;

export function expandSlotMinutes(startMinutes: number, endMinutes: number): number[] {
  const slots: number[] = [];
  const alignedStart = Math.floor(startMinutes / SLOT_BUCKET_MINUTES) * SLOT_BUCKET_MINUTES;
  for (let m = alignedStart; m < endMinutes; m += SLOT_BUCKET_MINUTES) {
    slots.push(m);
  }
  return slots;
}

let constraintPromise: Promise<void> | null = null;

async function syncBookingSlotLocks(): Promise<void> {
  const pool = createPool();

  // Ensure start_minutes and end_minutes are consistent on any legacy rows (pure DML)
  await pool.query(`
    UPDATE bookings
    SET
      start_minutes = (split_part(start_time, ':', 1)::int * 60 + split_part(start_time, ':', 2)::int),
      end_minutes = (split_part(start_time, ':', 1)::int * 60 + split_part(start_time, ':', 2)::int + duration_minutes)
    WHERE start_time ~ '^\\d{2}:\\d{2}$'
      AND (
        start_minutes <> (split_part(start_time, ':', 1)::int * 60 + split_part(start_time, ':', 2)::int)
        OR end_minutes <> (split_part(start_time, ':', 1)::int * 60 + split_part(start_time, ':', 2)::int + duration_minutes)
      );
  `);

  // Backfill booking_slots for any existing active bookings that don't yet have slot locks
  await pool.query(`
    INSERT INTO booking_slots (booking_id, staff_id, booking_date, slot_minute)
    SELECT
      b.id,
      COALESCE(b.staff_id, 0),
      b.booking_date,
      gs.slot_minute
    FROM bookings b
    CROSS JOIN LATERAL generate_series(
      (b.start_minutes / ${SLOT_BUCKET_MINUTES}) * ${SLOT_BUCKET_MINUTES},
      b.end_minutes - 1,
      ${SLOT_BUCKET_MINUTES}
    ) AS gs(slot_minute)
    WHERE b.status <> 'cancelled'
      AND b.end_minutes > b.start_minutes
    ON CONFLICT (staff_id, booking_date, slot_minute) DO NOTHING;
  `);
}

export async function ensureOverlapConstraint(): Promise<void> {
  if (!constraintPromise) {
    constraintPromise = syncBookingSlotLocks().catch((err) => {
      constraintPromise = null;
      throw err;
    });
  }
  await constraintPromise;
}

export async function isOverlapConstraintActive(): Promise<boolean> {
  try {
    const pool = createPool();
    const res = await pool.query<{ exists: boolean }>(`
      SELECT EXISTS (
        SELECT 1
        FROM pg_indexes
        WHERE indexname = 'booking_slots_unique_slot_idx'
      ) AS exists;
    `);
    return Boolean(res.rows[0]?.exists);
  } catch {
    return false;
  }
}
