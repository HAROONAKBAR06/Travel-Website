import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Printer, Search, X } from 'lucide-react';
import {
  formatDateDisplay,
  formatMoney,
  type BookingDTO,
  type CurrencyCode,
  type CurrentUserDTO,
} from '../shared/types.ts';
import { authFetch, optionalAuthFetch } from '../lib/firebase.ts';

interface MyBookingsViewProps {
  currentUser: CurrentUserDTO | null;
  currency: CurrencyCode;
  onSignIn: () => void;
}

const STATUS_STYLE: Record<string, string> = {
  Pending: 'text-amber-800',
  'Awaiting Verification': 'text-sky-800',
  Confirmed: 'text-emerald-800',
  Completed: 'text-emerald-900',
  Cancelled: 'text-ink-muted',
  Rejected: 'text-red-700',
  Refunded: 'text-ink-secondary',
};

export function MyBookingsView({ currentUser, currency, onSignIn }: MyBookingsViewProps) {
  const [myBookings, setMyBookings] = useState<BookingDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [lookupRef, setLookupRef] = useState('');
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupResult, setLookupResult] = useState<{ booking: BookingDTO; qrDataUrl: string } | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);

  const [voucherModal, setVoucherModal] = useState<{ booking: BookingDTO; qrDataUrl: string } | null>(null);
  const [proofRefMap, setProofRefMap] = useState<Record<number, string>>({});
  const [actionMessage, setActionMessage] = useState('');

  const loadMine = useCallback(async () => {
    if (!currentUser) {
      setMyBookings([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/my-bookings');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load bookings.');
      setMyBookings(data.bookings ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load booking history.');
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    setLookupError('');
    setLookupResult(null);
    setLookupBusy(true);
    try {
      const params = new URLSearchParams({ ref: lookupRef.trim(), email: lookupEmail.trim() });
      const res = await fetch(`/api/bookings/lookup?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No booking found.');
      setLookupResult(data);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setLookupBusy(false);
    }
  };

  const handleOpenVoucher = async (booking: BookingDTO) => {
    try {
      const params = new URLSearchParams({ email: booking.contactEmail });
      const res = await optionalAuthFetch(`/api/bookings/${encodeURIComponent(booking.bookingRef)}/qr?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load voucher.');
      setVoucherModal({ booking, qrDataUrl: data.qrDataUrl });
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Could not open QR voucher.');
    }
  };

  const handleSubmitProof = async (booking: BookingDTO) => {
    const refVal = (proofRefMap[booking.id] ?? '').trim();
    if (refVal.length < 4) {
      setActionMessage('Enter a valid bank transfer reference (at least 4 characters).');
      return;
    }
    setActionMessage('');
    try {
      const res = await optionalAuthFetch(`/api/bookings/${encodeURIComponent(booking.bookingRef)}/bank-proof`, {
        method: 'POST',
        body: JSON.stringify({ email: booking.contactEmail, transferRef: refVal }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit reference.');
      setActionMessage(`Transfer reference recorded for ${booking.bookingRef}. Status is now Awaiting Verification.`);
      if (lookupResult?.booking.id === booking.id) {
        setLookupResult({
          ...lookupResult,
          booking: { ...booking, bankTransferRef: refVal, status: 'Awaiting Verification' },
        });
      }
      void loadMine();
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to submit proof.');
    }
  };

  const handleCancel = async (booking: BookingDTO) => {
    if (!currentUser) return;
    setActionMessage('');
    try {
      const res = await authFetch(`/api/my-bookings/${booking.id}/cancel`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not cancel booking.');
      setActionMessage(`Booking ${booking.bookingRef} cancelled and seats restored.`);
      void loadMine();
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Cancellation failed.');
    }
  };

  const renderBookingRow = (b: BookingDTO, allowCancel: boolean) => {
    const balance = Math.max(b.totalPkr - b.paidPkr, 0);
    return (
      <div key={b.id} className="p-5 sm:p-6 bg-surface border border-line rounded-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-mono font-semibold text-ocean tabular-nums">{b.bookingRef}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${STATUS_STYLE[b.status] ?? 'text-ink'}`}>{b.status}</span>
              <span aria-hidden="true">·</span>
              <span>{b.paymentMethod}</span>
            </div>
            <h3 className="text-lg font-semibold text-ink">{b.packageTitle}</h3>
            <p className="text-sm text-ink-secondary font-mono tabular-nums">
              {formatDateDisplay(b.departureDate)} · {b.departureCity} · {b.adults} Adult{b.adults !== 1 ? 's' : ''}
              {b.children > 0 ? `, ${b.children} Child` : ''}
            </p>
          </div>

          <div className="sm:text-right space-y-0.5 shrink-0">
            <p className="font-mono text-lg font-semibold text-ink tabular-nums">
              {formatMoney(b.totalPkr, currency)}
            </p>
            <p className="font-mono text-xs text-ink-muted tabular-nums">
              Paid: {formatMoney(b.paidPkr, currency)} · Balance: {formatMoney(balance, currency)}
            </p>
          </div>
        </div>

        {(b.status === 'Pending' || (b.status === 'Awaiting Verification' && b.bankTransferRef)) && (
          <div className="p-4 bg-canvas border border-line rounded-md flex flex-col sm:flex-row sm:items-center gap-3">
            {b.status === 'Pending' ? (
              <>
                <input
                  type="text"
                  value={proofRefMap[b.id] ?? ''}
                  onChange={(e) => setProofRefMap((prev) => ({ ...prev, [b.id]: e.target.value }))}
                  placeholder="Enter bank transfer reference (e.g. HBL-884120)"
                  className="flex-1 px-3 py-2 text-sm font-mono bg-surface border border-line rounded-md min-h-[40px]"
                />
                <button
                  type="button"
                  onClick={() => handleSubmitProof(b)}
                  className="px-4 py-2 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md whitespace-nowrap cursor-pointer min-h-[40px]"
                >
                  Submit Transfer Proof
                </button>
              </>
            ) : (
              <p className="text-xs text-ink-secondary">
                Bank reference <strong className="font-mono text-ink">{b.bankTransferRef}</strong> submitted and awaiting admin verification.
              </p>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-line flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-ink-muted">
            Lead traveller: <span className="text-ink font-medium">{b.contactName}</span> ({b.contactPhone})
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleOpenVoucher(b)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink bg-surface-muted hover:bg-line/70 rounded-md cursor-pointer min-h-[36px]"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View / Print Voucher</span>
            </button>
            {allowCancel && (b.status === 'Pending' || b.status === 'Awaiting Verification' || b.status === 'Confirmed') && (
              <button
                type="button"
                onClick={() => handleCancel(b)}
                className="px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-md cursor-pointer min-h-[36px]"
              >
                Cancel Booking
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className="py-12 md:py-16">
      <div className="max-w-[1040px] mx-auto px-5 md:px-8 space-y-10">
        <div className="space-y-2">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink">My Bookings</h1>
          <p className="text-[15px] text-ink-secondary">
            Track reservations, submit bank transfer references, download QR vouchers, or manage cancellations.
          </p>
        </div>

        {actionMessage && (
          <div className="p-4 bg-surface-muted border border-line rounded-md text-sm text-ink">
            {actionMessage}
          </div>
        )}

        {/* Guest lookup form */}
        <form onSubmit={handleLookup} className="p-6 bg-surface border border-line rounded-lg space-y-4">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink">Find a Guest Booking</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={lookupRef}
              onChange={(e) => setLookupRef(e.target.value)}
              placeholder="Booking ID (e.g. TRV-2027-123456)"
              className="px-3.5 py-2.5 text-sm font-mono bg-canvas border border-line rounded-md min-h-[44px]"
            />
            <input
              type="email"
              required
              value={lookupEmail}
              onChange={(e) => setLookupEmail(e.target.value)}
              placeholder="Booking email address"
              className="px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]"
            />
            <button
              type="submit"
              disabled={lookupBusy}
              className="px-5 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-md cursor-pointer min-h-[44px]"
            >
              {lookupBusy ? 'Searching...' : 'Look Up Booking'}
            </button>
          </div>
          {lookupError && <p className="text-xs text-red-700 font-medium">{lookupError}</p>}
        </form>

        {lookupResult && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-ink-muted">Lookup Result</h3>
            {renderBookingRow(lookupResult.booking, Boolean(currentUser))}
          </div>
        )}

        {/* Signed-in customer booking history */}
        <div className="space-y-4 pt-4 border-t border-line">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-xl font-semibold text-ink">Account Booking History</h2>
          </div>

          {!currentUser ? (
            <div className="p-8 bg-surface border border-line rounded-lg text-center space-y-4">
              <p className="text-sm text-ink-secondary max-w-md mx-auto">
                Sign in with Google to view all bookings tied to your email address and cancel trips directly.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="px-5 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[42px]"
              >
                Sign In with Google
              </button>
            </div>
          ) : loading ? (
            <p className="text-sm text-ink-muted py-6">Loading your bookings...</p>
          ) : error ? (
            <div className="p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">{error}</div>
          ) : myBookings.length === 0 ? (
            <p className="text-sm text-ink-muted py-6">
              You have no bookings under <span className="text-ink font-medium">{currentUser.email}</span> yet.
            </p>
          ) : (
            <div className="space-y-4">
              {myBookings.map((b) => renderBookingRow(b, true))}
            </div>
          )}
        </div>
      </div>

      {voucherModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ocean/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setVoucherModal(null)}
        >
          <div
            className="w-full max-w-xl bg-surface border border-line rounded-lg shadow-xl p-6 sm:p-8 space-y-6 print-voucher"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
              <div>
                <p className="font-display font-bold text-ocean text-lg">Indus Trails</p>
                <p className="text-xs text-ink-muted">Official Booking Voucher</p>
              </div>
              <button
                type="button"
                onClick={() => setVoucherModal(null)}
                className="p-2 rounded-md hover:bg-surface-muted no-print cursor-pointer"
                aria-label="Close voucher"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row justify-between gap-6 text-sm">
              <div className="space-y-2">
                <p className="font-mono text-xl font-semibold text-ocean tabular-nums">
                  {voucherModal.booking.bookingRef}
                </p>
                <p className="font-semibold text-ink">{voucherModal.booking.packageTitle}</p>
                <p className="text-ink-secondary">
                  Status: <strong className="text-ink">{voucherModal.booking.status}</strong>
                </p>
                <p className="text-ink-secondary font-mono tabular-nums">
                  Departure: {formatDateDisplay(voucherModal.booking.departureDate)} ({voucherModal.booking.departureCity})
                </p>
                <p className="text-ink-secondary">
                  Traveller: {voucherModal.booking.contactName}
                </p>
                <p className="text-ink-secondary font-mono tabular-nums">
                  Total: {formatMoney(voucherModal.booking.totalPkr, currency)} · Paid: {formatMoney(voucherModal.booking.paidPkr, currency)}
                </p>
              </div>
              <div className="shrink-0 flex flex-col items-center gap-1">
                <img src={voucherModal.qrDataUrl} alt="QR verification voucher" className="w-28 h-28 border border-line rounded p-1" />
                <span className="font-mono text-[10px] text-ink-muted">Scan at Pickup</span>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[40px]"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Print / Save PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
