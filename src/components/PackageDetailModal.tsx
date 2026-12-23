import { FormEvent, useEffect, useState } from 'react';
import { CalendarDays, Check, MapPin, Star, X } from 'lucide-react';
import {
  formatDateDisplay,
  formatMoney,
  type CurrencyCode,
  type DepartureDTO,
  type PackageDTO,
  type ReviewDTO,
} from '../shared/types.ts';
import { ResilientImage } from './ResilientImage.tsx';
import { optionalAuthFetch } from '../lib/firebase.ts';

interface PackageDetailModalProps {
  packageId: number | null;
  currency: CurrencyCode;
  onClose: () => void;
  onBookPackage: (pkg: PackageDTO, selectedDeparture: DepartureDTO | null) => void;
}

export function PackageDetailModal({
  packageId,
  currency,
  onClose,
  onBookPackage,
}: PackageDetailModalProps) {
  const [pkg, setPkg] = useState<(PackageDTO & { reviews: ReviewDTO[] }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedDepId, setSelectedDepId] = useState<number | null>(null);

  const [reviewName, setReviewName] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    if (!packageId) {
      setPkg(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    setReviewFeedback('');

    fetch(`/api/packages/${packageId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load package.');
        if (!cancelled) {
          setPkg(data.pkg);
          const firstOpen = (data.pkg.departures as DepartureDTO[]).find(
            (d) => d.status === 'open' && d.availableSeats > 0,
          );
          setSelectedDepId(firstOpen?.id ?? data.pkg.departures[0]?.id ?? null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);

    return () => {
      cancelled = true;
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [packageId, onClose]);

  if (!packageId) return null;

  const selectedDep = pkg?.departures.find((d) => d.id === selectedDepId) ?? null;
  const basePrice = selectedDep?.priceOverridePkr ?? pkg?.pricePkr ?? 0;
  const finalPrice = pkg ? Math.round(basePrice * (1 - pkg.discountPercent / 100)) : 0;

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pkg) return;
    setSubmittingReview(true);
    setReviewFeedback('');
    try {
      const res = await optionalAuthFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          packageId: pkg.id,
          authorName: reviewName,
          rating: reviewRating,
          comment: reviewComment,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit review.');
      setReviewFeedback(data.message || 'Review submitted for approval.');
      setReviewName('');
      setReviewComment('');
      setReviewRating(5);
    } catch (err) {
      setReviewFeedback(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-ocean/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pkg-detail-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-surface border border-line rounded-lg shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-6 py-4 bg-surface/95 backdrop-blur-sm border-b border-line">
          <div className="flex items-center gap-2 text-xs text-ink-muted min-w-0 truncate">
            {pkg ? (
              <>
                <span className="font-medium text-ink">{pkg.destinationName}</span>
                <span aria-hidden="true">·</span>
                <span>{pkg.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {pkg.durationDays}D / {pkg.durationNights}N
                </span>
              </>
            ) : (
              <span>Package Details</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-10 h-10 rounded-md text-ink-secondary hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
            aria-label="Close package details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 sm:p-8 space-y-8">
          {loading && (
            <div className="py-16 text-center text-sm text-ink-muted">Loading package details...</div>
          )}

          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
              {error}
            </div>
          )}

          {pkg && !loading && (
            <>
              <ResilientImage
                src={pkg.coverImage}
                alt={pkg.title}
                fallbackTitle={pkg.title}
                aspectClassName="aspect-[16/9] rounded-md"
              />

              <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
                <div className="space-y-2.5 max-w-xl">
                  <h2 id="pkg-detail-title" className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink">
                    {pkg.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      {pkg.destinationName}, {pkg.destinationRegion}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Departs {pkg.departureCity}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-ink font-medium font-mono tabular-nums">
                      <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
                      {pkg.avgRating.toFixed(1)}
                    </span>
                  </div>
                  <p className="text-[15px] text-ink-secondary leading-relaxed pt-1">{pkg.description}</p>
                </div>

                <div className="shrink-0 p-5 bg-canvas border border-line rounded-lg min-w-[220px] space-y-3">
                  <div>
                    <p className="text-xs text-ink-muted">Price per adult</p>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className="font-mono text-2xl font-semibold text-ink tabular-nums">
                        {formatMoney(finalPrice, currency)}
                      </span>
                      {pkg.discountPercent > 0 && (
                        <span className="font-mono text-xs text-ink-muted line-through tabular-nums">
                          {formatMoney(basePrice, currency)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted mt-1 font-mono tabular-nums">
                      Child: {formatMoney(Math.round(pkg.childPricePkr * (1 - pkg.discountPercent / 100)), currency)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!selectedDep || selectedDep.status !== 'open' || selectedDep.availableSeats <= 0}
                    onClick={() => onBookPackage(pkg, selectedDep)}
                    className="w-full px-5 py-3 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:bg-line disabled:text-ink-muted rounded-md transition-colors cursor-pointer min-h-[44px]"
                  >
                    {selectedDep && selectedDep.availableSeats > 0 && selectedDep.status === 'open'
                      ? 'Book Selected Date'
                      : 'No Seats Available'}
                  </button>
                </div>
              </div>

              {/* Independent Departure Schedules */}
              <div className="space-y-4 pt-6 border-t border-line">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-accent" aria-hidden="true" />
                  <h3 className="text-lg font-semibold text-ink">Available Departure Dates</h3>
                </div>

                {pkg.departures.length === 0 ? (
                  <p className="text-sm text-ink-muted">No scheduled departures yet. Request a custom trip date instead.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {pkg.departures.map((dep) => {
                      const isSelected = dep.id === selectedDepId;
                      const soldOut = dep.status !== 'open' || dep.availableSeats <= 0;
                      return (
                        <button
                          key={dep.id}
                          type="button"
                          onClick={() => setSelectedDepId(dep.id)}
                          className={`p-4 text-left rounded-md border transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-accent bg-surface-muted'
                              : 'border-line bg-surface hover:border-ink/30'
                          } ${soldOut ? 'opacity-60' : ''}`}
                        >
                          <p className="text-sm font-semibold text-ink font-mono tabular-nums">
                            {formatDateDisplay(dep.departureDate)}
                          </p>
                          <p className="text-xs text-ink-muted mt-1">{dep.departureCity}</p>
                          <p className="text-xs font-medium mt-2 font-mono tabular-nums text-ink-secondary">
                            {soldOut ? 'Sold out' : `${dep.availableSeats} of ${dep.totalSeats} seats left`}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Day-by-day Itinerary */}
              <div className="space-y-4 pt-6 border-t border-line">
                <h3 className="text-lg font-semibold text-ink">Day-by-Day Itinerary</h3>
                <div className="divide-y divide-line border-y border-line">
                  {pkg.itinerary.map((day) => (
                    <div key={day.day} className="py-4 grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-6">
                      <span className="sm:col-span-2 font-mono text-xs font-medium text-accent pt-0.5 tabular-nums">
                        Day {day.day}
                      </span>
                      <div className="sm:col-span-10 space-y-1">
                        <h4 className="text-sm font-semibold text-ink">{day.title}</h4>
                        <p className="text-sm text-ink-secondary leading-relaxed">{day.details}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Included / Excluded */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-2">
                <div className="space-y-3">
                  <h3 className="text-base font-semibold text-ink">Included in this package</h3>
                  <ul className="space-y-2">
                    {pkg.included.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-sm text-ink-secondary">
                        <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-3">
                  <h3 className="text-base font-semibold text-ink">Not included</h3>
                  <ul className="space-y-2 text-sm text-ink-secondary list-disc pl-5">
                    {pkg.excluded.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <p className="pt-3 text-xs text-ink-muted leading-relaxed">
                    <span className="font-medium text-ink">Cancellation policy:</span> {pkg.cancellationPolicy}
                  </p>
                </div>
              </div>

              {/* Reviews */}
              <div className="space-y-6 pt-6 border-t border-line">
                <h3 className="text-lg font-semibold text-ink">
                  Traveller Reviews ({pkg.reviews.length})
                </h3>

                {pkg.reviews.length > 0 && (
                  <div className="space-y-4">
                    {pkg.reviews.map((rev) => (
                      <div key={rev.id} className="p-4 bg-canvas border border-line rounded-md space-y-1.5">
                        <div className="flex items-center justify-between gap-4 text-xs">
                          <span className="font-semibold text-ink">{rev.authorName}</span>
                          <span className="font-mono text-ink-muted tabular-nums">{rev.rating} / 5</span>
                        </div>
                        <p className="text-sm text-ink-secondary leading-relaxed">{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleReviewSubmit} className="p-5 bg-canvas border border-line rounded-lg space-y-4">
                  <h4 className="text-sm font-semibold text-ink">Leave a review</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <input
                      type="text"
                      required
                      value={reviewName}
                      onChange={(e) => setReviewName(e.target.value)}
                      placeholder="Your name"
                      className="sm:col-span-2 px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md min-h-[42px]"
                    />
                    <select
                      value={reviewRating}
                      onChange={(e) => setReviewRating(Number(e.target.value))}
                      className="px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md min-h-[42px]"
                    >
                      <option value={5}>5 Stars</option>
                      <option value={4}>4 Stars</option>
                      <option value={3}>3 Stars</option>
                      <option value={2}>2 Stars</option>
                      <option value={1}>1 Star</option>
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    required
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Share your experience with this tour..."
                    className="w-full px-3.5 py-2.5 text-sm bg-surface border border-line rounded-md"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-ink-muted">{reviewFeedback}</span>
                    <button
                      type="submit"
                      disabled={submittingReview}
                      className="px-4 py-2 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-md cursor-pointer min-h-[40px]"
                    >
                      {submittingReview ? 'Submitting...' : 'Submit Review'}
                    </button>
                  </div>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
