import { FormEvent, useEffect, useState } from 'react';
import { CheckCircle2, Printer, X } from 'lucide-react';
import {
  formatDateDisplay,
  formatMoney,
  type CurrencyCode,
  type CurrentUserDTO,
  type DepartureDTO,
  type PackageDTO,
  type PaymentMethod,
} from '../shared/types.ts';
import { optionalAuthFetch } from '../lib/firebase.ts';

interface BookingModalProps {
  pkg: PackageDTO | null;
  initialDeparture: DepartureDTO | null;
  currency: CurrencyCode;
  currentUser: CurrentUserDTO | null;
  onClose: () => void;
  onSuccess: () => void;
}

const PAYMENT_OPTIONS: { method: PaymentMethod; note: string }[] = [
  { method: 'Bank Transfer', note: 'Submit reference for verification' },
  { method: 'Safepay', note: 'Cards & local checkout (pending setup)' },
  { method: 'JazzCash', note: 'Mobile wallet (pending merchant keys)' },
  { method: 'Easypaisa', note: 'Mobile wallet (pending merchant keys)' },
  { method: 'Cash', note: 'Pay at Islamabad / Lahore office' },
];

interface ConfirmedBookingState {
  bookingRef: string;
  packageTitle: string;
  departureDate: string;
  departureCity: string;
  contactName: string;
  contactEmail: string;
  adults: number;
  children: number;
  totalPkr: number;
  advancePkr: number;
  status: string;
  paymentMethod: string;
  qrDataUrl: string;
}

export function BookingModal({
  pkg,
  initialDeparture,
  currency,
  currentUser,
  onClose,
  onSuccess,
}: BookingModalProps) {
  const [departureId, setDepartureId] = useState<number | null>(null);
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [accommodationPref, setAccommodationPref] = useState('Family Room');
  const [specialRequests, setSpecialRequests] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountPercent: number } | null>(null);
  const [couponMessage, setCouponMessage] = useState('');
  const [payAdvanceOnly, setPayAdvanceOnly] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Bank Transfer');
  const [bankTransferRef, setBankTransferRef] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState<ConfirmedBookingState | null>(null);

  useEffect(() => {
    if (!pkg) return;
    setConfirmed(null);
    setError('');
    setCouponMessage('');
    setAppliedCoupon(null);
    setCouponInput('');
    setBankTransferRef('');
    setContactName(currentUser?.fullName ?? '');
    setContactEmail(currentUser?.email ?? '');
    setContactPhone(currentUser?.phone ?? '');
    const openDep =
      (initialDeparture && initialDeparture.status === 'open' && initialDeparture.availableSeats > 0
        ? initialDeparture
        : pkg.departures.find((d) => d.status === 'open' && d.availableSeats > 0)) ?? null;
    setDepartureId(openDep?.id ?? null);

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [pkg, initialDeparture, currentUser, onClose]);

  if (!pkg) return null;

  const selectedDep = pkg.departures.find((d) => d.id === departureId) ?? null;
  const maxSeats = selectedDep?.availableSeats ?? 0;
  const totalTravellers = adults + children;

  const baseAdult = selectedDep?.priceOverridePkr ?? pkg.pricePkr;
  const adultPrice = Math.round(baseAdult * (1 - pkg.discountPercent / 100));
  const childPrice = Math.round(pkg.childPricePkr * (1 - pkg.discountPercent / 100));
  const subtotalPkr = adultPrice * adults + childPrice * children;
  const discountPkr = appliedCoupon ? Math.round((subtotalPkr * appliedCoupon.discountPercent) / 100) : 0;
  const totalPkr = Math.max(subtotalPkr - discountPkr, 0);
  const dueNowPkr = payAdvanceOnly ? Math.round(totalPkr * 0.3) : totalPkr;

  const handleCheckCoupon = async () => {
    setCouponMessage('');
    if (!couponInput.trim()) return;
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: couponInput.trim(), subtotalPkr }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAppliedCoupon(null);
        setCouponMessage(data.error || 'Invalid promo code.');
        return;
      }
      setAppliedCoupon({
        code: data.coupon.code,
        discountPercent: data.coupon.discountPercent,
      });
      setCouponMessage(`${data.coupon.code} applied (${data.coupon.discountPercent}% off).`);
    } catch {
      setCouponMessage('Could not check promo code.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!selectedDep) {
      setError('Select an open departure date.');
      return;
    }
    if (totalTravellers > maxSeats) {
      setError(`Only ${maxSeats} seats are left on this departure date.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await optionalAuthFetch('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          packageId: pkg.id,
          departureId: selectedDep.id,
          contactName,
          contactEmail,
          contactPhone,
          emergencyContact,
          accommodationPref,
          adults,
          children,
          specialRequests,
          couponCode: appliedCoupon?.code ?? '',
          paymentMethod,
          bankTransferRef,
          payAdvanceOnly,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not complete booking.');
      }
      setConfirmed({
        bookingRef: data.booking.bookingRef,
        packageTitle: data.booking.packageTitle,
        departureDate: data.booking.departureDate,
        departureCity: data.booking.departureCity,
        contactName: data.booking.contactName,
        contactEmail: data.booking.contactEmail,
        adults: data.booking.adults,
        children: data.booking.children,
        totalPkr: data.booking.totalPkr,
        advancePkr: data.booking.advancePkr,
        status: data.booking.status,
        paymentMethod: data.booking.paymentMethod,
        qrDataUrl: data.qrDataUrl,
      });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create booking.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-ocean/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto bg-surface border border-line rounded-lg shadow-xl print-voucher"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-surface/95 backdrop-blur-sm border-b border-line no-print">
          <h2 id="booking-modal-title" className="text-lg font-semibold text-ink">
            {confirmed ? 'Booking Summary & Voucher' : `Book ${pkg.title}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-10 h-10 rounded-md text-ink-secondary hover:text-ink hover:bg-surface-muted cursor-pointer"
            aria-label="Close booking modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {confirmed ? (
          <div className="p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-accent shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="text-xl font-semibold text-ink">
                  Reservation created — {confirmed.status}
                </h3>
                <p className="text-sm text-ink-secondary leading-relaxed">
                  {confirmed.status === 'Awaiting Verification'
                    ? 'Your bank transfer reference is recorded. Our booking team will verify payment and mark your booking Confirmed.'
                    : 'Your seats are temporarily reserved. Complete payment and submit your transfer reference inside My Bookings so our team can confirm your reservation.'}
                </p>
              </div>
            </div>

            <div className="p-6 bg-canvas border border-line rounded-lg flex flex-col sm:flex-row justify-between gap-6">
              <div className="space-y-3 text-sm">
                <div>
                  <p className="text-xs text-ink-muted">Booking Reference</p>
                  <p className="font-mono text-xl font-semibold text-ocean tabular-nums">
                    {confirmed.bookingRef}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-ink-muted">Package</p>
                  <p className="font-semibold text-ink">{confirmed.packageTitle}</p>
                </div>
                <div className="flex flex-wrap gap-6">
                  <div>
                    <p className="text-xs text-ink-muted">Departure</p>
                    <p className="font-mono tabular-nums text-ink">
                      {formatDateDisplay(confirmed.departureDate)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-ink-muted">Pickup City</p>
                    <p className="text-ink">{confirmed.departureCity}</p>
                  </div>
                  <div>
                    <p className="text-xs text-ink-muted">Travellers</p>
                    <p className="text-ink font-mono tabular-nums">
                      {confirmed.adults} Adult{confirmed.adults !== 1 ? 's' : ''}
                      {confirmed.children > 0 ? `, ${confirmed.children} Child${confirmed.children !== 1 ? 'ren' : ''}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-6 pt-2 border-t border-line">
                  <div>
                    <p className="text-xs text-ink-muted">Total Amount</p>
                    <p className="font-mono text-lg font-semibold text-ink tabular-nums">
                      {formatMoney(confirmed.totalPkr, currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-ink-muted">Due Now ({confirmed.paymentMethod})</p>
                    <p className="font-mono text-lg font-semibold text-accent tabular-nums">
                      {formatMoney(confirmed.advancePkr, currency)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="shrink-0 flex flex-col items-center justify-center gap-2 bg-surface border border-line rounded-md p-4">
                <img src={confirmed.qrDataUrl} alt={`QR verification code for ${confirmed.bookingRef}`} className="w-32 h-32" />
                <span className="font-mono text-[11px] text-ink-muted">Voucher Verification QR</span>
              </div>
            </div>

            <div className="text-xs text-ink-muted leading-relaxed">
              Save booking ID <strong className="text-ink font-mono">{confirmed.bookingRef}</strong> and email{' '}
              <strong className="text-ink">{confirmed.contactEmail}</strong> to check status or print your voucher later from My Bookings.
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 no-print pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-ink bg-surface border border-line hover:bg-surface-muted rounded-md cursor-pointer min-h-[42px]"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Print / Save PDF Voucher</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[42px]"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6">
            {error && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-md text-sm text-red-800 font-medium">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="bk-dep" className="block text-sm font-medium text-ink">
                  Departure date
                </label>
                <select
                  id="bk-dep"
                  value={departureId ?? ''}
                  onChange={(e) => setDepartureId(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md min-h-[44px]"
                >
                  {pkg.departures.map((d) => (
                    <option
                      key={d.id}
                      value={d.id}
                      disabled={d.status !== 'open' || d.availableSeats <= 0}
                    >
                      {formatDateDisplay(d.departureDate)} — {d.departureCity} ({d.availableSeats} seats left)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="bk-adults" className="block text-sm font-medium text-ink">
                    Adults
                  </label>
                  <input
                    id="bk-adults"
                    type="number"
                    min={1}
                    max={Math.max(maxSeats, 1)}
                    value={adults}
                    onChange={(e) => setAdults(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-surface border border-line rounded-md min-h-[44px]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="bk-children" className="block text-sm font-medium text-ink">
                    Children
                  </label>
                  <input
                    id="bk-children"
                    type="number"
                    min={0}
                    max={15}
                    value={children}
                    onChange={(e) => setChildren(Math.max(0, Number(e.target.value)))}
                    className="w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-surface border border-line rounded-md min-h-[44px]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="bk-name" className="block text-sm font-medium text-ink">
                  Lead traveller name
                </label>
                <input
                  id="bk-name"
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Usman Tariq"
                  className="w-full px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="bk-email" className="block text-sm font-medium text-ink">
                  Email address
                </label>
                <input
                  id="bk-email"
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="usman@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="bk-phone" className="block text-sm font-medium text-ink">
                  Phone / WhatsApp number
                </label>
                <input
                  id="bk-phone"
                  type="tel"
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+92 300 1234567"
                  className="w-full px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="bk-emergency" className="block text-sm font-medium text-ink">
                  Emergency contact <span className="text-ink-muted font-normal">(optional)</span>
                </label>
                <input
                  id="bk-emergency"
                  type="text"
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder="Name & phone"
                  className="w-full px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md min-h-[44px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="bk-room" className="block text-sm font-medium text-ink">
                  Accommodation preference
                </label>
                <select
                  id="bk-room"
                  value={accommodationPref}
                  onChange={(e) => setAccommodationPref(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md min-h-[44px]"
                >
                  <option value="Family Room">Family Room</option>
                  <option value="Couple / Private Room">Couple / Private Room</option>
                  <option value="Separate Male Sharing">Separate Male Sharing</option>
                  <option value="Separate Female Sharing">Separate Female Sharing</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="bk-coupon" className="block text-sm font-medium text-ink">
                  Promo code <span className="text-ink-muted font-normal">(try WINTER10)</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="bk-coupon"
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="WINTER10"
                    className="flex-1 px-3.5 py-2.5 text-sm font-mono uppercase bg-surface border border-line rounded-md min-h-[44px]"
                  />
                  <button
                    type="button"
                    onClick={handleCheckCoupon}
                    className="px-4 py-2 text-sm font-medium text-ink bg-surface-muted hover:bg-line/70 rounded-md cursor-pointer shrink-0 min-h-[44px]"
                  >
                    Apply
                  </button>
                </div>
                {couponMessage && (
                  <p className="text-xs text-ink-secondary">{couponMessage}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bk-requests" className="block text-sm font-medium text-ink">
                Special requests <span className="text-ink-muted font-normal">(dietary, seating, pickup point)</span>
              </label>
              <textarea
                id="bk-requests"
                rows={2}
                value={specialRequests}
                onChange={(e) => setSpecialRequests(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md"
              />
            </div>

            {/* Payment Method */}
            <div className="space-y-3 pt-4 border-t border-line">
              <h3 className="text-sm font-semibold text-ink">Payment method</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {PAYMENT_OPTIONS.map((opt) => {
                  const selected = paymentMethod === opt.method;
                  return (
                    <button
                      key={opt.method}
                      type="button"
                      onClick={() => setPaymentMethod(opt.method)}
                      className={`p-3 text-left rounded-md border transition-colors cursor-pointer ${
                        selected ? 'border-accent bg-surface-muted' : 'border-line bg-surface hover:border-ink/30'
                      }`}
                    >
                      <p className="text-sm font-medium text-ink">{opt.method}</p>
                      <p className="text-xs text-ink-muted mt-0.5">{opt.note}</p>
                    </button>
                  );
                })}
              </div>

              {paymentMethod === 'Bank Transfer' && (
                <div className="p-4 bg-canvas border border-line rounded-md space-y-2.5 text-xs text-ink-secondary">
                  <p>
                    <strong className="text-ink">HBL Business Account:</strong> Indus Trails Pvt Ltd · IBAN:{' '}
                    <span className="font-mono text-ink">PK12 HABB 0004 5678 9012 3401</span>
                  </p>
                  <div className="space-y-1">
                    <label htmlFor="bk-bankref" className="block font-medium text-ink">
                      Transfer reference / TID (optional now — can submit later in My Bookings)
                    </label>
                    <input
                      id="bk-bankref"
                      type="text"
                      value={bankTransferRef}
                      onChange={(e) => setBankTransferRef(e.target.value)}
                      placeholder="e.g. HBL-99482710"
                      className="w-full px-3 py-2 text-sm font-mono bg-surface border border-line rounded-md min-h-[40px]"
                    />
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2.5 text-sm text-ink pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={payAdvanceOnly}
                  onChange={(e) => setPayAdvanceOnly(e.target.checked)}
                  className="w-4 h-4 accent-accent"
                />
                <span>Reserve with 30% advance payment now (remaining balance before departure)</span>
              </label>
            </div>

            {/* Summary & Submit */}
            <div className="p-5 bg-canvas border border-line rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 text-sm">
                <div className="flex items-center gap-4 text-ink-muted font-mono tabular-nums text-xs">
                  <span>Subtotal: {formatMoney(subtotalPkr, currency)}</span>
                  {discountPkr > 0 && <span>Discount: -{formatMoney(discountPkr, currency)}</span>}
                </div>
                <p className="font-mono text-xl font-semibold text-ink tabular-nums">
                  Due now: {formatMoney(dueNowPkr, currency)}
                </p>
                {payAdvanceOnly && (
                  <p className="text-xs text-ink-muted font-mono tabular-nums">
                    Total trip price: {formatMoney(totalPkr, currency)}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedDep}
                className="px-6 py-3 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-md whitespace-nowrap shrink-0 cursor-pointer min-h-[44px]"
              >
                {submitting ? 'Reserving seats...' : 'Confirm Reservation'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
