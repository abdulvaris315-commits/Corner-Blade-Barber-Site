export type UserRole = 'customer' | 'owner';
export type BookingStatus = 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export type GenderGroup = 'men' | 'women' | 'kids';
export type ServiceKind = 'haircut' | 'beard';
export type HairType = 'straight' | 'wavy' | 'curly' | 'coily' | 'thin';
export type StyleBadge = 'HOT' | 'TRENDING' | null;
export type PricingTier = 'neighborhood' | 'salon';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
}

export interface ServiceItem {
  id: number;
  name: string;
  category: string;
  gender: GenderGroup;
  serviceKind: ServiceKind;
  hairTypes: HairType[];
  badge: StyleBadge;
  description: string;
  durationMinutes: number;
  neighborhoodPriceInr: number;
  salonPriceInr: number;
  active: boolean;
}

export interface TimeSlot {
  time: string;
  available: boolean;
}

export interface AvailabilityResponse {
  date: string;
  serviceId: number;
  addonServiceId: number | null;
  durationMinutes: number;
  slots: TimeSlot[];
}

export type ReminderStatus = 'scheduled' | 'due' | 'sent' | 'not_applicable';

export interface CustomerBooking {
  id: number;
  serviceId: number;
  serviceName: string;
  addonServiceId: number | null;
  addonServiceName: string | null;
  category: string;
  pricingTier: PricingTier;
  date: string;
  time: string;
  isCustomSlot: boolean;
  customStyleNote: string;
  durationMinutes: number;
  basePriceInr: number;
  addonPriceInr: number;
  discountInr: number;
  priceInr: number;
  status: BookingStatus;
  notes: string;
  rating: number | null;
  ratingNote: string;
  reminderDueDate: string;
  reminderSentAt: string | null;
  reminderChoice: '' | 'repeat' | 'new';
  reminderStatus: ReminderStatus;
  daysUntilReminder: number;
  reminderMessage: string;
  createdAt: string;
}

export interface AdminBooking extends CustomerBooking {
  userId: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
}

export interface AdminBookingsSummary {
  totalCount: number;
  confirmedCount: number;
  completedCount: number;
  projectedRevenueInr: number;
}

export interface SecurityAuditCheck {
  id: string;
  title: string;
  status: 'verified' | 'action_recommended';
  detail: string;
}

export interface HairChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface HairChatResponse {
  reply: string;
  detectedHairType: HairType | 'unknown';
  suggestedCuts: string[];
  followUpOptions: string[];
}

export type ActiveView = 'book' | 'bookings' | 'admin';
