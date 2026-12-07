import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, CalendarClock, ExternalLink, Mail, MessageCircle, RefreshCw, Scissors, Star } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  formatDateLabel,
  formatInr,
  formatTime12h,
  getUpcomingDates,
  statusColorClass,
  statusLabel,
} from '../lib/format';
import type {
  AuthUser,
  AvailabilityResponse,
  CustomerBooking,
  ShopSettings,
  StaffMember,
} from '../types';

interface MyBookingsViewProps {
  user: AuthUser | null;
  token: string | null;
  staff: StaffMember[];
  settings: ShopSettings;
  onRequireAuth: () => void;
  onGoToBook: () => void;
  onRepeatPreviousCut: (booking: CustomerBooking) => void;
  onTryNewCut: () => void;
}

export function MyBookingsView({
  user,
  token,
  staff,
  settings,
  onRequireAuth,
  onGoToBook,
  onRepeatPreviousCut,
  onTryNewCut,
}: MyBookingsViewProps) {
  const upcomingDates = useMemo(() => getUpcomingDates(10), []);
  const [bookings, setBookings] = useState<CustomerBooking[]>([]);
  const [policy, setPolicy] = useState({
    cancellationCutoffHours: settings.cancellationCutoffHours,
    maxReschedules: settings.maxReschedules,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);

  // Reschedule drawer state
  const [rescheduleBookingId, setRescheduleBookingId] = useState<number | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>(upcomingDates[0]);
  const [rescheduleStaffId, setRescheduleStaffId] = useState<number | null>(null);
  const [rescheduleAvailability, setRescheduleAvailability] = useState<AvailabilityResponse | null>(null);
  const [loadingRescheduleSlots, setLoadingRescheduleSlots] = useState(false);
  const [rescheduleTime, setRescheduleTime] = useState<string | null>(null);
  const [submittingReschedule, setSubmittingReschedule] = useState(false);

  // Per-booking rating drafts
  const [ratingDrafts, setRatingDrafts] = useState<Record<number, { stars: number; note: string }>>({});
  const [savingRatingId, setSavingRatingId] = useState<number | null>(null);
  const [savedRatingId, setSavedRatingId] = useState<number | null>(null);
  const [respondingReminderId, setRespondingReminderId] = useState<number | null>(null);

  const loadBookings = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.myBookings(token);
      setBookings(res.bookings);
      if (res.policy) {
        setPolicy(res.policy);
      }
      const drafts: Record<number, { stars: number; note: string }> = {};
      for (const b of res.bookings) {
        drafts[b.id] = {
          stars: b.rating ?? 0,
          note: b.ratingNote ?? '',
        };
      }
      setRatingDrafts(drafts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load bookings.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const activeRescheduleBooking = useMemo(
    () => bookings.find((b) => b.id === rescheduleBookingId) ?? null,
    [bookings, rescheduleBookingId]
  );

  useEffect(() => {
    if (!activeRescheduleBooking || !rescheduleDate) {
      setRescheduleAvailability(null);
      return;
    }
    let cancelled = false;
    setLoadingRescheduleSlots(true);
    setRescheduleTime(null);
    api
      .availability(rescheduleDate, activeRescheduleBooking.serviceId, {
        addonServiceId: activeRescheduleBooking.addonServiceId,
        staffId: rescheduleStaffId,
        custom: activeRescheduleBooking.isCustomSlot,
        customDurationMinutes: activeRescheduleBooking.isCustomSlot
          ? activeRescheduleBooking.durationMinutes
          : null,
      })
      .then((res) => {
        if (!cancelled) setRescheduleAvailability(res);
      })
      .catch(() => {
        if (!cancelled) setRescheduleAvailability(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingRescheduleSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRescheduleBooking, rescheduleDate, rescheduleStaffId]);

  const activeReminderBooking = useMemo(() => {
    const eligible = bookings.filter((b) => b.reminderStatus !== 'not_applicable');
    const dueOrSent = eligible.find((b) => b.reminderStatus === 'sent' || b.reminderStatus === 'due');
    return dueOrSent ?? eligible[0] ?? null;
  }, [bookings]);

  function openReschedule(booking: CustomerBooking) {
    if (rescheduleBookingId === booking.id) {
      setRescheduleBookingId(null);
      return;
    }
    setRescheduleBookingId(booking.id);
    setRescheduleDate(upcomingDates.includes(booking.date) ? booking.date : upcomingDates[0]);
    setRescheduleStaffId(booking.staffId);
    setRescheduleTime(null);
    setError(null);
  }

  async function handleConfirmReschedule(booking: CustomerBooking) {
    if (!token || !rescheduleTime) return;
    setSubmittingReschedule(true);
    setError(null);
    try {
      await api.rescheduleMyBooking(token, booking.id, {
        date: rescheduleDate,
        time: rescheduleTime,
        staffId: rescheduleStaffId,
      });
      setRescheduleBookingId(null);
      await loadBookings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reschedule booking.');
    } finally {
      setSubmittingReschedule(false);
    }
  }

  async function handleCancel(id: number) {
    if (!token) return;
    setCancellingId(id);
    setError(null);
    try {
      await api.cancelMyBooking(token, id);
      setBookings((prev) =>
        prev.map((b) =>
          b.id === id ? { ...b, status: 'cancelled', reminderStatus: 'not_applicable' } : b
        )
      );
      if (rescheduleBookingId === id) {
        setRescheduleBookingId(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not cancel booking.');
    } finally {
      setCancellingId(null);
    }
  }

  async function handleSaveRating(bookingId: number) {
    if (!token) return;
    const draft = ratingDrafts[bookingId];
    if (!draft || draft.stars < 1 || draft.stars > 5) {
      setError('Select between 1 and 5 stars to rate your cut.');
      return;
    }
    setSavingRatingId(bookingId);
    setError(null);
    try {
      const res = await api.rateMyBooking(token, bookingId, {
        rating: draft.stars,
        ratingNote: draft.note,
      });
      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId ? { ...b, rating: res.rating, ratingNote: res.ratingNote } : b
        )
      );
      setSavedRatingId(bookingId);
      setTimeout(() => setSavedRatingId((prev) => (prev === bookingId ? null : prev)), 2000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your rating.');
    } finally {
      setSavingRatingId(null);
    }
  }

  async function handleReminderAction(booking: CustomerBooking, choice: 'repeat' | 'new') {
    if (token) {
      setRespondingReminderId(booking.id);
      try {
        const res = await api.setReminderChoice(token, booking.id, choice);
        setBookings((prev) =>
          prev.map((b) =>
            b.id === booking.id
              ? {
                  ...b,
                  reminderChoice: res.reminderChoice,
                  reminderSentAt: res.reminderSentAt,
                  reminderStatus: 'sent',
                }
              : b
          )
        );
      } catch {
        // Proceed with navigation even if background preference fails
      } finally {
        setRespondingReminderId(null);
      }
    }
    if (choice === 'repeat') {
      onRepeatPreviousCut(booking);
    } else {
      onTryNewCut();
    }
  }

  if (!user || !token) {
    return (
      <section className="mx-auto max-w-xl px-4 py-14 sm:px-6">
        <div className="glass-panel rounded-2xl p-8 text-center">
          <h1 className="font-display text-2xl font-semibold text-[#F4F3EF]">
            Your bookings are private
          </h1>
          <p className="mt-2 text-sm text-[#A4A096]">
            Sign in with Google to view appointments, reschedule slots, rate your haircuts, and receive 45-day follow-up reminders.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-5 min-h-[44px] rounded-lg bg-[#C5A059] px-5 py-2.5 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#D4B26C] cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </section>
    );
  }

  const customerDisplayName = user.fullName.trim() || user.email.split('@')[0];

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-3 border-b border-white/10 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#F4F3EF]">
            My bookings
          </h1>
          <p className="mt-1 text-sm text-[#A4A096]">
            Showing appointments scoped to {customerDisplayName}.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToBook}
          className="min-h-[42px] self-start rounded-lg bg-[#C5A059] px-4 py-2 text-xs font-semibold text-[#111113] transition-colors hover:bg-[#D4B26C] whitespace-nowrap cursor-pointer sm:self-auto"
        >
          New booking
        </button>
      </div>

      {/* 45-Day Automatic Customer Follow-Up Card */}
      {activeReminderBooking && (
        <div className="glass-panel rounded-2xl border border-[#C5A059]/35 p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#C5A059]/18 text-[#C5A059]">
                <Bell className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-[#F4F3EF]">
                  45-Day Cut Follow-Up Reminder
                </h2>
                <p className="font-mono text-[11px] text-[#A4A096]">
                  {activeReminderBooking.reminderStatus === 'sent' ||
                  activeReminderBooking.reminderStatus === 'due'
                    ? `Auto-message sent · 45 days since ${formatDateLabel(activeReminderBooking.date)}`
                    : `Auto-message scheduled for ${formatDateLabel(activeReminderBooking.reminderDueDate)} (in ${activeReminderBooking.daysUntilReminder} days)`}
                </p>
              </div>
            </div>

            {activeReminderBooking.reminderChoice && (
              <span className="rounded-md border border-emerald-400/35 bg-emerald-400/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-300">
                Selected:{' '}
                {activeReminderBooking.reminderChoice === 'repeat' ? 'Previous cut' : 'New style'}
              </span>
            )}
          </div>

          <p className="rounded-xl border border-white/8 bg-black/35 px-4 py-3 text-xs leading-relaxed text-[#E2DFD7] sm:text-sm">
            “{activeReminderBooking.reminderMessage}”
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={respondingReminderId === activeReminderBooking.id}
              onClick={() => handleReminderAction(activeReminderBooking, 'repeat')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#C5A059] px-4 py-2 text-xs font-semibold text-[#111113] transition-colors hover:bg-[#D4B26C] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Repeat previous cut ({activeReminderBooking.serviceName})
            </button>
            <button
              type="button"
              disabled={respondingReminderId === activeReminderBooking.id}
              onClick={() => handleReminderAction(activeReminderBooking, 'new')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-[#F4F3EF] transition-colors hover:border-[#C5A059]/60 hover:bg-white/[0.1] disabled:opacity-50 cursor-pointer"
            >
              <Scissors className="h-3.5 w-3.5 text-[#C5A059]" />
              Try a new cut
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-rose-400">
          {error}
        </p>
      )}

      <div className="space-y-4">
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="glass-card h-28 animate-pulse rounded-xl" />
            ))}
          </div>
        ) : bookings.length === 0 ? (
          <div className="glass-panel rounded-2xl p-10 text-center">
            <p className="text-sm font-semibold text-[#F4F3EF]">No bookings yet</p>
            <p className="mt-1 text-sm text-[#A4A096]">
              Your confirmed appointments, cut ratings, and 45-day reminders will appear here.
            </p>
            <button
              type="button"
              onClick={onGoToBook}
              className="mt-4 min-h-[42px] rounded-lg bg-[#C5A059] px-4 py-2 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] cursor-pointer"
            >
              Browse haircuts
            </button>
          </div>
        ) : (
          bookings.map((booking) => {
            const draft = ratingDrafts[booking.id] ?? {
              stars: booking.rating ?? 0,
              note: booking.ratingNote ?? '',
            };
            const canRate = booking.status !== 'cancelled';
            const canReschedule =
              booking.status === 'confirmed' && booking.rescheduleCount < policy.maxReschedules;
            const isRescheduling = rescheduleBookingId === booking.id;

            return (
              <article key={booking.id} className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-[#F4F3EF]">
                        {booking.serviceName}
                        {booking.addonServiceName ? ` + ${booking.addonServiceName}` : ''}
                      </h3>
                      <span
                        className={`rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-semibold ${statusColorClass(booking.status)}`}
                      >
                        {statusLabel(booking.status)}
                      </span>
                      {booking.rescheduleCount > 0 && (
                        <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-[#A4A096]">
                          Rescheduled {booking.rescheduleCount}/{policy.maxReschedules}
                        </span>
                      )}
                    </div>

                    <p className="font-mono text-xs text-[#A4A096] tabular-nums">
                      #{booking.id} · {formatDateLabel(booking.date)} · {formatTime12h(booking.time)} ·{' '}
                      {booking.staffName} · {booking.durationMinutes} min
                      {booking.isCustomSlot ? ' · Custom slot' : ''}
                      {booking.discountInr > 0 ? ` · Saved ${formatInr(booking.discountInr)}` : ''}
                    </p>

                    {(booking.customStyleNote || booking.notes) && (
                      <p className="text-xs text-[#C8C4BA]">
                        {[booking.customStyleNote, booking.notes].filter(Boolean).join(' · ')}
                      </p>
                    )}

                    {booking.reminderStatus !== 'not_applicable' && (
                      <p className="pt-0.5 text-xs text-[#C5A059]">
                        {booking.reminderStatus === 'sent' || booking.reminderStatus === 'due'
                          ? '45-day reminder ready — repeat this cut or switch to a new style.'
                          : `45-day auto reminder scheduled for ${formatDateLabel(booking.reminderDueDate)} (in ${booking.daysUntilReminder} days).`}
                      </p>
                    )}

                    {booking.confirmationReceipt?.consentRecorded && booking.status === 'confirmed' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1.5">
                        {booking.confirmationReceipt.whatsappUrl && (
                          <a
                            href={booking.confirmationReceipt.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-400/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-400/20"
                          >
                            <MessageCircle className="h-3 w-3" />
                            WhatsApp Confirmation
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                        {booking.confirmationReceipt.mailtoUrl && (
                          <a
                            href={booking.confirmationReceipt.mailtoUrl}
                            className="inline-flex items-center gap-1 rounded-md border border-[#C5A059]/35 bg-[#C5A059]/12 px-2.5 py-1 text-[11px] font-semibold text-[#E6C57F] hover:bg-[#C5A059]/20"
                          >
                            <Mail className="h-3 w-3" />
                            Email Receipt
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-col sm:items-end">
                    <span className="font-mono text-base font-semibold text-[#C5A059] tabular-nums">
                      {formatInr(booking.priceInr)}
                    </span>
                    <div className="flex flex-wrap items-center gap-3">
                      {canReschedule && (
                        <button
                          type="button"
                          onClick={() => openReschedule(booking)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#C5A059] hover:underline cursor-pointer"
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          {isRescheduling ? 'Close' : 'Reschedule'}
                        </button>
                      )}
                      {booking.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => onRepeatPreviousCut(booking)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#C5A059] hover:underline cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Book again
                        </button>
                      )}
                      {booking.status === 'confirmed' && (
                        <button
                          type="button"
                          disabled={cancellingId === booking.id}
                          onClick={() => handleCancel(booking.id)}
                          className="text-xs font-semibold text-rose-400 hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          {cancellingId === booking.id ? 'Cancelling...' : 'Cancel'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline Reschedule Panel */}
                {isRescheduling && (
                  <div className="rounded-xl border border-[#C5A059]/35 bg-black/40 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#F4F3EF]">
                        Reschedule appointment #{booking.id} ({policy.maxReschedules - booking.rescheduleCount} left)
                      </p>
                      {staff.length > 0 && (
                        <select
                          aria-label="Choose barber for reschedule"
                          value={rescheduleStaffId ?? ''}
                          onChange={(e) =>
                            setRescheduleStaffId(e.target.value ? Number(e.target.value) : null)
                          }
                          className="glass-input rounded-lg px-2.5 py-1 text-xs"
                        >
                          <option value="">Any available barber</option>
                          {staff.map((barber) => (
                            <option key={barber.id} value={barber.id}>
                              {barber.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {upcomingDates.map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setRescheduleDate(d)}
                          className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                            rescheduleDate === d
                              ? 'bg-[#C5A059] text-[#111113] font-semibold'
                              : 'border border-white/10 bg-white/[0.04] text-[#C8C4BA] hover:border-[#C5A059]/60'
                          }`}
                        >
                          {formatDateLabel(d)}
                        </button>
                      ))}
                    </div>

                    {loadingRescheduleSlots ? (
                      <p className="text-xs text-[#A4A096]">Checking open slots...</p>
                    ) : rescheduleAvailability?.closedReason ? (
                      <p className="text-xs text-rose-300">{rescheduleAvailability.closedReason}</p>
                    ) : rescheduleAvailability && rescheduleAvailability.slots.length > 0 ? (
                      <div className="grid max-h-40 grid-cols-3 gap-1.5 overflow-y-auto sm:grid-cols-6">
                        {rescheduleAvailability.slots.map((slot) => (
                          <button
                            key={slot.time}
                            type="button"
                            disabled={!slot.available}
                            onClick={() => setRescheduleTime(slot.time)}
                            className={`min-h-[34px] rounded-lg px-2 py-1 font-mono text-[11px] tabular-nums ${
                              !slot.available
                                ? 'bg-white/[0.03] text-white/25 line-through cursor-not-allowed'
                                : rescheduleTime === slot.time
                                  ? 'bg-[#C5A059] text-[#111113] font-semibold cursor-pointer'
                                  : 'border border-white/10 bg-white/[0.04] text-[#F4F3EF] hover:border-[#C5A059]/60 cursor-pointer'
                            }`}
                          >
                            {formatTime12h(slot.time)}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#8E8A80]">No open times for this date.</p>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setRescheduleBookingId(null)}
                        className="rounded-lg border border-white/12 px-3 py-1.5 text-xs font-medium text-[#A4A096] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!rescheduleTime || submittingReschedule}
                        onClick={() => handleConfirmReschedule(booking)}
                        className="rounded-lg bg-[#C5A059] px-4 py-1.5 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] disabled:opacity-45 cursor-pointer"
                      >
                        {submittingReschedule ? 'Saving...' : 'Confirm new time'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Rate your cut section */}
                {canRate && (
                  <div className="border-t border-white/8 pt-3.5">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-xs font-semibold text-[#F4F3EF]">
                          Rate this cut:
                        </span>
                        <div
                          className="flex items-center gap-1"
                          role="group"
                          aria-label={`Star rating for booking ${booking.id}`}
                        >
                          {[1, 2, 3, 4, 5].map((starValue) => {
                            const filled = starValue <= draft.stars;
                            return (
                              <button
                                key={starValue}
                                type="button"
                                onClick={() =>
                                  setRatingDrafts((prev) => ({
                                    ...prev,
                                    [booking.id]: { ...draft, stars: starValue },
                                  }))
                                }
                                aria-label={`Rate ${starValue} out of 5 stars`}
                                className="rounded-md p-1 transition-transform hover:scale-110 cursor-pointer"
                              >
                                <Star
                                  className={`h-4 w-4 ${
                                    filled
                                      ? 'fill-[#C5A059] text-[#C5A059]'
                                      : 'text-white/25 hover:text-[#C5A059]/70'
                                  }`}
                                />
                              </button>
                            );
                          })}
                        </div>
                        {draft.stars > 0 && (
                          <span className="font-mono text-xs text-[#C5A059] tabular-nums">
                            {draft.stars}/5
                          </span>
                        )}
                      </div>

                      <div className="flex flex-1 items-center gap-2 md:max-w-md">
                        <input
                          type="text"
                          maxLength={240}
                          value={draft.note}
                          onChange={(e) =>
                            setRatingDrafts((prev) => ({
                              ...prev,
                              [booking.id]: { ...draft, note: e.target.value },
                            }))
                          }
                          placeholder="Add a quick note on your cut..."
                          aria-label={`Review note for booking ${booking.id}`}
                          className="glass-input min-h-[38px] flex-1 rounded-lg px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={savingRatingId === booking.id || draft.stars < 1}
                          onClick={() => handleSaveRating(booking.id)}
                          className="min-h-[38px] shrink-0 rounded-lg bg-[#C5A059] px-3.5 py-1.5 text-xs font-semibold text-[#111113] transition-colors hover:bg-[#D4B26C] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                        >
                          {savingRatingId === booking.id
                            ? 'Saving...'
                            : savedRatingId === booking.id
                              ? 'Rated'
                              : booking.rating
                                ? 'Update'
                                : 'Save rating'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
