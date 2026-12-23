export type UserRole = 'customer' | 'booking_manager' | 'content_manager' | 'super_admin';

export type BookingStatus =
  | 'Pending'
  | 'Awaiting Verification'
  | 'Confirmed'
  | 'Cancelled'
  | 'Rejected'
  | 'Refunded'
  | 'Completed';

export type PaymentMethod = 'Safepay' | 'JazzCash' | 'Easypaisa' | 'Bank Transfer' | 'Cash';

export type CurrencyCode = 'PKR' | 'USD' | 'AED';

export interface ItineraryDay {
  day: number;
  title: string;
  details: string;
}

export interface DestinationDTO {
  id: number;
  slug: string;
  name: string;
  region: string;
  description: string;
  bestSeason: string;
  coverImage: string;
  featured: boolean;
}

export interface DepartureDTO {
  id: number;
  packageId: number;
  departureDate: string;
  departureCity: string;
  totalSeats: number;
  availableSeats: number;
  priceOverridePkr: number | null;
  status: string;
}

export interface ReviewDTO {
  id: number;
  packageId: number;
  authorName: string;
  rating: number;
  comment: string;
  approved: boolean;
  createdAt: string;
}

export interface PackageDTO {
  id: number;
  slug: string;
  destinationId: number;
  destinationName: string;
  destinationRegion: string;
  title: string;
  category: string;
  durationDays: number;
  durationNights: number;
  departureCity: string;
  pricePkr: number;
  childPricePkr: number;
  discountPercent: number;
  coverImage: string;
  description: string;
  itinerary: ItineraryDay[];
  included: string[];
  excluded: string[];
  cancellationPolicy: string;
  featured: boolean;
  status: string;
  departures: DepartureDTO[];
  avgRating: number;
  reviewCount: number;
}

export interface PaymentDTO {
  id: number;
  bookingId: number;
  amountPkr: number;
  method: string;
  transactionRef: string;
  status: string;
  notes: string;
  verifiedAt: string | null;
  createdAt: string;
}

export interface BookingDTO {
  id: number;
  bookingRef: string;
  packageId: number;
  packageTitle: string;
  destinationName: string;
  departureId: number;
  departureDate: string;
  departureCity: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  emergencyContact: string;
  accommodationPref: string;
  adults: number;
  children: number;
  specialRequests: string;
  couponCode: string;
  subtotalPkr: number;
  discountPkr: number;
  totalPkr: number;
  advancePkr: number;
  paidPkr: number;
  status: BookingStatus;
  paymentMethod: PaymentMethod;
  bankTransferRef: string;
  adminNotes: string;
  createdAt: string;
  payments?: PaymentDTO[];
}

export interface CurrentUserDTO {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
}

export interface CouponDTO {
  id: number;
  code: string;
  discountPercent: number;
  minAmountPkr: number;
  active: boolean;
  expiresAt: string;
}

export interface ContactMessageDTO {
  id: number;
  name: string;
  email: string;
  phone: string;
  type: string;
  destinationPref: string;
  travellers: number;
  budgetPkr: number;
  travelDate: string;
  message: string;
  status: string;
  createdAt: string;
}

export interface AuditLogDTO {
  id: number;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export const EXCHANGE_RATES: Record<CurrencyCode, number> = {
  PKR: 1,
  USD: 1 / 278,
  AED: 1 / 75.7,
};

export function formatMoney(amountPkr: number, currency: CurrencyCode = 'PKR'): string {
  const safe = Number.isFinite(amountPkr) ? amountPkr : 0;
  if (currency === 'PKR') {
    return `PKR ${Math.round(safe).toLocaleString('en-US')}`;
  }
  const converted = safe * EXCHANGE_RATES[currency];
  return `${currency} ${Math.round(converted).toLocaleString('en-US')}`;
}

export function formatDateDisplay(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const STAFF_ROLES: UserRole[] = ['booking_manager', 'content_manager', 'super_admin'];

export function isStaffRole(role?: string | null): boolean {
  return Boolean(role && STAFF_ROLES.includes(role as UserRole));
}
