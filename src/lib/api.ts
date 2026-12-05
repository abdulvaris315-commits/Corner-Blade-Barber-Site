import type {
  AdminBooking,
  AdminBookingsSummary,
  AuthUser,
  AvailabilityResponse,
  BookingStatus,
  CustomerBooking,
  GenderGroup,
  HairChatResponse,
  HairChatTurn,
  HairType,
  PricingTier,
  SecurityAuditCheck,
  ServiceItem,
  ServiceKind,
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
  me: (token: string) => request<{ user: AuthUser }>('/api/auth/me', { token }),

  chatHairType: (payload: { message: string; gender: GenderGroup; history: HairChatTurn[] }) =>
    request<HairChatResponse>('/api/chat/hair-type', { method: 'POST', body: payload }),

  services: () => request<{ services: ServiceItem[]; comboDiscountInr: number }>('/api/services'),

  availability: (
    date: string,
    serviceId: number,
    options?: {
      addonServiceId?: number | null;
      custom?: boolean;
      customDurationMinutes?: number | null;
    }
  ) => {
    const qs = new URLSearchParams({ date, serviceId: String(serviceId) });
    if (options?.addonServiceId) qs.set('addonServiceId', String(options.addonServiceId));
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
      pricingTier: PricingTier;
      date: string;
      time: string;
      isCustomSlot?: boolean;
      customDurationMinutes?: number | null;
      customStyleNote?: string;
      notes: string;
    }
  ) => request<{ booking: CustomerBooking }>('/api/bookings', { method: 'POST', body: payload, token }),

  myBookings: (token: string) =>
    request<{ bookings: CustomerBooking[] }>('/api/bookings/mine', { token }),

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

  securityAudit: () => request<{ checks: SecurityAuditCheck[] }>('/api/security/audit'),
};
