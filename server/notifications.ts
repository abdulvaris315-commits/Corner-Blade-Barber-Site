export interface BookingNotificationPayload {
  bookingId: number;
  customerName: string;
  customerEmail: string;
  phone: string;
  channel: 'none' | 'email' | 'whatsapp';
  consent: boolean;
  serviceName: string;
  addonServiceName: string | null;
  staffName: string;
  date: string;
  time: string;
  priceInr: number;
  action: 'confirmed' | 'rescheduled';
}

export interface ConfirmationReceipt {
  channel: 'none' | 'email' | 'whatsapp';
  consentRecorded: boolean;
  summaryText: string;
  whatsappUrl: string | null;
  mailtoUrl: string | null;
}

export function buildConfirmationReceipt(payload: BookingNotificationPayload): ConfirmationReceipt {
  const serviceLine = payload.addonServiceName
    ? `${payload.serviceName} + ${payload.addonServiceName}`
    : payload.serviceName;

  const verb = payload.action === 'rescheduled' ? 'rescheduled' : 'confirmed';
  const summaryText = `Alder Barbershop: Booking #${payload.bookingId} ${verb} for ${payload.customerName} — ${serviceLine} with ${payload.staffName} on ${payload.date} at ${payload.time} (₹${payload.priceInr}).`;

  if (!payload.consent || payload.channel === 'none') {
    return {
      channel: 'none',
      consentRecorded: false,
      summaryText,
      whatsappUrl: null,
      mailtoUrl: null,
    };
  }

  const digits = payload.phone.replace(/\D/g, '');
  const whatsappUrl =
    payload.channel === 'whatsapp' && digits.length >= 10
      ? `https://wa.me/${digits}?text=${encodeURIComponent(summaryText)}`
      : null;

  const mailtoUrl =
    payload.channel === 'email' && payload.customerEmail
      ? `mailto:${encodeURIComponent(payload.customerEmail)}?subject=${encodeURIComponent(
          `Alder Barbershop Booking #${payload.bookingId} ${verb}`
        )}&body=${encodeURIComponent(summaryText)}`
      : null;

  return {
    channel: payload.channel,
    consentRecorded: true,
    summaryText,
    whatsappUrl,
    mailtoUrl,
  };
}
