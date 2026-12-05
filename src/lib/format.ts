import type { BookingStatus, HairType, ServiceItem } from '../types';

export function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function getServicePrice(service: ServiceItem): number {
  return service.neighborhoodPriceInr;
}

export function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatDateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function getUpcomingDates(count = 7): string[] {
  const dates: string[] = [];
  const base = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    dates.push(`${yyyy}-${mm}-${dd}`);
  }
  return dates;
}

export function statusLabel(status: BookingStatus): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmed';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'no_show':
      return 'No-show';
  }
}

export function statusColorClass(status: BookingStatus): string {
  switch (status) {
    case 'confirmed':
      return 'text-[#E3C179]';
    case 'completed':
      return 'text-emerald-400';
    case 'cancelled':
      return 'text-zinc-400';
    case 'no_show':
      return 'text-rose-400';
  }
}

export const HAIR_TYPE_OPTIONS: Array<{ id: HairType; label: string; shortLabel: string; cue: string }> = [
  { id: 'straight', label: 'Straight', shortLabel: 'Straight', cue: 'Sleek, even fall' },
  { id: 'wavy', label: 'Wavy', shortLabel: 'Wavy', cue: 'Soft S-bends & movement' },
  { id: 'curly', label: 'Curly', shortLabel: 'Curly', cue: 'Defined spirals & lift' },
  { id: 'coily', label: 'Coily / Thick', shortLabel: 'Coily', cue: 'Dense, high volume' },
  { id: 'thin', label: 'Thin / Fine', shortLabel: 'Thin', cue: 'Light density' },
];

export const HAIR_TYPE_LABEL_MAP: Record<HairType, string> = {
  straight: 'Straight',
  wavy: 'Wavy',
  curly: 'Curly',
  coily: 'Coily',
  thin: 'Thin',
};

export function formatHairTypesSummary(hairTypes: HairType[]): string {
  if (!hairTypes || hairTypes.length === 0) return 'All hair types';
  if (hairTypes.length >= 5) return 'All hair types';
  return hairTypes.map((ht) => HAIR_TYPE_LABEL_MAP[ht] ?? ht).join(' · ');
}

export const MEN_HAIR_RANKING: Record<HairType, string[]> = {
  straight: [
    'Textured Crop + Mid Fade',
    'Side-Part Taper',
    'Slicked-Back Undercut',
    'Buzz Cut + Sharp Line-Up',
  ],
  wavy: [
    'Mid Fade + Messy Fringe',
    'Textured Quiff',
    'Layered Medium Flow',
    'Classic Taper',
  ],
  curly: [
    'High Skin Fade + Curly Top',
    'Curly Taper Fade',
    'Burst Fade / Mullet Taper',
    'Short Afro Shape-Up',
  ],
  coily: [
    'Short Afro Shape-Up',
    'Burst Fade / Mullet Taper',
    'High Skin Fade + Curly Top',
    'Curly Taper Fade',
  ],
  thin: [
    'French Crop',
    'Textured Crew Cut',
    'Short Caesar',
    'Low Taper',
  ],
};
