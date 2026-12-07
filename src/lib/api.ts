import type {
  AdminAnalytics,
  AdminBooking,
  AdminBookingsSummary,
  AuditLogEntry,
  AuthUser,
  AvailabilityResponse,
  BookingStatus,
  CustomerBooking,
  GenderGroup,
  HairChatResponse,
  HairChatTurn,
  HairType,
  NotificationChannel,
  OwnerSetupStatus,
  PricingTier,
  SecurityAuditCheck,
  ServiceItem,
  ServiceKind,
  ShopHoliday,
  ShopSettings,
  StaffMember,
  StyleBadge,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(typeof data.error === 'string' ? data.error : 'Request failed.', res.status);
  }
  return data as T;
}

export const api = {
  me: (token: string) =>
    request<{ user: AuthUser; setupStatus: OwnerSetupStatus }>('/api/auth/me', { token }),

  adminSetupStatus: () => request<OwnerSetupStatus>('/api/admin/setup-status'),

  claimInitialOwner: (token: string) =>
    request<{ user: AuthUser }>('/api/admin/claim-owner', { method: 'POST', token }),

  chatHairType: (payload: { message: string; gender: GenderGroup; history: HairChatTurn[] }) =>
    request<HairChatResponse>('/api/chat/hair-type', { method: 'POST', body: payload }),

  services: () =>
    request<{
      services: ServiceItem[];
      staff: StaffMember[];
      settings: ShopSettings;
      holidays: ShopHoliday[];
      comboDiscountInr: number;
    }>('/api/services'),

  availability: (
    date: string,
    serviceId: number,
    options?: {
      addonServiceId?: number | null;
      staffId?: number | null;
      custom?: boolean;
      customDurationMinutes?: number | null;
    }
  ) => {
    const qs = new URLSearchParams({ date, serviceId: String(serviceId) });
    if (options?.addonServiceId) qs.set('addonServiceId', String(options.addonServiceId));
    if (options?.staffId) qs.set('staffId', String(options.staffId));
    if (options?.custom) qs.set('custom', 'true');
    if (options?.customDurationMinutes) {
      qs.set('customDurationMinutes', String(options.customDurationMinutes));
    }
    return request<AvailabilityResponse>(`/api/availability?${qs.toString()}`);
  },

  createBooking: (
    token: string,
    payload: {
      serviceId: number;
      addonServiceId?: number | null;
      staffId?: number | null;
      pricingTier: PricingTier;
      date: string;
      time: string;
      isCustomSlot?: boolean;
      customDurationMinutes?: number | null;
      customStyleNote?: string;
      notes: string;
      notificationChannel?: NotificationChannel;
      notificationConsent?: boolean;
      notificationPhone?: string;
    }
  ) => request<{ booking: CustomerBooking }>('/api/bookings', { method: 'POST', body: payload, token }),

  myBookings: (token: string) =>
    request<{
      policy: { cancellationCutoffHours: number; maxReschedules: number };
      bookings: CustomerBooking[];
    }>('/api/bookings/mine', { token }),

  rescheduleMyBooking: (
    token: string,
    id: number,
    payload: { date: string; time: string; staffId?: number | null }
  ) =>
    request<{
      id: number;
      date: string;
      time: string;
      staffId: number;
      staffName: string;
      rescheduleCount: number;
      reminderDueDate: string;
    }>(`/api/bookings/${id}/reschedule`, { method: 'PATCH', body: payload, token }),

  cancelMyBooking: (token: string, id: number) =>
    request<{ id: number; status: BookingStatus }>(`/api/bookings/${id}/cancel`, { method: 'PATCH', token }),

  rateMyBooking: (token: string, id: number, payload: { rating: number; ratingNote: string }) =>
    request<{ id: number; rating: number; ratingNote: string }>(`/api/bookings/${id}/rating`, {
      method: 'PATCH',
      body: payload,
      token,
    }),

  setReminderChoice: (token: string, id: number, choice: 'repeat' | 'new') =>
    request<{ id: number; reminderChoice: 'repeat' | 'new'; reminderSentAt: string }>(
      `/api/bookings/${id}/reminder-choice`,
      {
        method: 'PATCH',
        body: { choice },
        token,
      }
    ),

  adminAnalytics: (token: string) => request<AdminAnalytics>('/api/admin/analytics', { token }),

  adminBookings: (token: string, params?: { status?: string; date?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.date) qs.set('date', params.date);
    const query = qs.toString();
    return request<{ bookings: AdminBooking[]; summary: AdminBookingsSummary }>(
      `/api/admin/bookings${query ? `?${query}` : ''}`,
      { token }
    );
  },

  adminUpdateBookingStatus: (token: string, id: number, status: BookingStatus) =>
    request<{ id: number; status: BookingStatus }>(`/api/admin/bookings/${id}/status`, {
      method: 'PATCH',
      body: { status },
      token,
    }),

  adminServices: (token: string) =>
    request<{ services: ServiceItem[] }>('/api/admin/services', { token }),

  adminCreateService: (
    token: string,
    payload: {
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
  ) => request<{ service: ServiceItem }>('/api/admin/services', { method: 'POST', body: payload, token }),

  adminUpdateService: (
    token: string,
    id: number,
    payload: Partial<{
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
    }>
  ) => request<{ service: ServiceItem }>(`/api/admin/services/${id}`, { method: 'PATCH', body: payload, token }),

  adminSettings: (token: string) =>
    request<{ settings: ShopSettings; staff: StaffMember[]; holidays: ShopHoliday[] }>(
      '/api/admin/settings',
      { token }
    ),

  adminUpdateSettings: (token: string, payload: Partial<ShopSettings>) =>
    request<{ settings: ShopSettings }>('/api/admin/settings', {
      method: 'PATCH',
      body: payload,
      token,
    }),

  adminCreateStaff: (
    token: string,
    payload: {
      name: string;
      specialty: string;
      workDays: number[];
      openTime: string;
      closeTime: string;
      active: boolean;
    }
  ) => request<{ staff: StaffMember }>('/api/admin/staff', { method: 'POST', body: payload, token }),

  adminUpdateStaff: (
    token: string,
    id: number,
    payload: Partial<{
      name: string;
      specialty: string;
      workDays: number[];
      openTime: string;
      closeTime: string;
      active: boolean;
    }>
  ) => request<{ staff: StaffMember }>(`/api/admin/staff/${id}`, { method: 'PATCH', body: payload, token }),

  adminAddHoliday: (token: string, payload: { holidayDate: string; label: string }) =>
    request<{ holiday: ShopHoliday }>('/api/admin/holidays', {
      method: 'POST',
      body: payload,
      token,
    }),

  adminDeleteHoliday: (token: string, id: number) =>
    request<{ id: number; deleted: boolean }>(`/api/admin/holidays/${id}`, {
      method: 'DELETE',
      token,
    }),

  adminAuditLogs: (token: string) =>
    request<{ logs: AuditLogEntry[] }>('/api/admin/audit-logs', { token }),

  securityAudit: (token: string) =>
    request<{ checkedAt: string; checks: SecurityAuditCheck[] }>('/api/security/audit', { token }),
};
