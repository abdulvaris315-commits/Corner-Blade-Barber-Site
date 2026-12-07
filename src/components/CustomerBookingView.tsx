import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Clock,
  ExternalLink,
  Mail,
  MessageCircle,
  Plus,
  Scissors,
  Search,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  formatDateLabel,
  formatHairTypesSummary,
  formatInr,
  formatTime12h,
  getServicePrice,
  getUpcomingDates,
  HAIR_TYPE_OPTIONS,
} from '../lib/format';
import { HairTypeChatbot } from './HairTypeChatbot';
import type {
  AuthUser,
  AvailabilityResponse,
  CustomerBooking,
  GenderGroup,
  HairType,
  NotificationChannel,
  ServiceItem,
  ShopHoliday,
  ShopSettings,
  StaffMember,
  StyleBadge,
} from '../types';

export interface RebookPreset {
  mode: 'repeat' | 'new';
  serviceId?: number;
  addonServiceId?: number | null;
  nonce: number;
}

interface CustomerBookingViewProps {
  services: ServiceItem[];
  staff: StaffMember[];
  settings: ShopSettings;
  holidays: ShopHoliday[];
  comboDiscountInr: number;
  loadingServices: boolean;
  user: AuthUser | null;
  token: string | null;
  rebookPreset: RebookPreset | null;
  onConsumeRebookPreset: () => void;
  onRequireAuth: () => void;
  onBookingCreated: (booking: CustomerBooking) => void;
}

const GENDER_OPTIONS: Array<{ id: 'all' | GenderGroup; label: string }> = [
  { id: 'all', label: 'All Cuts' },
  { id: 'men', label: 'Men' },
  { id: 'women', label: 'Women' },
  { id: 'kids', label: 'Kids' },
];

const TEXTURE_CARDS: Array<{
  id: HairType;
  label: string;
  subtitle: string;
  image: string;
  alt: string;
}> = [
  {
    id: 'straight',
    label: 'Straight Hair',
    subtitle: 'Clean lines · Crops, tapers & slicked fades',
    image: '/src/assets/images/hair_texture_straight_1796456514757.jpg',
    alt: 'Straight hair barbershop haircut reference',
  },
  {
    id: 'wavy',
    label: 'Wavy Hair',
    subtitle: 'Natural movement · Quiffs, fringes & layered flow',
    image: '/src/assets/images/hair_texture_wavy_1796456516482.jpg',
    alt: 'Wavy hair barbershop haircut reference',
  },
  {
    id: 'curly',
    label: 'Curly Hair',
    subtitle: 'Defined volume · Skin fades, burst fades & curl tapers',
    image: '/src/assets/images/hair_texture_curly_1796456516807.jpg',
    alt: 'Curly hair barbershop haircut reference',
  },
];

// Explicit lookup map assigning HOT / TRENDING tags to featured service IDs
export const SERVICE_BADGE_LOOKUP: Record<number, 'HOT' | 'TRENDING'> = {
  1: 'TRENDING', // Textured Crop + Mid Fade
  4: 'TRENDING', // Buzz Cut + Sharp Line-Up
  9: 'HOT',      // Burst Fade / Mullet Taper
  17: 'HOT',     // Stubble-to-Fade Combo
  18: 'TRENDING',// Short Structured Corporate Beard
  19: 'TRENDING',// Tapered Full Beard
  20: 'HOT',     // Clean Goatee + Mustache
  22: 'HOT',     // Wolf Cut / Layered Feather Cut
  23: 'TRENDING',// Multi-Step Layer Cut
  29: 'TRENDING',// Kids Soft Fade & Trim
};

function resolveServiceBadge(service: ServiceItem): StyleBadge {
  return service.badge ?? SERVICE_BADGE_LOOKUP[service.id] ?? null;
}

function StyleBadgePill({ badge }: { badge: StyleBadge }) {
  if (!badge) return null;
  if (badge === 'HOT') {
    return (
      <span className="inline-flex items-center rounded-md border border-[#C5A059]/45 bg-[#C5A059]/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#E6C57F] backdrop-blur-md whitespace-nowrap shrink-0">
        HOT
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md border border-emerald-400/35 bg-emerald-400/14 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-emerald-300 backdrop-blur-md whitespace-nowrap shrink-0">
      TRENDING
    </span>
  );
}

export function CustomerBookingView({
  services,
  staff,
  settings,
  holidays,
  comboDiscountInr,
  loadingServices,
  user,
  token,
  rebookPreset,
  onConsumeRebookPreset,
  onRequireAuth,
  onBookingCreated,
}: CustomerBookingViewProps) {
  const dates = useMemo(() => getUpcomingDates(7), []);
  const holidayMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of holidays) {
      map.set(h.holidayDate, h.label);
    }
    return map;
  }, [holidays]);

  const [genderFilter, setGenderFilter] = useState<'all' | GenderGroup>('men');
  const [hairTypeFilter, setHairTypeFilter] = useState<HairType | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [chatOpen, setChatOpen] = useState(false);

  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [pairedBeardId, setPairedBeardId] = useState<number | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(null);

  const [slotMode, setSlotMode] = useState<'standard' | 'custom'>('standard');
  const [customDuration, setCustomDuration] = useState<number>(45);
  const [customStyleNote, setCustomStyleNote] = useState<string>('');

  const [selectedDate, setSelectedDate] = useState<string>(dates[0]);
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [notificationChannel, setNotificationChannel] = useState<NotificationChannel>('none');
  const [notificationConsent, setNotificationConsent] = useState(false);
  const [notificationPhone, setNotificationPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<CustomerBooking | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const allHaircuts = useMemo(
    () => services.filter((s) => s.serviceKind === 'haircut'),
    [services]
  );

  // Apply 45-day reminder rebook actions cleanly when coming from My Bookings
  useEffect(() => {
    if (!rebookPreset || services.length === 0) return;
    if (rebookPreset.mode === 'repeat' && rebookPreset.serviceId) {
      const target = services.find((s) => s.id === rebookPreset.serviceId);
      if (target) {
        setGenderFilter(target.gender);
        setSelectedServiceId(target.id);
        setPairedBeardId(rebookPreset.addonServiceId ?? null);
        setTimeout(() => {
          document.getElementById('schedule-panel')?.scrollIntoView({ behavior: 'smooth' });
        }, 120);
      }
    } else if (rebookPreset.mode === 'new') {
      setGenderFilter('all');
      setHairTypeFilter(null);
      setSearchQuery('');
      setTimeout(() => {
        document.getElementById('haircut-catalog')?.scrollIntoView({ behavior: 'smooth' });
        searchInputRef.current?.focus();
      }, 120);
    }
    onConsumeRebookPreset();
  }, [rebookPreset, services, onConsumeRebookPreset]);

  const filteredHaircuts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allHaircuts
      .filter((s) => {
        if (genderFilter !== 'all' && s.gender !== genderFilter) return false;
        if (hairTypeFilter && !s.hairTypes.includes(hairTypeFilter)) return false;
        if (!q) return true;
        const haystack = [
          s.name,
          s.category,
          s.description,
          s.gender,
          formatHairTypesSummary(s.hairTypes),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        const badgeScore = (item: ServiceItem) => {
          const bdg = resolveServiceBadge(item);
          return bdg === 'HOT' ? 2 : bdg === 'TRENDING' ? 1 : 0;
        };
        return badgeScore(b) - badgeScore(a);
      });
  }, [allHaircuts, genderFilter, hairTypeFilter, searchQuery]);

  const beardServices = useMemo(() => {
    if (genderFilter === 'women' || genderFilter === 'kids') return [];
    const list = services.filter((s) => s.gender === 'men' && s.serviceKind === 'beard');
    return [...list].sort((a, b) => {
      const score = (item: ServiceItem) => {
        const bdg = resolveServiceBadge(item);
        return bdg === 'HOT' ? 2 : bdg === 'TRENDING' ? 1 : 0;
      };
      return score(b) - score(a);
    });
  }, [services, genderFilter]);

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) ?? null,
    [services, selectedServiceId]
  );

  const pairedBeard = useMemo(
    () => (pairedBeardId ? services.find((s) => s.id === pairedBeardId) ?? null : null),
    [services, pairedBeardId]
  );

  useEffect(() => {
    if (selectedServiceId !== null || allHaircuts.length === 0) return;
    const defaultCut = allHaircuts.find((s) => s.gender === 'men') ?? allHaircuts[0];
    if (defaultCut) {
      setSelectedServiceId(defaultCut.id);
    }
  }, [allHaircuts, selectedServiceId]);

  function handleSelectGender(next: 'all' | GenderGroup) {
    setGenderFilter(next);
    setError(null);
    if (next === 'women' || next === 'kids') {
      setPairedBeardId(null);
    }
  }

  function handleToggleHairType(nextType: HairType) {
    setHairTypeFilter((prev) => (prev === nextType ? null : nextType));
    setError(null);
  }

  function handleApplyFromChatbot(detected: HairType) {
    setHairTypeFilter(detected);
    setError(null);
    setTimeout(() => {
      document.getElementById('haircut-catalog')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  }

  function handleSelectHaircut(service: ServiceItem) {
    setSelectedServiceId(service.id);
    if (service.gender !== 'men') {
      setPairedBeardId(null);
    }
    setError(null);
  }

  function handleRequestCustomCut(label: string) {
    const cleaned = label.trim();
    const fallbackCut =
      selectedService && selectedService.serviceKind === 'haircut'
        ? selectedService
        : allHaircuts.find((s) => (genderFilter === 'all' ? true : s.gender === genderFilter)) ??
          allHaircuts[0];
    if (fallbackCut) {
      setSelectedServiceId(fallbackCut.id);
    }
    setSlotMode('custom');
    if (cleaned) {
      setCustomStyleNote(cleaned);
    }
    setError(null);
    document.getElementById('schedule-panel')?.scrollIntoView({ behavior: 'smooth' });
  }

  function handleTapBeard(beard: ServiceItem) {
    setError(null);
    if (selectedService && selectedService.gender === 'men' && selectedService.serviceKind === 'haircut') {
      setPairedBeardId((prev) => (prev === beard.id ? null : beard.id));
    } else {
      setSelectedServiceId(beard.id);
      setPairedBeardId(null);
    }
  }

  function handleBookBeardStandalone(beard: ServiceItem) {
    setSelectedServiceId(beard.id);
    setPairedBeardId(null);
    setError(null);
  }

  const baseDuration = (selectedService?.durationMinutes ?? 0) + (pairedBeard?.durationMinutes ?? 0);
  const effectiveDuration = slotMode === 'custom' ? Math.max(baseDuration, customDuration) : baseDuration;

  useEffect(() => {
    if (!selectedServiceId || !selectedDate) {
      setAvailability(null);
      return;
    }
    let cancelled = false;
    setLoadingSlots(true);
    setSelectedTime(null);
    setError(null);

    api
      .availability(selectedDate, selectedServiceId, {
        addonServiceId: pairedBeardId,
        staffId: selectedStaffId,
        custom: slotMode === 'custom',
        customDurationMinutes: slotMode === 'custom' ? effectiveDuration : null,
      })
      .then((res) => {
        if (!cancelled) setAvailability(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setAvailability(null);
          setError(err instanceof ApiError ? err.message : 'Unable to load open times.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedServiceId, pairedBeardId, selectedStaffId, selectedDate, slotMode, effectiveDuration]);

  const basePriceInr = selectedService ? getServicePrice(selectedService) : 0;
  const beardPriceInr = pairedBeard ? getServicePrice(pairedBeard) : 0;
  const activeDiscountInr =
    selectedService && selectedService.serviceKind === 'haircut' && pairedBeard ? comboDiscountInr : 0;
  const totalInr = Math.max(0, basePriceInr + beardPriceInr - activeDiscountInr);

  async function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedService || !selectedTime) return;
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    if (notificationChannel !== 'none' && !notificationConsent) {
      setError(`Please check the consent box to enable ${notificationChannel} confirmations.`);
      return;
    }
    if (notificationChannel === 'whatsapp' && notificationPhone.replace(/\D/g, '').length < 10) {
      setError('Enter a valid 10-digit WhatsApp mobile number.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.createBooking(token, {
        serviceId: selectedService.id,
        addonServiceId: pairedBeard ? pairedBeard.id : null,
        staffId: selectedStaffId,
        pricingTier: 'neighborhood',
        date: selectedDate,
        time: selectedTime,
        isCustomSlot: slotMode === 'custom',
        customDurationMinutes: slotMode === 'custom' ? effectiveDuration : null,
        customStyleNote: slotMode === 'custom' ? customStyleNote : '',
        notes,
        notificationChannel,
        notificationConsent: notificationChannel === 'none' ? false : notificationConsent,
        notificationPhone: notificationChannel === 'whatsapp' ? notificationPhone : '',
      });
      setConfirmedBooking(res.booking);
      setNotes('');
      setCustomStyleNote('');
      setSelectedTime(null);
      onBookingCreated(res.booking);
      const refreshed = await api.availability(selectedDate, selectedService.id, {
        addonServiceId: pairedBeardId,
        staffId: selectedStaffId,
        custom: slotMode === 'custom',
        customDurationMinutes: slotMode === 'custom' ? effectiveDuration : null,
      });
      setAvailability(refreshed);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not confirm booking.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-9 sm:space-y-12">
      {/* Unified Obsidian Glass Hero: Blurred image underlay behind left text, sharp centered subject cleanly on the right */}
      <section className="relative min-h-[540px] overflow-hidden bg-[#08080A] sm:min-h-[580px] flex items-end md:items-center">
        {/* Layer 1: Softly blurred full-bleed image underlay behind the left text */}
        <img
          src="/src/assets/images/hero_barber_charcoal_1796456513880.jpg"
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover object-left opacity-45 blur-2xl"
        />
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080A]/85 via-[#08080A]/65 to-[#08080A]/25"
          aria-hidden="true"
        />

        {/* Layer 2: Sharp, unblurred subject strictly on the right side with feathered left edge */}
        <div className="hero-subject-mask pointer-events-none absolute inset-x-0 top-0 h-[62%] md:inset-y-0 md:left-auto md:right-0 md:h-full md:w-[60%] lg:w-[58%]">
          <img
            src="/src/assets/images/hero_barber_charcoal_1796456513880.jpg"
            alt="Client in a dark charcoal barbershop chair with a crisp fade"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-[50%_18%] md:object-[52%_20%]"
          />
        </div>

        {/* Seamless bottom obsidian fade into the site body */}
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080A] via-transparent to-[#08080A]/30"
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-10 pt-56 sm:px-6 md:py-16">
          <div className="max-w-md space-y-5 lg:max-w-[500px]">
            <h1 className="font-display text-4xl font-semibold leading-[1.06] tracking-tight text-[#F4F3EF] drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)] sm:text-5xl lg:text-[56px]">
              Cut Sharp.
              <br />
              <span className="italic text-[#C5A059]">Step In Ready.</span>
            </h1>

            <p className="max-w-md text-sm leading-relaxed text-[#F4F3EF]/80 sm:text-base">
              Pick any cut from our catalog or request a custom haircut slot—every style notes its best hair texture.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="#booking-catalog"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#C5A059] px-5 py-2.5 text-sm font-semibold text-[#111113] shadow-[0_10px_28px_-10px_rgba(197,160,89,0.7)] transition-colors hover:bg-[#D4B26C] active:scale-[0.98]"
              >
                Book Appointment
              </a>
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-black/45 px-4 py-2.5 text-sm font-medium text-[#F4F3EF] backdrop-blur-md transition-colors hover:border-[#C5A059]/60 hover:bg-black/65 cursor-pointer"
              >
                <MessageCircle className="h-4 w-4 text-[#C5A059]" />
                Hair Type Advisor
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main Obsidian Glass Catalog & Booking Area */}
      <div id="booking-catalog" className="mx-auto max-w-6xl space-y-8 px-4 sm:px-6">
        {confirmedBooking && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass-panel flex flex-col gap-3 rounded-xl border border-emerald-400/35 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
                <Check className="h-3.5 w-3.5" />
              </span>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#F4F3EF]">
                  Booking #{confirmedBooking.id} confirmed — {confirmedBooking.serviceName}
                  {confirmedBooking.addonServiceName ? ` + ${confirmedBooking.addonServiceName}` : ''}
                  {confirmedBooking.isCustomSlot ? ' (Custom slot)' : ''}
                </p>
                <p className="font-mono text-xs text-[#A4A096] tabular-nums">
                  {formatDateLabel(confirmedBooking.date)} · {formatTime12h(confirmedBooking.time)} ·{' '}
                  {confirmedBooking.staffName} · {confirmedBooking.durationMinutes} min ·{' '}
                  {formatInr(confirmedBooking.priceInr)}
                  {confirmedBooking.discountInr > 0
                    ? ` (Saved ${formatInr(confirmedBooking.discountInr)})`
                    : ''}
                </p>

                {confirmedBooking.confirmationReceipt?.consentRecorded && (
                  <div className="flex flex-wrap items-center gap-2 pt-1.5">
                    {confirmedBooking.confirmationReceipt.whatsappUrl && (
                      <a
                        href={confirmedBooking.confirmationReceipt.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-400/15 px-3 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-400/25"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        Open WhatsApp Confirmation
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {confirmedBooking.confirmationReceipt.mailtoUrl && (
                      <a
                        href={confirmedBooking.confirmationReceipt.mailtoUrl}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#C5A059]/45 bg-[#C5A059]/15 px-3 py-1 text-xs font-semibold text-[#E6C57F] hover:bg-[#C5A059]/25"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        Open Email Receipt
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfirmedBooking(null)}
              className="self-end text-xs font-semibold text-[#A4A096] hover:text-[#F4F3EF] sm:self-center cursor-pointer whitespace-nowrap"
            >
              Dismiss
            </button>
          </motion.div>
        )}

        {/* Hair Texture Visual Section: Straight / Wavy / Curly images */}
        <section className="space-y-4" aria-labelledby="texture-section-heading">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="texture-section-heading"
                className="font-display text-2xl font-semibold tracking-tight text-[#F4F3EF] sm:text-[26px]"
              >
                Browse by hair texture
              </h2>
              <p className="mt-0.5 text-sm text-[#A4A096]">
                Optional filter—tap a texture photo to highlight matching cuts, or select any cut below regardless of hair type.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 self-start rounded-lg border border-[#C5A059]/45 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-[#F4F3EF] backdrop-blur-md transition-colors hover:border-[#C5A059] hover:bg-[#C5A059]/15 cursor-pointer whitespace-nowrap sm:self-auto"
            >
              <MessageCircle className="h-3.5 w-3.5 text-[#C5A059]" />
              Unsure? Ask Hair Advisor
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {TEXTURE_CARDS.map((card) => {
              const active = hairTypeFilter === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => handleToggleHairType(card.id)}
                  className={`group relative overflow-hidden rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[#C5A059] ring-1 ring-[#C5A059] shadow-[0_12px_30px_-14px_rgba(197,160,89,0.45)]'
                      : 'border-white/10 hover:border-[#C5A059]/55'
                  }`}
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#121215]">
                    <img
                      src={card.image}
                      alt={card.alt}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <div
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080A]/90 via-[#08080A]/25 to-transparent"
                      aria-hidden="true"
                    />
                    <div className="absolute inset-x-3.5 bottom-3 flex items-end justify-between gap-2">
                      <div>
                        <p className="font-display text-base font-semibold text-[#F4F3EF]">
                          {card.label}
                        </p>
                        <p className="text-[11px] text-[#F4F3EF]/75">{card.subtitle}</p>
                      </div>
                      {active && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#C5A059] px-2 py-0.5 text-[10px] font-semibold text-[#111113] shrink-0">
                          <Check className="h-3 w-3" />
                          Active
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Secondary optional hair-type chips for All / Coily / Thin */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setHairTypeFilter(null)}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                hairTypeFilter === null
                  ? 'bg-[#C5A059] text-[#111113]'
                  : 'border border-white/12 bg-white/[0.04] text-[#C8C4BA] hover:border-white/25 hover:text-white'
              }`}
            >
              All textures
            </button>
            {HAIR_TYPE_OPTIONS.filter((opt) => opt.id === 'coily' || opt.id === 'thin').map((opt) => {
              const active = hairTypeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleToggleHairType(opt.id)}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#C5A059] text-[#111113]'
                      : 'border border-white/12 bg-white/[0.04] text-[#C8C4BA] hover:border-[#C5A059]/60 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
            {hairTypeFilter && (
              <button
                type="button"
                onClick={() => setHairTypeFilter(null)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#C5A059] hover:underline cursor-pointer"
              >
                <X className="h-3 w-3" />
                Clear texture filter
              </button>
            )}
          </div>
        </section>

        <div className="brass-divider" aria-hidden="true" />

        {/* Two-column Catalog + Sticky Schedule */}
        <div
          id="haircut-catalog"
          className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start"
        >
          {/* Left: Search + Large Unblocked Haircut Selection + Beard Pairing */}
          <div className="space-y-6 lg:col-span-7">
            <div className="glass-panel rounded-xl p-4 space-y-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#F4F3EF]">
                    Select your haircut
                  </h2>
                  <p className="text-xs text-[#A4A096]">
                    Full catalog open—search any cut or enter your own custom style.
                  </p>
                </div>

                <div
                  className="glass-segment inline-flex items-center gap-1 self-start rounded-lg p-1 sm:self-auto"
                  role="group"
                  aria-label="Gender category"
                >
                  {GENDER_OPTIONS.map((opt) => {
                    const active = genderFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectGender(opt.id)}
                        className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[#C5A059] text-[#111113]'
                            : 'text-[#A4A096] hover:text-[#F4F3EF]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A4A096]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search haircuts or enter a custom haircut"
                  placeholder="Search cuts (Fade, Wolf Cut, Curly Taper, Buzz) or type a custom style..."
                  className="glass-input min-h-[44px] w-full rounded-lg pl-10 pr-9 text-sm"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear haircut search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#A4A096] hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#A4A096] tabular-nums">
                  Showing <strong className="text-[#F4F3EF]">{filteredHaircuts.length}</strong> of{' '}
                  {allHaircuts.length} cuts
                </span>

                <button
                  type="button"
                  onClick={() => handleRequestCustomCut(searchQuery)}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#C5A059] hover:text-[#E6C57F] cursor-pointer"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  {searchQuery.trim()
                    ? `Book "${searchQuery.trim()}" as custom haircut`
                    : 'Request a custom haircut slot'}
                </button>
              </div>
            </div>

            {/* Haircut Catalog Grid */}
            {loadingServices ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="glass-card h-28 animate-pulse rounded-xl p-4" />
                ))}
              </div>
            ) : filteredHaircuts.length === 0 ? (
              <div className="glass-panel rounded-xl p-7 text-center space-y-3">
                <p className="text-sm font-semibold text-[#F4F3EF]">
                  No preset cut matches "{searchQuery || 'current filter'}"
                </p>
                <p className="text-xs text-[#A4A096]">
                  Book this exact look using a custom haircut slot or reset filters.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  {searchQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => handleRequestCustomCut(searchQuery)}
                      className="rounded-lg bg-[#C5A059] px-4 py-2 text-xs font-semibold text-[#111113] hover:bg-[#D4B26C] cursor-pointer"
                    >
                      Book "{searchQuery.trim()}" custom cut
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setHairTypeFilter(null);
                      setGenderFilter('all');
                    }}
                    className="rounded-lg border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-[#F4F3EF] hover:bg-white/[0.1] cursor-pointer"
                  >
                    Show all cuts
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {filteredHaircuts.map((service) => {
                  const isSelected = selectedServiceId === service.id;
                  const price = getServicePrice(service);
                  const badge = resolveServiceBadge(service);
                  const bestForText = formatHairTypesSummary(service.hairTypes);
                  return (
                    <motion.button
                      key={service.id}
                      type="button"
                      whileTap={{ scale: 0.99 }}
                      onClick={() => handleSelectHaircut(service)}
                      className={`flex flex-col justify-between rounded-xl p-4 text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'glass-card-selected'
                          : 'glass-card hover:border-[#C5A059]/45'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="text-sm font-semibold text-[#F4F3EF] leading-snug">
                              {service.name}
                            </span>
                            <StyleBadgePill badge={badge} />
                          </div>
                          <span className="font-mono text-sm font-semibold text-[#C5A059] tabular-nums shrink-0">
                            {formatInr(price)}
                          </span>
                        </div>

                        <p className="text-xs text-[#A4A096] line-clamp-1">{service.description}</p>

                        <p className="text-[11px] font-medium text-emerald-300/90">
                          Best for: <span className="font-normal text-[#C8C4BA]">{bestForText}</span>
                        </p>
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-white/8 pt-2.5 text-[11px]">
                        <span className="text-[#8E8A80] tabular-nums capitalize">
                          {service.durationMinutes} min · {service.gender} · {service.category}
                        </span>
                        <span
                          className={`font-semibold ${
                            isSelected ? 'text-[#C5A059]' : 'text-[#A4A096]'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Select'}
                        </span>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}

            {/* Beard Styles & One-Tap Combo Pairing (Men / All) */}
            {beardServices.length > 0 && (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-display text-xl font-semibold text-[#F4F3EF]">
                    Pair a beard style
                  </h3>
                  <span className="text-xs font-medium text-emerald-300">
                    Save {formatInr(comboDiscountInr)} when paired with a haircut
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {beardServices.map((beard) => {
                    const isPaired = pairedBeardId === beard.id;
                    const isStandalone = selectedServiceId === beard.id && !pairedBeardId;
                    const price = getServicePrice(beard);
                    const netAddInr = Math.max(0, price - comboDiscountInr);
                    const canPair = Boolean(
                      selectedService &&
                        selectedService.gender === 'men' &&
                        selectedService.serviceKind === 'haircut'
                    );
                    const badge = resolveServiceBadge(beard);

                    return (
                      <div
                        key={beard.id}
                        className={`flex flex-col justify-between rounded-xl p-4 transition-all ${
                          isPaired || isStandalone
                            ? 'glass-card-selected'
                            : 'glass-card hover:border-[#C5A059]/45'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="text-sm font-semibold text-[#F4F3EF] leading-snug">
                                {beard.name}
                              </span>
                              <StyleBadgePill badge={badge} />
                            </div>
                            <span className="font-mono text-sm font-semibold text-[#C5A059] tabular-nums shrink-0">
                              {formatInr(price)}
                            </span>
                          </div>
                          <p className="text-xs text-[#A4A096] line-clamp-1">{beard.description}</p>
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/8 pt-2.5 text-[11px]">
                          <span className="text-[#8E8A80] tabular-nums">{beard.durationMinutes} min</span>
                          <div className="flex items-center gap-3">
                            {canPair ? (
                              <button
                                type="button"
                                onClick={() => handleTapBeard(beard)}
                                className={`inline-flex items-center gap-1 font-semibold cursor-pointer whitespace-nowrap ${
                                  isPaired ? 'text-emerald-300' : 'text-[#C5A059] hover:text-[#E6C57F]'
                                }`}
                              >
                                {isPaired ? (
                                  <>
                                    <Check className="h-3 w-3" />
                                    Paired (+{formatInr(netAddInr)})
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3 w-3" />
                                    Pair (+{formatInr(netAddInr)})
                                  </>
                                )}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleBookBeardStandalone(beard)}
                                className={`font-semibold cursor-pointer whitespace-nowrap ${
                                  isStandalone ? 'text-emerald-300' : 'text-[#C5A059] hover:text-[#E6C57F]'
                                }`}
                              >
                                {isStandalone ? 'Selected' : 'Select'}
                              </button>
                            )}
                            {canPair && !isPaired && (
                              <button
                                type="button"
                                onClick={() => handleBookBeardStandalone(beard)}
                                className="text-[#8E8A80] hover:text-[#F4F3EF] cursor-pointer whitespace-nowrap"
                              >
                                Only beard
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right sticky Schedule, Custom Haircut Slot & Server-Verified Checkout */}
          <aside id="schedule-panel" className="scroll-mt-20 lg:col-span-5 lg:sticky lg:top-24">
            <form
              onSubmit={handleConfirmBooking}
              className="glass-panel rounded-xl p-5 sm:p-6 space-y-5"
            >
              <div>
                <h2 className="font-display text-xl font-semibold text-[#F4F3EF]">
                  Schedule & summary
                </h2>

                {selectedService ? (
                  <div className="mt-3.5 space-y-2 border-b border-white/10 pb-3.5 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold text-[#F4F3EF]">{selectedService.name}</span>
                      <span className="font-mono text-xs font-semibold text-[#F4F3EF] tabular-nums shrink-0">
                        {formatInr(basePriceInr)}
                      </span>
                    </div>

                    {pairedBeard && (
                      <>
                        <div className="flex items-baseline justify-between gap-3 text-xs text-[#C8C4BA]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="truncate">+ {pairedBeard.name}</span>
                            <button
                              type="button"
                              onClick={() => setPairedBeardId(null)}
                              className="text-[11px] font-medium text-[#8E8A80] hover:text-rose-400 cursor-pointer shrink-0"
                            >
                              Remove
                            </button>
                          </div>
                          <span className="font-mono font-medium tabular-nums shrink-0">
                            {formatInr(beardPriceInr)}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 text-xs font-medium text-emerald-300">
                          <span>Haircut + Beard combo discount</span>
                          <span className="font-mono tabular-nums">-{formatInr(activeDiscountInr)}</span>
                        </div>
                      </>
                    )}

                    <div className="flex items-baseline justify-between gap-3 border-t border-white/10 pt-2.5">
                      <span className="text-xs text-[#A4A096] tabular-nums">
                        Total ({effectiveDuration} min)
                      </span>
                      <span className="font-mono text-lg font-semibold text-[#C5A059] tabular-nums">
                        {formatInr(totalInr)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-[#A4A096]">Select a haircut to view open times.</p>
                )}
              </div>

              {/* Standard vs Custom Haircut Slot Toggle */}
              <div>
                <div className="glass-segment grid grid-cols-2 gap-1 rounded-lg p-1">
                  <button
                    type="button"
                    onClick={() => setSlotMode('standard')}
                    className={`min-h-[36px] rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      slotMode === 'standard'
                        ? 'bg-[#C5A059] text-[#111113]'
                        : 'text-[#A4A096] hover:text-[#F4F3EF]'
                    }`}
                  >
                    Standard slots
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlotMode('custom')}
                    className={`inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      slotMode === 'custom'
                        ? 'bg-[#C5A059] text-[#111113]'
                        : 'text-[#A4A096] hover:text-[#F4F3EF]'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    Custom haircut slot
                  </button>
                </div>

                {slotMode === 'custom' && (
                  <div className="mt-3 space-y-3 rounded-lg border border-[#C5A059]/35 bg-black/35 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="custom-duration" className="text-xs font-semibold text-[#F4F3EF]">
                        Custom session duration
                      </label>
                      <select
                        id="custom-duration"
                        value={customDuration}
                        onChange={(e) => setCustomDuration(Number(e.target.value))}
                        className="glass-input rounded-lg px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      >
                        <option value={30}>30 min</option>
                        <option value={45}>45 min</option>
                        <option value={60}>60 min</option>
                        <option value={75}>75 min</option>
                        <option value={90}>90 min</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="custom-style" className="block text-xs font-semibold text-[#F4F3EF]">
                        Custom haircut request
                      </label>
                      <input
                        id="custom-style"
                        type="text"
                        maxLength={240}
                        value={customStyleNote}
                        onChange={(e) => setCustomStyleNote(e.target.value)}
                        placeholder="Mid drop fade + sharp razor part + textured top"
                        className="glass-input mt-1 min-h-[40px] w-full rounded-lg px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Barber / Staff Selector */}
              {staff.length > 0 && (
                <div>
                  <label htmlFor="barber-select" className="block text-xs font-semibold text-[#F4F3EF]">
                    Preferred barber
                  </label>
                  <select
                    id="barber-select"
                    value={selectedStaffId ?? ''}
                    onChange={(e) => setSelectedStaffId(e.target.value ? Number(e.target.value) : null)}
                    className="glass-input mt-1.5 min-h-[40px] w-full rounded-lg px-3 py-1.5 text-xs"
                  >
                    <option value="">Any available barber</option>
                    {staff.map((barber) => (
                      <option key={barber.id} value={barber.id}>
                        {barber.name} — {barber.specialty}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#F4F3EF]">Date</label>
                  <span className="text-[11px] text-[#8E8A80]">
                    {formatTime12h(settings.openTime)} – {formatTime12h(settings.closeTime)}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-3">
                  {dates.map((d) => {
                    const active = d === selectedDate;
                    const holidayLabel = holidayMap.get(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSelectedDate(d)}
                        title={holidayLabel ? `Closed: ${holidayLabel}` : undefined}
                        className={`min-h-[40px] rounded-lg px-2 py-2 text-xs font-medium transition-colors tabular-nums whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[#C5A059] text-[#111113] font-semibold'
                            : holidayLabel
                              ? 'border border-rose-400/30 bg-rose-500/10 text-rose-200/80'
                              : 'border border-white/10 bg-white/[0.04] text-[#C8C4BA] hover:border-[#C5A059]/60 hover:text-white'
                        }`}
                      >
                        {formatDateLabel(d)}
                        {holidayLabel ? ' · Off' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#F4F3EF]">
                  {slotMode === 'custom' ? 'Custom 15-min slots' : 'Available times'}
                </label>

                {loadingSlots ? (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <div key={n} className="h-10 animate-pulse rounded-lg bg-white/8" />
                    ))}
                  </div>
                ) : availability?.closedReason ? (
                  <p className="mt-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
                    {availability.closedReason}
                  </p>
                ) : availability && availability.slots.length > 0 ? (
                  <div className="mt-2 grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-0.5">
                    {availability.slots.map((slot) => {
                      const isPicked = selectedTime === slot.time;
                      return (
                        <button
                          key={slot.time}
                          type="button"
                          disabled={!slot.available}
                          onClick={() => setSelectedTime(slot.time)}
                          className={`min-h-[40px] rounded-lg px-2 py-2 font-mono text-xs font-medium tabular-nums transition-colors whitespace-nowrap ${
                            !slot.available
                              ? 'bg-white/[0.03] text-white/25 line-through cursor-not-allowed'
                              : isPicked
                                ? 'bg-[#C5A059] text-[#111113] font-semibold cursor-pointer'
                                : 'border border-white/10 bg-white/[0.04] text-[#F4F3EF] hover:border-[#C5A059]/60 cursor-pointer'
                          }`}
                        >
                          {formatTime12h(slot.time)}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-[#8E8A80]">No slots available for this date.</p>
                )}
              </div>

              {/* Confirmation & Reminder Consent */}
              <div className="space-y-2.5 rounded-lg border border-white/10 bg-black/30 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F4F3EF]">
                    Booking confirmation
                  </span>
                  <div className="glass-segment inline-flex items-center gap-0.5 rounded-md p-0.5">
                    {(['none', 'email', 'whatsapp'] as const).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => {
                          setNotificationChannel(ch);
                          if (ch === 'none') setNotificationConsent(false);
                        }}
                        className={`rounded px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                          notificationChannel === ch
                            ? 'bg-[#C5A059] text-[#111113]'
                            : 'text-[#A4A096] hover:text-[#F4F3EF]'
                        }`}
                      >
                        {ch === 'none' ? 'Off' : ch === 'whatsapp' ? 'WhatsApp' : 'Email'}
                      </button>
                    ))}
                  </div>
                </div>

                {notificationChannel === 'whatsapp' && (
                  <input
                    type="tel"
                    maxLength={20}
                    value={notificationPhone}
                    onChange={(e) => setNotificationPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    aria-label="WhatsApp mobile number"
                    className="glass-input min-h-[38px] w-full rounded-lg px-3 py-1.5 font-mono text-xs"
                  />
                )}

                {notificationChannel !== 'none' && (
                  <label className="flex items-start gap-2 text-[11px] leading-relaxed text-[#C8C4BA] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notificationConsent}
                      onChange={(e) => setNotificationConsent(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 accent-[#C5A059]"
                    />
                    <span>
                      I consent to receive booking confirmations and 45-day cut follow-ups via{' '}
                      {notificationChannel === 'whatsapp' ? 'WhatsApp' : 'Email'}.
                    </span>
                  </label>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#F4F3EF]" htmlFor="booking-notes">
                  Notes for your barber (optional)
                </label>
                <textarea
                  id="booking-notes"
                  rows={2}
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Clipper guard number, parting side, or beard length"
                  className="glass-input mt-1.5 w-full resize-none rounded-lg px-3.5 py-2 text-sm"
                />
              </div>

              {error && (
                <p role="alert" className="text-xs font-medium text-rose-400">
                  {error}
                </p>
              )}

              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={!selectedService || !selectedTime || submitting}
                  className="min-h-[48px] w-full rounded-lg bg-[#C5A059] px-4 py-3 text-sm font-semibold text-[#111113] shadow-[0_10px_28px_-12px_rgba(197,160,89,0.75)] transition-colors hover:bg-[#D4B26C] active:scale-[0.99] disabled:opacity-45 cursor-pointer"
                >
                  {submitting
                    ? 'Confirming...'
                    : !user
                      ? `Sign in with Google · ${formatInr(totalInr)}`
                      : selectedService && selectedTime
                        ? `Confirm ${slotMode === 'custom' ? 'custom slot' : 'booking'} · ${formatInr(totalInr)}`
                        : 'Select a time slot'}
                </button>
                <p className="text-center text-[11px] text-[#8E8A80]">
                  Free cancellation up to {settings.cancellationCutoffHours}h before start · Up to {settings.maxReschedules} reschedules
                </p>
              </div>
            </form>
          </aside>
        </div>
      </div>

      {/* Mobile sticky quick-jump bar above bottom navigation */}
      {selectedService && (
        <div className="glass-panel fixed inset-x-3 bottom-[64px] z-30 flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[#F4F3EF] lg:hidden">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[#F4F3EF]">
              {selectedService.name}
              {pairedBeard ? ` + ${pairedBeard.name}` : ''}
            </p>
            <p className="font-mono text-[11px] text-[#C5A059] tabular-nums">
              {formatInr(totalInr)} · {effectiveDuration} min
            </p>
          </div>
          <a
            href="#schedule-panel"
            className="inline-flex min-h-[38px] shrink-0 items-center rounded-lg bg-[#C5A059] px-3.5 py-1.5 text-xs font-semibold text-[#111113] whitespace-nowrap"
          >
            Pick Time
          </a>
        </div>
      )}

      <HairTypeChatbot
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        gender={genderFilter === 'all' ? 'men' : genderFilter}
        onApplyHairType={handleApplyFromChatbot}
      />
    </div>
  );
}
