import { useCallback, useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  Bell,
  CalendarOff,
  CheckCircle2,
  Clock,
  KeyRound,
  ShieldCheck,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { auth, googleAuthProvider } from '../lib/firebase';
import { formatDateLabel, formatInr, formatTime12h, statusColorClass } from '../lib/format';
import type {
  AdminAnalytics,
  AdminBooking,
  AdminBookingsSummary,
  AuditLogEntry,
  AuthUser,
  BookingStatus,
  GenderGroup,
  HairType,
  OwnerSetupStatus,
  SecurityAuditCheck,
  ServiceItem,
  ServiceKind,
  ShopHoliday,
  ShopSettings,
  StaffMember,
  StyleBadge,
} from '../types';

interface OwnerConsoleViewProps {
  user: AuthUser | null;
  token: string | null;
  setupStatus: OwnerSetupStatus | null;
  onOwnerClaimed: (updatedUser: AuthUser) => void;
  onSignOut: () => void;
  onServicesChanged: () => void;
}

type OwnerTab = 'analytics' | 'bookings' | 'services' | 'operations' | 'audit';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function OwnerConsoleView({
  user,
  token,
  setupStatus,
  onOwnerClaimed,
  onSignOut,
  onServicesChanged,
}: OwnerConsoleViewProps) {
  const [tab, setTab] = useState<OwnerTab>('analytics');
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [summary, setSummary] = useState<AdminBookingsSummary | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [holidays, setHolidays] = useState<ShopHoliday[]>([]);
  const [settingsDraft, setSettingsDraft] = useState<ShopSettings>({
    shopName: 'Alder Barbershop',
    openTime: '09:00',
    closeTime: '20:00',
    cancellationCutoffHours: 2,
    maxReschedules: 2,
  });
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [securityChecks, setSecurityChecks] = useState<SecurityAuditCheck[]>([]);
  const [securityCheckedAt, setSecurityCheckedAt] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [genderFilter, setGenderFilter] = useState<'all' | GenderGroup>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [claimingOwner, setClaimingOwner] = useState(false);

  // New service form state
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newGender, setNewGender] = useState<GenderGroup>('men');
  const [newKind, setNewKind] = useState<ServiceKind>('haircut');
  const [newBadge, setNewBadge] = useState<string>('');
  const [newDescription, setNewDescription] = useState('');
  const [newDuration, setNewDuration] = useState('');
  const [newPriceInr, setNewPriceInr] = useState('');
  const [creatingService, setCreatingService] = useState(false);

  // Service inline edit drafts
  const [drafts, setDrafts] = useState<Record<number, { price: string; badge: string }>>({});
  const [savingServiceId, setSavingServiceId] = useState<number | null>(null);
  const [savedNoticeId, setSavedNoticeId] = useState<number | null>(null);

  // Operations: settings, staff, holidays
  const [savingSettings, setSavingSettings] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffSpecialty, setNewStaffSpecialty] = useState('');
  const [newStaffOpen, setNewStaffOpen] = useState('09:00');
  const [newStaffClose, setNewStaffClose] = useState('20:00');
  const [newStaffDays, setNewStaffDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [addingStaff, setAddingStaff] = useState(false);
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayLabel, setNewHolidayLabel] = useState('');
  const [addingHoliday, setAddingHoliday] = useState(false);

  const isOwner = Boolean(user && user.role === 'owner' && token);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 3000);
  };

  const loadAdminData = useCallback(async () => {
    if (!isOwner || !token) return;
    setLoading(true);
    setError(null);
    try {
      const [analyticsRes, bookingsRes, servicesRes, settingsRes, auditRes, secRes] =
        await Promise.all([
          api.adminAnalytics(token),
          api.adminBookings(token, { status: statusFilter, date: dateFilter || undefined }),
          api.adminServices(token),
          api.adminSettings(token),
          api.adminAuditLogs(token),
          api.securityAudit(token),
        ]);
      setAnalytics(analyticsRes);
      setBookings(bookingsRes.bookings);
      setSummary(bookingsRes.summary);
      setServices(servicesRes.services);
      setSettingsDraft(settingsRes.settings);
      setStaff(settingsRes.staff);
      setHolidays(settingsRes.holidays);
      setAuditLogs(auditRes.logs);
      setSecurityChecks(secRes.checks);
      setSecurityCheckedAt(secRes.checkedAt);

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

  async function handleClaimInitialOwner() {
    if (!token) return;
    setClaimingOwner(true);
    setError(null);
    try {
      const res = await api.claimInitialOwner(token);
      onOwnerClaimed(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not activate owner role.');
    } finally {
      setClaimingOwner(false);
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
      api.adminAuditLogs(token).then((r) => setAuditLogs(r.logs)).catch(() => undefined);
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
      flashNotice(`Added "${res.service.name}" to catalog.`);
      onServicesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create service.');
    } finally {
      setCreatingService(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setSavingSettings(true);
    setError(null);
    try {
      const res = await api.adminUpdateSettings(token, settingsDraft);
      setSettingsDraft(res.settings);
      flashNotice('Shop hours and cancellation rules saved.');
      onServicesChanged();
      api.adminAuditLogs(token).then((r) => setAuditLogs(r.logs)).catch(() => undefined);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update shop settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleToggleStaffActive(member: StaffMember) {
    if (!token) return;
    setError(null);
    try {
      const res = await api.adminUpdateStaff(token, member.id, { active: !member.active });
      setStaff((prev) => prev.map((s) => (s.id === member.id ? res.staff : s)));
      onServicesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update barber availability.');
    }
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    if (newStaffDays.length === 0) {
      setError('Select at least one working day for the barber.');
      return;
    }
    setAddingStaff(true);
    setError(null);
    try {
      const res = await api.adminCreateStaff(token, {
        name: newStaffName,
        specialty: newStaffSpecialty,
        workDays: newStaffDays,
        openTime: newStaffOpen,
        closeTime: newStaffClose,
        active: true,
      });
      setStaff((prev) => [...prev, res.staff]);
      setNewStaffName('');
      setNewStaffSpecialty('');
      flashNotice(`Added barber "${res.staff.name}".`);
      onServicesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add staff member.');
    } finally {
      setAddingStaff(false);
    }
  }

  async function handleAddHoliday(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setAddingHoliday(true);
    setError(null);
    try {
      const res = await api.adminAddHoliday(token, {
        holidayDate: newHolidayDate,
        label: newHolidayLabel,
      });
      setHolidays((prev) => [...prev, res.holiday].sort((a, b) => a.holidayDate.localeCompare(b.holidayDate)));
      setNewHolidayDate('');
      setNewHolidayLabel('');
      flashNotice(`Added holiday on ${formatDateLabel(res.holiday.holidayDate)}.`);
      onServicesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add holiday.');
    } finally {
      setAddingHoliday(false);
    }
  }

  async function handleDeleteHoliday(id: number) {
    if (!token) return;
    setError(null);
    try {
      await api.adminDeleteHoliday(token, id);
      setHolidays((prev) => prev.filter((h) => h.id !== id));
      onServicesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove holiday.');
    }
  }

  const visibleServices =
    genderFilter === 'all' ? services : services.filter((s) => s.gender === genderFilter);
  const ownerDisplayName = user ? user.fullName.trim() || user.email.split('@')[0] : '';

  const maxUpcomingRevenue = Math.max(
    1,
    ...(analytics?.upcoming7Days.map((d) => d.revenueInr) ?? [1])
  );
  const maxServiceRevenue = Math.max(
    1,
    ...(analytics?.topServices.map((s) => s.revenueInr) ?? [1])
  );

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-3 border-b border-white/10 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#F4F3EF]">
            Admin Panel
          </h1>
          <p className="mt-1 text-sm text-[#A4A096]">
            Analytics, service pricing, barber schedules, holidays, and change history.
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
        setupStatus?.canClaimInitialOwner ? (
          <div className="glass-panel mx-auto max-w-xl rounded-2xl border border-[#C5A059]/45 p-6 sm:p-8 space-y-4">
            <div className="flex items-center gap-2.5 text-[#C5A059]">
              <KeyRound className="h-5 w-5" />
              <h2 className="font-display text-xl font-semibold text-[#F4F3EF]">
                First-run owner activation
              </h2>
            </div>
            <p className="text-sm text-[#C8C4BA]">
              No hardcoded owner email is embedded in the codebase, and no owner has been registered yet. Claim the one-time initial owner role for{' '}
              <span className="font-semibold text-[#F4F3EF]">{ownerDisplayName}</span> to unlock the Admin Panel.
            </p>
            <p className="rounded-lg border border-white/10 bg-black/35 px-3.5 py-2.5 text-xs text-[#A4A096]">
              Once claimed, this endpoint locks permanently. For production deployments, also set{' '}
              <code className="font-mono text-[#C5A059]">OWNER_EMAIL</code> in deployment environment secrets.
            </p>
            {error && (
              <p role="alert" className="text-xs font-medium text-rose-400">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={claimingOwner}
                onClick={handleClaimInitialOwner}
                className="min-h-[44px] rounded-lg bg-[#C5A059] px-5 py-2 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] disabled:opacity-50 cursor-pointer"
              >
                {claimingOwner ? 'Activating...' : 'Claim initial owner role'}
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[44px] rounded-lg border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-[#F4F3EF] hover:border-[#C5A059]/60 cursor-pointer"
              >
                Switch account
              </button>
            </div>
          </div>
        ) : (
          <div className="glass-panel mx-auto max-w-xl rounded-2xl p-6 sm:p-8 space-y-4">
            <h2 className="font-display text-xl font-semibold text-[#F4F3EF]">
              Owner access required
            </h2>
            <p className="text-sm text-[#A4A096]">
              Signed in as <span className="font-semibold text-[#F4F3EF]">{ownerDisplayName}</span>. Switch to the shop owner account to manage prices and bookings.
            </p>

            <div className="pt-1">
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[42px] rounded-lg bg-[#C5A059] px-4 py-2 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] cursor-pointer whitespace-nowrap"
              >
                Sign out to switch account
              </button>
            </div>
          </div>
        )
      ) : !isOwner ? (
        <div className="glass-panel mx-auto max-w-md rounded-2xl p-6 sm:p-8 space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#F4F3EF]">Owner sign in</h2>
          <p className="text-sm text-[#A4A096]">
            Sign in with the shop owner Google account to access revenue analytics, prices, staff schedules, and booking controls.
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
          {/* Tab bar */}
          <div className="glass-segment inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg p-1">
            {(
              [
                { id: 'analytics', label: 'Analytics', icon: BarChart3 },
                { id: 'bookings', label: `Bookings (${summary?.totalCount ?? bookings.length})`, icon: Bell },
                { id: 'services', label: `Prices (${services.length})`, icon: Star },
                { id: 'operations', label: 'Hours, Staff & Holidays', icon: Clock },
                { id: 'audit', label: `Audit & Security (${auditLogs.length})`, icon: Activity },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    tab === item.id
                      ? 'bg-[#C5A059] text-[#111113]'
                      : 'text-[#A4A096] hover:text-[#F4F3EF]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-rose-400">
              {error}
            </p>
          )}
          {notice && (
            <p className="text-xs font-medium text-emerald-300">
              {notice}
            </p>
          )}

          {/* TAB 1: ANALYTICS DASHBOARD */}
          {tab === 'analytics' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="glass-panel rounded-xl border border-[#C5A059]/35 p-4">
                  <p className="text-xs text-[#A4A096]">Projected revenue</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#C5A059] tabular-nums">
                    {formatInr(analytics?.totalRevenueInr ?? 0)}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[#8E8A80]">
                    Completed: {formatInr(analytics?.completedRevenueInr ?? 0)}
                  </p>
                </div>
                <div className="glass-panel rounded-xl p-4">
                  <p className="text-xs text-[#A4A096]">Average rating</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#F4F3EF] tabular-nums">
                    {analytics?.averageRating ? `${analytics.averageRating} ★` : '—'}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[#8E8A80]">
                    {analytics?.ratedCount ?? 0} rated cuts
                  </p>
                </div>
                <div className="glass-panel rounded-xl p-4">
                  <p className="text-xs text-[#A4A096]">Repeat customer rate</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                    {analytics?.repeatCustomerRate ?? 0}%
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[#8E8A80]">
                    {analytics?.uniqueCustomers ?? 0} unique clients
                  </p>
                </div>
                <div className="glass-panel rounded-xl p-4">
                  <p className="text-xs text-[#A4A096]">Cancellation rate</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#E3C179] tabular-nums">
                    {analytics?.cancellationRate ?? 0}%
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[#8E8A80]">
                    {analytics?.totalBookings ?? 0} total bookings
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Upcoming 7-Day Load */}
                <div className="glass-panel rounded-2xl p-5 lg:col-span-7 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
                      Upcoming 7-day load
                    </h2>
                    <span className="font-mono text-[11px] text-[#A4A096]">Revenue & bookings</span>
                  </div>
                  <div className="grid grid-cols-7 gap-2 items-end h-40 pt-4">
                    {(analytics?.upcoming7Days ?? []).map((day) => {
                      const heightPct = Math.max(8, Math.round((day.revenueInr / maxUpcomingRevenue) * 100));
                      return (
                        <div key={day.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                          <span className="font-mono text-[10px] text-[#C5A059] tabular-nums">
                            {day.count > 0 ? day.count : '0'}
                          </span>
                          <div className="w-full flex-1 flex items-end">
                            <div
                              style={{ height: `${heightPct}%` }}
                              title={`${formatDateLabel(day.date)}: ${day.count} bookings (${formatInr(day.revenueInr)})`}
                              className={`w-full rounded-t-md transition-all ${
                                day.count > 0
                                  ? 'bg-gradient-to-t from-[#C5A059]/60 to-[#C5A059]'
                                  : 'bg-white/10'
                              }`}
                            />
                          </div>
                          <span className="font-mono text-[10px] text-[#A4A096] whitespace-nowrap">
                            {day.date.slice(5)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Staff Breakdown */}
                <div className="glass-panel rounded-2xl p-5 lg:col-span-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
                      Barber utilization
                    </h2>
                    <Users className="h-4 w-4 text-[#C5A059]" />
                  </div>
                  {!analytics || analytics.staffBreakdown.length === 0 ? (
                    <p className="text-xs text-[#A4A096]">
                      Barber booking breakdown will appear as clients confirm appointments.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {analytics.staffBreakdown.map((item) => (
                        <div key={item.name} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#F4F3EF]">{item.name}</span>
                            <span className="font-mono text-[#C5A059] tabular-nums">
                              {item.count} cuts · {formatInr(item.revenueInr)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full bg-[#C5A059]"
                              style={{
                                width: `${Math.min(100, Math.max(12, Math.round((item.revenueInr / Math.max(1, analytics.totalRevenueInr)) * 100)))}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Top Services */}
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
                  Top services by revenue
                </h2>
                {!analytics || analytics.topServices.length === 0 ? (
                  <p className="text-xs text-[#A4A096]">No completed or confirmed bookings recorded yet.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {analytics.topServices.map((svc) => (
                      <div key={svc.name} className="glass-card rounded-xl p-3.5 space-y-2">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-xs font-semibold text-[#F4F3EF] truncate">{svc.name}</p>
                          <span className="font-mono text-xs font-semibold text-[#C5A059] shrink-0">
                            {formatInr(svc.revenueInr)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-emerald-400"
                            style={{
                              width: `${Math.max(10, Math.round((svc.revenueInr / maxServiceRevenue) * 100))}%`,
                            }}
                          />
                        </div>
                        <p className="font-mono text-[11px] text-[#8E8A80]">
                          {svc.count} appointment{svc.count === 1 ? '' : 's'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: BOOKING MOVEMENTS */}
          {tab === 'bookings' && (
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
                          {b.addonServiceName ? ` + ${b.addonServiceName}` : ''} · {b.staffName}
                        </p>
                        {b.rating && (
                          <p className="inline-flex items-center gap-1 text-xs text-[#C5A059]">
                            <Star className="h-3 w-3 fill-[#C5A059]" />
                            {b.rating}/5{b.ratingNote ? ` · ${b.ratingNote}` : ''}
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
                          <th className="px-4 py-3">Service, Barber & Rating</th>
                          <th className="px-4 py-3">Schedule & Reminders</th>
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
                              {b.notificationConsent && b.notificationChannel !== 'none' && (
                                <span className="mt-1 inline-block rounded border border-emerald-400/30 bg-emerald-400/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                                  Consent: {b.notificationChannel}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5">
                              <p className="font-medium text-[#F4F3EF]">
                                {b.serviceName}
                                {b.addonServiceName ? ` + ${b.addonServiceName}` : ''}
                              </p>
                              <p className="text-xs text-[#8E8A80] tabular-nums">
                                #{b.id} · {b.staffName} · {b.durationMinutes} min
                                {b.isCustomSlot ? ' · Custom slot' : ''}
                                {b.rescheduleCount > 0 ? ` · Rescheduled ×${b.rescheduleCount}` : ''}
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
          )}

          {/* TAB 3: PRICES & SERVICES */}
          {tab === 'services' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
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

          {/* TAB 4: HOURS, STAFF & HOLIDAYS */}
          {tab === 'operations' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* Opening hours & cancellation rules */}
              <form
                onSubmit={handleSaveSettings}
                className="glass-panel rounded-2xl p-5 space-y-4 lg:col-span-5"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
                    Hours & booking policies
                  </h2>
                  <Clock className="h-4 w-4 text-[#C5A059]" />
                </div>

                <div>
                  <label htmlFor="shop-name" className="block text-xs font-semibold text-[#F4F3EF]">
                    Shop display name
                  </label>
                  <input
                    id="shop-name"
                    type="text"
                    required
                    value={settingsDraft.shopName}
                    onChange={(e) => setSettingsDraft((p) => ({ ...p, shopName: e.target.value }))}
                    className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-3 py-1.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="open-time" className="block text-xs font-semibold text-[#F4F3EF]">
                      Opening time
                    </label>
                    <input
                      id="open-time"
                      type="time"
                      required
                      value={settingsDraft.openTime}
                      onChange={(e) => setSettingsDraft((p) => ({ ...p, openTime: e.target.value }))}
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-3 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="close-time" className="block text-xs font-semibold text-[#F4F3EF]">
                      Closing time
                    </label>
                    <input
                      id="close-time"
                      type="time"
                      required
                      value={settingsDraft.closeTime}
                      onChange={(e) => setSettingsDraft((p) => ({ ...p, closeTime: e.target.value }))}
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-3 py-1.5 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cutoff-hours" className="block text-xs font-semibold text-[#F4F3EF]">
                      Cancel cutoff (hours)
                    </label>
                    <input
                      id="cutoff-hours"
                      type="number"
                      min={0}
                      max={72}
                      required
                      value={settingsDraft.cancellationCutoffHours}
                      onChange={(e) =>
                        setSettingsDraft((p) => ({
                          ...p,
                          cancellationCutoffHours: Number(e.target.value),
                        }))
                      }
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-3 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="max-reschedules" className="block text-xs font-semibold text-[#F4F3EF]">
                      Max reschedules
                    </label>
                    <input
                      id="max-reschedules"
                      type="number"
                      min={0}
                      max={10}
                      required
                      value={settingsDraft.maxReschedules}
                      onChange={(e) =>
                        setSettingsDraft((p) => ({
                          ...p,
                          maxReschedules: Number(e.target.value),
                        }))
                      }
                      className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-3 py-1.5 font-mono text-xs"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="min-h-[42px] w-full rounded-lg bg-[#C5A059] px-4 py-2 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] disabled:opacity-50 cursor-pointer"
                >
                  {savingSettings ? 'Saving...' : 'Save hours & rules'}
                </button>

                {/* Holidays sub-panel */}
                <div className="border-t border-white/10 pt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F4F3EF]">Shop holidays</h3>
                    <CalendarOff className="h-4 w-4 text-[#C5A059]" />
                  </div>

                  {holidays.length === 0 ? (
                    <p className="text-xs text-[#8E8A80]">No upcoming closed holidays configured.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {holidays.map((h) => (
                        <li
                          key={h.id}
                          className="flex items-center justify-between rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-mono text-[#C5A059]">{formatDateLabel(h.holidayDate)}</span>
                            <span className="ml-2 text-[#E2DFD7]">{h.label}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteHoliday(h.id)}
                            aria-label={`Remove holiday ${h.label}`}
                            className="text-rose-400 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="date"
                      value={newHolidayDate}
                      onChange={(e) => setNewHolidayDate(e.target.value)}
                      aria-label="Holiday date"
                      className="glass-input min-h-[38px] rounded-lg px-2.5 py-1 text-xs"
                    />
                    <input
                      type="text"
                      value={newHolidayLabel}
                      onChange={(e) => setNewHolidayLabel(e.target.value)}
                      placeholder="Festival or maintenance"
                      aria-label="Holiday reason"
                      className="glass-input min-h-[38px] rounded-lg px-2.5 py-1 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={addingHoliday || !newHolidayDate || !newHolidayLabel.trim()}
                    onClick={handleAddHoliday}
                    className="min-h-[38px] w-full rounded-lg border border-[#C5A059]/45 bg-[#C5A059]/12 px-3 py-1.5 text-xs font-semibold text-[#E6C57F] hover:bg-[#C5A059]/20 disabled:opacity-45 cursor-pointer"
                  >
                    {addingHoliday ? 'Adding...' : 'Add closed holiday'}
                  </button>
                </div>
              </form>

              {/* Staff / Barbers panel */}
              <div className="glass-panel rounded-2xl p-5 space-y-5 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
                    Barbers & shift availability ({staff.length})
                  </h2>
                  <Users className="h-4 w-4 text-[#C5A059]" />
                </div>

                <div className="space-y-2.5">
                  {staff.map((barber) => (
                    <div
                      key={barber.id}
                      className="glass-card flex flex-col gap-2 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#F4F3EF]">
                          {barber.name}{' '}
                          <span className="font-mono text-[11px] font-normal text-[#8E8A80]">
                            · {barber.active ? 'Active' : 'Paused'}
                          </span>
                        </p>
                        <p className="text-xs text-[#A4A096]">{barber.specialty}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#C5A059]">
                          {formatTime12h(barber.openTime)} – {formatTime12h(barber.closeTime)} ·{' '}
                          {barber.workDays.map((d) => DAY_LABELS[d]).join(', ')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleStaffActive(barber)}
                        className="min-h-[36px] self-start rounded-lg border border-white/12 bg-white/[0.05] px-3 py-1 text-xs font-semibold text-[#F4F3EF] hover:border-[#C5A059]/60 cursor-pointer sm:self-center"
                      >
                        {barber.active ? 'Pause' : 'Activate'}
                      </button>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleAddStaff} className="border-t border-white/10 pt-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#F4F3EF]">Add barber</h3>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={newStaffName}
                      onChange={(e) => setNewStaffName(e.target.value)}
                      placeholder="Barber name"
                      className="glass-input min-h-[38px] rounded-lg px-3 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={newStaffSpecialty}
                      onChange={(e) => setNewStaffSpecialty(e.target.value)}
                      placeholder="Specialty (e.g. Skin Fades & Beard)"
                      className="glass-input min-h-[38px] rounded-lg px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="time"
                      value={newStaffOpen}
                      onChange={(e) => setNewStaffOpen(e.target.value)}
                      aria-label="Barber shift start"
                      className="glass-input min-h-[38px] rounded-lg px-3 py-1.5 font-mono text-xs"
                    />
                    <input
                      type="time"
                      value={newStaffClose}
                      onChange={(e) => setNewStaffClose(e.target.value)}
                      aria-label="Barber shift end"
                      className="glass-input min-h-[38px] rounded-lg px-3 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {DAY_LABELS.map((label, idx) => {
                      const active = newStaffDays.includes(idx);
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() =>
                            setNewStaffDays((prev) =>
                              prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx].sort()
                            )
                          }
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                            active
                              ? 'bg-[#C5A059] text-[#111113]'
                              : 'border border-white/10 bg-white/[0.04] text-[#A4A096]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="submit"
                    disabled={addingStaff}
                    className="min-h-[40px] rounded-lg bg-[#C5A059] px-4 py-1.5 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] disabled:opacity-50 cursor-pointer"
                  >
                    {addingStaff ? 'Adding...' : 'Add barber to roster'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 5: AUDIT LOG & LIVE OWNER SECURITY DIAGNOSTICS */}
          {tab === 'audit' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* Live Owner-Only Security Checks */}
              <div className="glass-panel rounded-2xl p-5 space-y-4 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
                    Live security posture
                  </h2>
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                </div>
                {securityCheckedAt && (
                  <p className="font-mono text-[11px] text-[#8E8A80]">
                    Checked {new Date(securityCheckedAt).toLocaleString()}
                  </p>
                )}
                <div className="space-y-2.5">
                  {securityChecks.map((check) => (
                    <div
                      key={check.id}
                      className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F4F3EF]">{check.title}</span>
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            check.status === 'verified'
                              ? 'bg-emerald-400/15 text-emerald-300'
                              : 'bg-amber-400/15 text-amber-300'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {check.status === 'verified' ? 'Verified' : 'Action needed'}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[#A4A096]">{check.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Immutable Admin Audit Trail */}
              <div className="glass-panel overflow-hidden rounded-2xl lg:col-span-7">
                <div className="border-b border-white/10 bg-black/30 px-4 py-3">
                  <span className="text-xs font-semibold text-[#F4F3EF]">
                    Administrative audit log ({auditLogs.length})
                  </span>
                </div>
                {auditLogs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#A4A096]">
                    Administrative changes (price edits, status movements, staff/holiday updates) will appear here automatically.
                  </div>
                ) : (
                  <div className="divide-y divide-white/8 max-h-[540px] overflow-y-auto">
                    {auditLogs.map((entry) => (
                      <div key={entry.id} className="px-4 py-3 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-[#C5A059]">
                            {entry.action}
                          </span>
                          <span className="font-mono text-[10px] text-[#8E8A80]">
                            {new Date(entry.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-xs text-[#E2DFD7]">
                          {entry.actorEmail} · {entry.entityType} #{entry.entityId}
                        </p>
                        {Object.keys(entry.details).length > 0 && (
                          <p className="font-mono text-[11px] text-[#8E8A80] break-all">
                            {JSON.stringify(entry.details)}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
