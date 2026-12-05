import { useCallback, useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { Bell, ShieldCheck, Star } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { auth, googleAuthProvider } from '../lib/firebase';
import { formatDateLabel, formatInr, formatTime12h, statusColorClass } from '../lib/format';
import type {
  AdminBooking,
  AdminBookingsSummary,
  AuthUser,
  BookingStatus,
  GenderGroup,
  HairType,
  ServiceItem,
  ServiceKind,
  StyleBadge,
} from '../types';

interface OwnerConsoleViewProps {
  user: AuthUser | null;
  token: string | null;
  onSignOut: () => void;
  onServicesChanged: () => void;
}

type OwnerTab = 'bookings' | 'services';

export function OwnerConsoleView({
  user,
  token,
  onSignOut,
  onServicesChanged,
}: OwnerConsoleViewProps) {
  const [tab, setTab] = useState<OwnerTab>('bookings');
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [summary, setSummary] = useState<AdminBookingsSummary | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [genderFilter, setGenderFilter] = useState<'all' | GenderGroup>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<string | null>(null);

  // New service form state (no prefilled demo examples)
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newGender, setNewGender] = useState<GenderGroup>('men');
  const [newKind, setNewKind] = useState<ServiceKind>('haircut');
  const [newBadge, setNewBadge] = useState<string>('');
  const [newDescription, setNewDescription] = useState('');
  const [newDuration, setNewDuration] = useState('');
  const [newPriceInr, setNewPriceInr] = useState('');
  const [creatingService, setCreatingService] = useState(false);

  const [drafts, setDrafts] = useState<Record<number, { price: string; badge: string }>>({});
  const [savingServiceId, setSavingServiceId] = useState<number | null>(null);
  const [savedNoticeId, setSavedNoticeId] = useState<number | null>(null);

  const isOwner = Boolean(user && user.role === 'owner' && token);

  const loadAdminData = useCallback(async () => {
    if (!isOwner || !token) return;
    setLoading(true);
    setError(null);
    try {
      const [bookingsRes, servicesRes] = await Promise.all([
        api.adminBookings(token, { status: statusFilter, date: dateFilter || undefined }),
        api.adminServices(token),
      ]);
      setBookings(bookingsRes.bookings);
      setSummary(bookingsRes.summary);
      setServices(servicesRes.services);
      const nextDrafts: Record<number, { price: string; badge: string }> = {};
      for (const s of servicesRes.services) {
        nextDrafts[s.id] = {
          price: String(s.neighborhoodPriceInr),
          badge: s.badge ?? '',
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load admin data.');
    } finally {
      setLoading(false);
    }
  }, [isOwner, token, statusFilter, dateFilter]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  async function handleOwnerGoogleSignIn() {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleVerifyForbidden() {
    if (!token) return;
    setProbeResult('Checking GET /api/admin/bookings...');
    try {
      await api.adminBookings(token);
      setProbeResult('HTTP 200 — Owner access verified.');
    } catch (err) {
      if (err instanceof ApiError) {
        setProbeResult(`HTTP ${err.status} — ${err.message}`);
      } else {
        setProbeResult('Request failed.');
      }
    }
  }

  async function handleStatusChange(bookingId: number, status: BookingStatus) {
    if (!token) return;
    setError(null);
    try {
      await api.adminUpdateBookingStatus(token, bookingId, status);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update booking movement.');
    }
  }

  async function handleSaveService(service: ServiceItem) {
    if (!token) return;
    const draft = drafts[service.id];
    if (!draft) return;
    const priceInr = Math.round(Number(draft.price));
    if (!Number.isFinite(priceInr) || priceInr < 20) {
      setError('Enter a valid INR rate of at least ₹20.');
      return;
    }
    const badge: StyleBadge =
      draft.badge === 'HOT' || draft.badge === 'TRENDING' ? draft.badge : null;

    setSavingServiceId(service.id);
    setError(null);
    try {
      const res = await api.adminUpdateService(token, service.id, {
        neighborhoodPriceInr: priceInr,
        salonPriceInr: priceInr,
        badge,
      });
      setServices((prev) => prev.map((s) => (s.id === service.id ? res.service : s)));
      setSavedNoticeId(service.id);
      setTimeout(() => setSavedNoticeId((prev) => (prev === service.id ? null : prev)), 1800);
      onServicesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update service rate.');
    } finally {
      setSavingServiceId(null);
    }
  }

  async function handleToggleServiceActive(service: ServiceItem) {
    if (!token) return;
    setSavingServiceId(service.id);
    setError(null);
    try {
      const res = await api.adminUpdateService(token, service.id, { active: !service.active });
      setServices((prev) => prev.map((s) => (s.id === service.id ? res.service : s)));
      onServicesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not toggle service visibility.');
    } finally {
      setSavingServiceId(null);
    }
  }

  async function handleCreateService(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    const priceInr = Math.round(Number(newPriceInr));
    const durationMinutes = Number(newDuration);
    if (!Number.isFinite(priceInr) || priceInr < 20) {
      setError('Price must be at least ₹20.');
      return;
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes < 10) {
      setError('Duration must be at least 10 minutes.');
      return;
    }
    const badge: StyleBadge = newBadge === 'HOT' || newBadge === 'TRENDING' ? newBadge : null;
    const defaultHairTypes: HairType[] = ['straight', 'wavy', 'curly', 'coily', 'thin'];

    setCreatingService(true);
    setError(null);
    try {
      const res = await api.adminCreateService(token, {
        name: newName,
        category: newCategory,
        gender: newGender,
        serviceKind: newGender === 'men' ? newKind : 'haircut',
        hairTypes: defaultHairTypes,
        badge,
        description: newDescription,
        durationMinutes,
        neighborhoodPriceInr: priceInr,
        salonPriceInr: priceInr,
        active: true,
      });
      setServices((prev) => [...prev, res.service]);
      setDrafts((prev) => ({
        ...prev,
        [res.service.id]: {
          price: String(res.service.neighborhoodPriceInr),
          badge: res.service.badge ?? '',
        },
      }));
      setNewName('');
      setNewCategory('');
      setNewDuration('');
      setNewPriceInr('');
      setNewDescription('');
      onServicesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create service.');
    } finally {
      setCreatingService(false);
    }
  }

  const visibleServices =
    genderFilter === 'all' ? services : services.filter((s) => s.gender === genderFilter);
  const ownerDisplayName = user ? user.fullName.trim() || user.email.split('@')[0] : '';

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-3 border-b border-white/10 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#C5A059]">
            Owner Operations
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#F4F3EF]">
            Admin Panel
          </h1>
          <p className="mt-1 text-sm text-[#A4A096]">
            Manage authoritative INR haircut prices, style badges, ratings, and client appointment movements.
          </p>
        </div>

        {isOwner && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/12 px-3 py-1.5 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              {ownerDisplayName}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-lg border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-[#F4F3EF] hover:border-[#C5A059]/60 cursor-pointer"
            >
              Sign out
            </button>
          </div>
        )}
      </div>

      {user && user.role !== 'owner' ? (
        <div className="glass-panel mx-auto max-w-xl rounded-2xl p-6 sm:p-8 space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#F4F3EF]">
            Owner authorization required
          </h2>
          <p className="text-sm text-[#A4A096]">
            Signed in as <span className="font-semibold text-[#F4F3EF]">{ownerDisplayName}</span> (customer role). Admin endpoints enforce server-side owner verification and return HTTP 403 for non-owner accounts.
          </p>

          {probeResult && (
            <p className="rounded-lg border border-white/10 bg-black/40 px-3.5 py-2.5 font-mono text-xs text-[#E2DFD7]">
              {probeResult}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleVerifyForbidden}
              className="min-h-[42px] rounded-lg border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-[#F4F3EF] hover:border-[#C5A059]/60 cursor-pointer whitespace-nowrap"
            >
              Test server 403 check
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[42px] rounded-lg bg-[#C5A059] px-4 py-2 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] cursor-pointer whitespace-nowrap"
            >
              Sign out to switch account
            </button>
          </div>
        </div>
      ) : !isOwner ? (
        <div className="glass-panel mx-auto max-w-md rounded-2xl p-6 sm:p-8 space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#F4F3EF]">Owner sign in</h2>
          <p className="text-sm text-[#A4A096]">
            Sign in with the shop owner Google account to update INR service prices, add cuts, and manage booking statuses.
          </p>

          {authError && (
            <p role="alert" className="text-xs font-medium text-rose-400">
              {authError}
            </p>
          )}

          <button
            type="button"
            disabled={authSubmitting}
            onClick={handleOwnerGoogleSignIn}
            className="min-h-[46px] w-full rounded-lg bg-[#C5A059] px-4 py-2.5 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#D4B26C] disabled:opacity-60 cursor-pointer"
          >
            {authSubmitting ? 'Signing in...' : 'Continue with Google (Owner)'}
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Owner metrics bar */}
          {summary && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="glass-panel rounded-xl p-4">
                <p className="text-xs text-[#A4A096]">Total bookings</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-[#F4F3EF] tabular-nums">
                  {summary.totalCount}
                </p>
              </div>
              <div className="glass-panel rounded-xl p-4">
                <p className="text-xs text-[#A4A096]">Confirmed</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-[#E3C179] tabular-nums">
                  {summary.confirmedCount}
                </p>
              </div>
              <div className="glass-panel rounded-xl p-4">
                <p className="text-xs text-[#A4A096]">Completed</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                  {summary.completedCount}
                </p>
              </div>
              <div className="glass-panel rounded-xl border border-[#C5A059]/35 p-4">
                <p className="text-xs text-[#A4A096]">Confirmed + completed</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-[#C5A059] tabular-nums">
                  {formatInr(summary.projectedRevenueInr)}
                </p>
              </div>
            </div>
          )}

          {/* Switcher */}
          <div className="glass-segment inline-flex items-center gap-1 rounded-lg p-1">
            <button
              type="button"
              onClick={() => setTab('bookings')}
              className={`min-h-[38px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'bookings' ? 'bg-[#C5A059] text-[#111113]' : 'text-[#A4A096] hover:text-[#F4F3EF]'
              }`}
            >
              Booking movements
            </button>
            <button
              type="button"
              onClick={() => setTab('services')}
              className={`min-h-[38px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'services' ? 'bg-[#C5A059] text-[#111113]' : 'text-[#A4A096] hover:text-[#F4F3EF]'
              }`}
            >
              Prices & services ({services.length})
            </button>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-rose-400">
              {error}
            </p>
          )}

          {tab === 'bookings' ? (
            <div className="glass-panel overflow-hidden rounded-2xl">
              <div className="flex flex-col gap-3 border-b border-white/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="glass-segment inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg p-1">
                  {(['all', 'confirmed', 'completed', 'cancelled', 'no_show'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold capitalize transition-colors whitespace-nowrap cursor-pointer ${
                        statusFilter === st
                          ? 'bg-[#C5A059] text-[#111113]'
                          : 'text-[#A4A096] hover:text-[#F4F3EF]'
                      }`}
                    >
                      {st === 'no_show' ? 'No-show' : st}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    aria-label="Filter bookings by date"
                    className="glass-input min-h-[38px] rounded-lg px-3 py-1 text-xs"
                  />
                  {dateFilter && (
                    <button
                      type="button"
                      onClick={() => setDateFilter('')}
                      className="text-xs font-semibold text-[#A4A096] hover:text-[#F4F3EF] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {loading ? (
                <div className="space-y-2.5 p-5">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-12 animate-pulse rounded-lg bg-white/8" />
                  ))}
                </div>
              ) : bookings.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#A4A096]">
                  No real bookings recorded yet for this filter.
                </div>
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="divide-y divide-white/8 md:hidden">
                    {bookings.map((b) => (
                      <div key={b.id} className="space-y-2.5 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-[#F4F3EF]">{b.customerName}</p>
                            <p className="text-xs text-[#8E8A80]">{b.customerEmail}</p>
                          </div>
                          <span className="font-mono text-sm font-semibold text-[#C5A059] tabular-nums">
                            {formatInr(b.priceInr)}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-[#F4F3EF]">
                          {b.serviceName}
                          {b.addonServiceName ? ` + ${b.addonServiceName}` : ''}
                        </p>
                        {b.rating && (
                          <p className="inline-flex items-center gap-1 text-xs text-[#C5A059]">
                            <Star className="h-3 w-3 fill-[#C5A059]" />
                            {b.rating}/5{b.ratingNote ? ` · ${b.ratingNote}` : ''}
                          </p>
                        )}
                        {b.reminderStatus !== 'not_applicable' && (
                          <p className="inline-flex items-center gap-1 text-[11px] text-[#A4A096]">
                            <Bell className="h-3 w-3 text-[#C5A059]" />
                            45d reminder:{' '}
                            {b.reminderStatus === 'sent' || b.reminderStatus === 'due'
                              ? 'Sent'
                              : formatDateLabel(b.reminderDueDate)}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="font-mono text-xs text-[#A4A096] tabular-nums">
                            {formatDateLabel(b.date)} · {formatTime12h(b.time)}
                          </span>
                          <select
                            aria-label={`Movement status for booking ${b.id}`}
                            value={b.status}
                            onChange={(e) => handleStatusChange(b.id, e.target.value as BookingStatus)}
                            className={`glass-input min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${statusColorClass(b.status)}`}
                          >
                            <option value="confirmed">Confirmed</option>
                            <option value="completed">Completed</option>
                            <option value="cancelled">Cancelled</option>
                            <option value="no_show">No-show</option>
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-white/10 bg-black/30 text-xs font-semibold text-[#A4A096]">
                        <tr>
                          <th className="px-4 py-3">Client</th>
                          <th className="px-4 py-3">Service & Rating</th>
                          <th className="px-4 py-3">Schedule & 45d Auto</th>
                          <th className="px-4 py-3 text-right">Amount</th>
                          <th className="px-4 py-3 text-right">Movement</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/8">
                        {bookings.map((b) => (
                          <tr key={b.id} className="hover:bg-white/[0.03]">
                            <td className="px-4 py-3.5">
                              <p className="font-semibold text-[#F4F3EF]">{b.customerName}</p>
                              <p className="text-xs text-[#8E8A80]">
                                {b.customerEmail}
                                {b.customerPhone ? ` · ${b.customerPhone}` : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              <p className="font-medium text-[#F4F3EF]">
                                {b.serviceName}
                                {b.addonServiceName ? ` + ${b.addonServiceName}` : ''}
                              </p>
                              <p className="text-xs text-[#8E8A80] tabular-nums">
                                #{b.id} · {b.durationMinutes} min
                                {b.isCustomSlot ? ' · Custom slot' : ''}
                                {b.discountInr > 0 ? ` · -${formatInr(b.discountInr)} combo` : ''}
                              </p>
                              {(b.customStyleNote || b.notes) && (
                                <p className="mt-0.5 text-xs text-[#C8C4BA]">
                                  {[b.customStyleNote, b.notes].filter(Boolean).join(' · ')}
                                </p>
                              )}
                              {b.rating && (
                                <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#C5A059]">
                                  <Star className="h-3 w-3 fill-[#C5A059]" />
                                  {b.rating}/5{b.ratingNote ? ` · "${b.ratingNote}"` : ''}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <p className="font-mono text-xs text-[#F4F3EF] tabular-nums">
                                {formatDateLabel(b.date)} · {formatTime12h(b.time)}
                              </p>
                              {b.reminderStatus !== 'not_applicable' && (
                                <p className="mt-0.5 text-[11px] text-[#A4A096]">
                                  45d reminder:{' '}
                                  <span className="text-[#C5A059]">
                                    {b.reminderStatus === 'sent' || b.reminderStatus === 'due'
                                      ? 'Sent'
                                      : formatDateLabel(b.reminderDueDate)}
                                  </span>
                                  {b.reminderChoice
                                    ? ` · ${b.reminderChoice === 'repeat' ? 'Repeat' : 'New cut'}`
                                    : ''}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-[#C5A059] tabular-nums whitespace-nowrap">
                              {formatInr(b.priceInr)}
                            </td>
                            <td className="px-4 py-3.5 text-right whitespace-nowrap">
                              <select
                                aria-label={`Movement status for booking ${b.id}`}
                                value={b.status}
                                onChange={(e) => handleStatusChange(b.id, e.target.value as BookingStatus)}
                                className={`glass-input rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${statusColorClass(b.status)}`}
                              >
                                <option value="confirmed">Confirmed</option>
                                <option value="completed">Completed</option>
                                <option value="cancelled">Cancelled</option>
                                <option value="no_show">No-show</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* Authoritative INR Price Editor */}
              <div className="glass-panel overflow-hidden rounded-2xl lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/30 px-4 py-3">
                  <span className="text-xs font-semibold text-[#F4F3EF]">
                    Authoritative INR pricing ({visibleServices.length})
                  </span>
                  <div className="glass-segment inline-flex items-center gap-1 rounded-lg p-0.5">
                    {(['all', 'men', 'women', 'kids'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGenderFilter(g)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize cursor-pointer ${
                          genderFilter === g ? 'bg-[#C5A059] text-[#111113]' : 'text-[#A4A096]'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-white/8 max-h-[540px] overflow-y-auto">
                  {visibleServices.map((s) => {
                    const draft = drafts[s.id] ?? {
                      price: String(s.neighborhoodPriceInr),
                      badge: s.badge ?? '',
                    };
                    return (
                      <div
                        key={s.id}
                        className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#F4F3EF]">
                            #{s.id} {s.name}{' '}
                            <span className="text-xs font-normal text-[#8E8A80]">
                              · {s.gender} · {s.durationMinutes} min · {s.active ? 'Active' : 'Hidden'}
                            </span>
                          </p>
                          <p className="text-xs text-[#A4A096] truncate">{s.description}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <label className="flex items-center gap-1.5 text-xs font-medium text-[#A4A096]">
                            <span>₹</span>
                            <input
                              type="number"
                              min="20"
                              aria-label={`INR price for ${s.name}`}
                              value={draft.price}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [s.id]: { ...draft, price: e.target.value },
                                }))
                              }
                              className="glass-input min-h-[36px] w-20 rounded-lg px-2.5 py-1 font-mono text-xs tabular-nums"
                            />
                          </label>
                          <select
                            aria-label={`Badge for ${s.name}`}
                            value={draft.badge}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [s.id]: { ...draft, badge: e.target.value },
                              }))
                            }
                            className="glass-input min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer"
                          >
                            <option value="">No tag</option>
                            <option value="HOT">HOT</option>
                            <option value="TRENDING">TRENDING</option>
                          </select>
                          <button
                            type="button"
                            disabled={savingServiceId === s.id}
                            onClick={() => handleSaveService(s)}
                            className="min-h-[36px] rounded-lg bg-[#C5A059] px-3 py-1 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] disabled:opacity-50 cursor-pointer"
                          >
                            {savedNoticeId === s.id ? 'Saved' : 'Save'}
                          </button>
                          <button
                            type="button"
                            disabled={savingServiceId === s.id}
                            onClick={() => handleToggleServiceActive(s)}
                            className="min-h-[36px] rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-[#F4F3EF] hover:border-[#C5A059]/60 cursor-pointer"
                          >
                            {s.active ? 'Hide' : 'Show'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Add Service Form (clean, zero sample placeholders) */}
              <form
                onSubmit={handleCreateService}
                className="glass-panel rounded-2xl p-5 space-y-3.5 lg:col-span-4"
              >
                <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">Add service</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="svc-name">
                    Style / service name
                  </label>
                  <input
                    id="svc-name"
                    type="text"
                    required
                    minLength={2}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Service name"
                    className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-3 py-1.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="svc-gender">
                      Gender
                    </label>
                    <select
                      id="svc-gender"
                      value={newGender}
                      onChange={(e) => setNewGender(e.target.value as GenderGroup)}
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="men">Men</option>
                      <option value="women">Women</option>
                      <option value="kids">Kids</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="svc-kind">
                      Type
                    </label>
                    <select
                      id="svc-kind"
                      disabled={newGender !== 'men'}
                      value={newGender === 'men' ? newKind : 'haircut'}
                      onChange={(e) => setNewKind(e.target.value as ServiceKind)}
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-2.5 py-1.5 text-xs disabled:opacity-50"
                    >
                      <option value="haircut">Haircut</option>
                      <option value="beard">Beard</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="svc-cat">
                      Category
                    </label>
                    <input
                      id="svc-cat"
                      type="text"
                      required
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      placeholder="Category"
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="svc-badge">
                      Badge
                    </label>
                    <select
                      id="svc-badge"
                      value={newBadge}
                      onChange={(e) => setNewBadge(e.target.value)}
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="">None</option>
                      <option value="HOT">HOT</option>
                      <option value="TRENDING">TRENDING</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="svc-min">
                      Duration (min)
                    </label>
                    <input
                      id="svc-min"
                      type="number"
                      min="10"
                      max="180"
                      required
                      value={newDuration}
                      onChange={(e) => setNewDuration(e.target.value)}
                      placeholder="30"
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-2.5 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="svc-price">
                      Price (₹ INR)
                    </label>
                    <input
                      id="svc-price"
                      type="number"
                      min="20"
                      required
                      value={newPriceInr}
                      onChange={(e) => setNewPriceInr(e.target.value)}
                      placeholder="150"
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-2.5 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="svc-desc">
                    Description
                  </label>
                  <input
                    id="svc-desc"
                    type="text"
                    required
                    minLength={4}
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    placeholder="Fit and finish summary"
                    className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-3 py-1.5 text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={creatingService}
                  className="min-h-[44px] w-full rounded-lg bg-[#C5A059] px-3 py-2 text-xs font-semibold text-[#111113] transition-colors hover:bg-[#D4B26C] disabled:opacity-50 cursor-pointer"
                >
                  {creatingService ? 'Saving...' : 'Create service'}
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
