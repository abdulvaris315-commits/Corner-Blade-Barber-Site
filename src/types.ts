export type UserRole = 'customer' | 'owner';
export type BookingStatus = 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export type GenderGroup = 'men' | 'women' | 'kids';
export type ServiceKind = 'haircut' | 'beard';
export type HairType = 'straight' | 'wavy' | 'curly' | 'coily' | 'thin';
export type StyleBadge = 'HOT' | 'TRENDING' | null;
export type PricingTier = 'neighborhood' | 'salon';
export type NotificationChannel = 'none' | 'email' | 'whatsapp';
export type ReminderStatus = 'scheduled' | 'due' | 'sent' | 'not_applicable';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
}

export interface OwnerSetupStatus {
  ownerConfiguredViaEnv: boolean;
  hasActiveOwner: boolean;
  canClaimInitialOwner: boolean;
}

export interface StaffMember {
  id: number;
  name: string;
  specialty: string;
  workDays: number[];
  openTime: string;
  closeTime: string;
  active: boolean;
}

export interface ShopSettings {
  shopName: string;
  openTime: string;
  closeTime: string;
  cancellationCutoffHours: number;
  maxReschedules: number;
}

export interface ShopHoliday {
  id: number;
  holidayDate: string;
  label: string;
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
  staffId: number | null;
  durationMinutes: number;
  closedReason?: string | null;
  slots: TimeSlot[];
}

export interface ConfirmationReceipt {
  channel: NotificationChannel;
  consentRecorded: boolean;
  summaryText: string;
  whatsappUrl: string | null;
  mailtoUrl: string | null;
}

export interface CustomerBooking {
  id: number;
  serviceId: number;
  serviceName: string;
  addonServiceId: number | null;
  addonServiceName: string | null;
  staffId: number | null;
  staffName: string;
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
  rescheduleCount: number;
  notificationChannel: NotificationChannel;
  notificationConsent: boolean;
  confirmationReceipt?: ConfirmationReceipt;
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

export interface AdminAnalytics {
  totalBookings: number;
  totalRevenueInr: number;
  completedRevenueInr: number;
  averageRating: number | null;
  ratedCount: number;
  uniqueCustomers: number;
  repeatCustomerRate: number;
  cancellationRate: number;
  topServices: Array<{ name: string; count: number; revenueInr: number }>;
  staffBreakdown: Array<{ name: string; count: number; revenueInr: number }>;
  upcoming7Days: Array<{ date: string; count: number; revenueInr: number }>;
}

export interface AuditLogEntry {
  id: number;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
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
