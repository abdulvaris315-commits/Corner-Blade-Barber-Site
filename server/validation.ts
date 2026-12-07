const DATE_FORMAT_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_FORMAT_RE = /^(\d{2}):(\d{2})$/;

export function todayIsoDate(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Strictly validates that an ISO date string (YYYY-MM-DD) represents a real Gregorian calendar date.
 * Rejects impossible dates such as 2026-02-30, 2025-02-29, or 2026-04-31.
 */
export function isValidCalendarDate(isoDate: string): boolean {
  const match = DATE_FORMAT_RE.exec(isoDate);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Strictly validates a 24-hour clock time string (HH:MM) in range 00:00 through 23:59.
 */
export function isValidClockTime(hhmm: string): boolean {
  const match = TIME_FORMAT_RE.exec(hhmm);
  if (!match) return false;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function parseClockMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function formatClockMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function dayOfWeekFromIso(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / (1000 * 60 * 60 * 24));
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function validateBookingDateHorizon(
  isoDate: string,
  maxDaysAhead = 90
): { ok: true } | { ok: false; error: string } {
  if (!isValidCalendarDate(isoDate)) {
    return { ok: false, error: 'Date must be a real calendar date (YYYY-MM-DD).' };
  }
  const today = todayIsoDate();
  const delta = diffDaysIso(today, isoDate);
  if (delta < 0) {
    return { ok: false, error: 'Cannot schedule bookings in the past.' };
  }
  if (delta > maxDaysAhead) {
    return { ok: false, error: `Bookings can be made up to ${maxDaysAhead} days in advance.` };
  }
  return { ok: true };
}

export function hoursUntilBooking(isoDate: string, hhmm: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  const bookingTime = new Date(y, m - 1, d, h, min, 0, 0).getTime();
  return (bookingTime - Date.now()) / (1000 * 60 * 60);
}

export function normalizePhoneNumber(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '').trim();
  if (!digits) return '';
  if (digits.startsWith('+')) return digits.slice(0, 16);
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits.slice(0, 15)}`;
}

export function sanitizeControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}
