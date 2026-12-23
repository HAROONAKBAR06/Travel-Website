import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Lock, MessageCircle, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import {
  formatDateDisplay,
  formatMoney,
  isStaffRole,
  type AuditLogDTO,
  type BookingDTO,
  type BookingStatus,
  type ContactMessageDTO,
  type CouponDTO,
  type CurrentUserDTO,
  type DestinationDTO,
  type PackageDTO,
  type ReviewDTO,
  type UserRole,
} from '../shared/types.ts';
import {
  adminFetch,
  authFetch,
  getAdminElevationToken,
  setAdminElevationToken,
} from '../lib/firebase.ts';

interface AdminStats {
  totalBookings: number;
  confirmedRevenuePkr: number;
  pendingVerificationCount: number;
  totalCustomers: number;
  activePackages: number;
  openInquiries: number;
  pendingReviews: number;
}

interface AdminUserRow {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  createdAt: string;
}

interface AdminOverviewData {
  stats: AdminStats;
  packages: PackageDTO[];
  destinations: DestinationDTO[];
  bookings: BookingDTO[];
  coupons: CouponDTO[];
  messages: ContactMessageDTO[];
  reviews: (ReviewDTO & { packageTitle: string })[];
  users: AdminUserRow[];
  auditLogs: AuditLogDTO[];
}

type AdminTab =
  | 'bookings'
  | 'packages'
  | 'departures'
  | 'coupons'
  | 'reviews'
  | 'inquiries'
  | 'staff'
  | 'logs';

interface AdminDashboardProps {
  currentUser: CurrentUserDTO | null;
  onSignIn: () => void;
  onGoHome: () => void;
  onCatalogChanged: () => void;
}

const IMAGE_PRESETS = [
  { label: 'Hunza Valley', url: '/src/assets/images/pk_hero_hunza_1798053157039.jpg' },
  { label: 'Skardu Lake', url: '/src/assets/images/pk_dest_skardu_1798053156551.jpg' },
  { label: 'Swat River', url: '/src/assets/images/pk_dest_swat_1798053157381.jpg' },
  { label: 'Naran Saif-ul-Mulook', url: '/src/assets/images/pk_dest_naran_1798053155447.jpg' },
  { label: 'Kashmir Neelum', url: '/src/assets/images/pk_dest_kashmir_1798053155452.jpg' },
  { label: 'Murree & Nathia Gali', url: '/src/assets/images/pk_dest_murree_1798053156964.jpg' },
];

const BOOKING_STATUS_OPTIONS: BookingStatus[] = [
  'Pending',
  'Awaiting Verification',
  'Confirmed',
  'Cancelled',
  'Rejected',
  'Refunded',
  'Completed',
];

export function AdminDashboard({ currentUser, onSignIn, onGoHome, onCatalogChanged }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('bookings');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Two-factor admin passcode state
  const [securityChecking, setSecurityChecking] = useState(false);
  const [needsPasscodeSetup, setNeedsPasscodeSetup] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(Boolean(getAdminElevationToken()));
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [securityError, setSecurityError] = useState('');
  const [securityBusy, setSecurityBusy] = useState(false);

  // New Package Form
  const [showPkgForm, setShowPkgForm] = useState(false);
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgDestId, setPkgDestId] = useState<number>(0);
  const [pkgCategory, setPkgCategory] = useState<'Family' | 'Adventure' | 'Honeymoon' | 'Group'>('Family');
  const [pkgDays, setPkgDays] = useState(4);
  const [pkgNights, setPkgNights] = useState(3);
  const [pkgCity, setPkgCity] = useState('Islamabad');
  const [pkgPrice, setPkgPrice] = useState(32000);
  const [pkgChildPrice, setPkgChildPrice] = useState(20000);
  const [pkgDiscount, setPkgDiscount] = useState(0);
  const [pkgImage, setPkgImage] = useState(IMAGE_PRESETS[0].url);
  const [pkgDesc, setPkgDesc] = useState('');
  const [pkgIncluded, setPkgIncluded] = useState('Executive transport\nHotel accommodation\nDaily breakfast\nTour guide');
  const [pkgPolicy, setPkgPolicy] = useState('Free cancellation up to 7 days before departure.');

  // New Departure Form
  const [depPkgId, setDepPkgId] = useState<number>(0);
  const [depDate, setDepDate] = useState('2027-03-15');
  const [depCity, setDepCity] = useState('Islamabad');
  const [depSeats, setDepSeats] = useState(20);

  // New Coupon Form
  const [couponCode, setCouponCode] = useState('');
  const [couponPercent, setCouponPercent] = useState(10);
  const [couponMin, setCouponMin] = useState(20000);
  const [couponExpiry, setCouponExpiry] = useState('2027-12-31');

  const showNotice = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const lockAdminSession = useCallback(() => {
    setAdminElevationToken(null);
    setIsUnlocked(false);
    setData(null);
    setPasscodeInput('');
    setConfirmPasscodeInput('');
  }, []);

  const checkSecurityStatus = useCallback(async () => {
    if (!currentUser || !isStaffRole(currentUser.role)) return;
    setSecurityChecking(true);
    setSecurityError('');
    try {
      const res = await authFetch('/api/admin/security/status');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Access denied.');
      setNeedsPasscodeSetup(Boolean(json.needsSetup));
      if (json.needsSetup) {
        setAdminElevationToken(null);
        setIsUnlocked(false);
      }
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to verify access.');
    } finally {
      setSecurityChecking(false);
    }
  }, [currentUser]);

  const loadOverview = useCallback(async () => {
    if (!currentUser || !isStaffRole(currentUser.role) || !getAdminElevationToken()) return;
    setLoading(true);
    setError('');
    try {
      const res = await adminFetch('/api/admin/overview');
      const json = await res.json();
      if (res.status === 403 && json.code === 'ADMIN_STEP_UP_REQUIRED') {
        lockAdminSession();
        return;
      }
      if (!res.ok) throw new Error(json.error || 'Failed to load admin overview.');
      setData(json);
      if (json.destinations?.length && pkgDestId === 0) setPkgDestId(json.destinations[0].id);
      if (json.packages?.length && depPkgId === 0) setDepPkgId(json.packages[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [currentUser, lockAdminSession, pkgDestId, depPkgId]);

  useEffect(() => {
    void checkSecurityStatus();
  }, [checkSecurityStatus]);

  useEffect(() => {
    if (isUnlocked) {
      void loadOverview();
    }
  }, [isUnlocked, loadOverview]);

  const handlePasscodeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSecurityError('');
    if (needsPasscodeSetup) {
      if (passcodeInput.length < 8) {
        setSecurityError('Passcode must be at least 8 characters.');
        return;
      }
      if (passcodeInput !== confirmPasscodeInput) {
        setSecurityError('Passcodes do not match.');
        return;
      }
    }
    setSecurityBusy(true);
    try {
      const endpoint = needsPasscodeSetup ? '/api/admin/security/setup' : '/api/admin/security/verify';
      const res = await authFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Verification failed.');
      setAdminElevationToken(json.adminToken);
      setNeedsPasscodeSetup(false);
      setPasscodeInput('');
      setConfirmPasscodeInput('');
      setIsUnlocked(true);
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Could not verify passcode.');
    } finally {
      setSecurityBusy(false);
    }
  };

  if (!currentUser) {
    return (
      <section className="py-20">
        <div className="max-w-md mx-auto px-5 text-center space-y-5">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-surface-muted border border-line text-ocean mx-auto">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Restricted Portal</h1>
          <p className="text-sm text-ink-secondary leading-relaxed">
            Authorized personnel only. Sign in with your verified Google account to continue.
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-3">
            <button
              type="button"
              onClick={onSignIn}
              className="px-6 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[42px]"
            >
              Sign In with Google
            </button>
            <button
              type="button"
              onClick={onGoHome}
              className="px-5 py-2.5 text-sm font-medium text-ink bg-surface border border-line hover:bg-surface-muted rounded-md cursor-pointer min-h-[42px]"
            >
              Back to Site
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!isStaffRole(currentUser.role)) {
    return (
      <section className="py-20">
        <div className="max-w-md mx-auto px-5 text-center space-y-4">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-red-50 border border-red-200 text-red-700 mx-auto">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-semibold text-ink">Access Denied</h1>
          <p className="text-sm text-ink-secondary leading-relaxed">
            Your account does not have permission to view this area.
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="px-5 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[42px]"
          >
            Return to Home
          </button>
        </div>
      </section>
    );
  }

  if (!isUnlocked) {
    return (
      <section className="py-16">
        <div className="max-w-md mx-auto px-5">
          <form
            onSubmit={handlePasscodeSubmit}
            className="p-7 bg-surface border border-line rounded-lg space-y-5 shadow-sm"
          >
            <div className="space-y-1.5 text-center">
              <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-surface-muted border border-line text-accent mx-auto mb-1">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <h1 className="text-xl font-semibold text-ink">
                {needsPasscodeSetup ? 'Set Up Admin Passcode' : 'Verify Admin Passcode'}
              </h1>
              <p className="text-xs text-ink-secondary leading-relaxed">
                {needsPasscodeSetup
                  ? 'As the verified site owner, create a private second-factor passcode (8+ characters) to lock this portal. It is hashed before storage and never shown again.'
                  : `Signed in as ${currentUser.email}. Enter your admin passcode to unlock this session.`}
              </p>
            </div>

            {securityChecking && <p className="text-xs text-ink-muted text-center">Checking security status...</p>}
            {securityError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 font-medium">
                {securityError}
              </div>
            )}

            <div className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="admin-passcode" className="block text-xs font-medium text-ink">
                  {needsPasscodeSetup ? 'New admin passcode' : 'Admin passcode'}
                </label>
                <input
                  id="admin-passcode"
                  type="password"
                  autoComplete={needsPasscodeSetup ? 'new-password' : 'current-password'}
                  required
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]"
                />
              </div>

              {needsPasscodeSetup && (
                <div className="space-y-1">
                  <label htmlFor="admin-passcode-confirm" className="block text-xs font-medium text-ink">
                    Confirm passcode
                  </label>
                  <input
                    id="admin-passcode-confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmPasscodeInput}
                    onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={securityBusy || securityChecking}
              className="w-full px-5 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-md cursor-pointer min-h-[44px]"
            >
              {securityBusy
                ? 'Verifying...'
                : needsPasscodeSetup
                  ? 'Save Passcode & Unlock'
                  : 'Unlock Admin Portal'}
            </button>
          </form>
        </div>
      </section>
    );
  }

  const runAdminMutation = async (url: string, init: RequestInit, successMsg?: string) => {
    setError('');
    try {
      const res = await adminFetch(url, init);
      const json = await res.json();
      if (res.status === 403 && json.code === 'ADMIN_STEP_UP_REQUIRED') {
        lockAdminSession();
        return null;
      }
      if (!res.ok) throw new Error(json.error || 'Action failed.');
      if (successMsg) showNotice(successMsg);
      return json;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
      return null;
    }
  };

  const handleBookingUpdate = async (bookingId: number, status: BookingStatus, markPaidAmountPkr?: number) => {
    const res = await runAdminMutation(
      `/api/admin/bookings/${bookingId}`,
      { method: 'PATCH', body: JSON.stringify({ status, markPaidAmountPkr }) },
      `Booking updated to ${status}.`,
    );
    if (res) {
      void loadOverview();
      onCatalogChanged();
    }
  };

  const handleCreatePackage = async (e: FormEvent) => {
    e.preventDefault();
    const res = await runAdminMutation(
      '/api/admin/packages',
      {
        method: 'POST',
        body: JSON.stringify({
          title: pkgTitle,
          destinationId: pkgDestId,
          category: pkgCategory,
          durationDays: pkgDays,
          durationNights: pkgNights,
          departureCity: pkgCity,
          pricePkr: pkgPrice,
          childPricePkr: pkgChildPrice,
          discountPercent: pkgDiscount,
          coverImage: pkgImage,
          description: pkgDesc,
          included: pkgIncluded.split('\n').map((s) => s.trim()).filter(Boolean),
          excluded: ['Lunches and personal snacks', 'Optional adventure tickets'],
          itinerary: Array.from({ length: Math.min(pkgDays, 7) }, (_, i) => ({
            day: i + 1,
            title: i === 0 ? `Departure from ${pkgCity}` : i === pkgDays - 1 ? 'Return Journey' : `Explore Day ${i + 1}`,
            details: 'Guided sightseeing, scenic stops, and comfortable hotel stay.',
          })),
          cancellationPolicy: pkgPolicy,
          featured: true,
          status: 'published',
        }),
      },
      'New tour package published.',
    );
    if (res) {
      setShowPkgForm(false);
      setPkgTitle('');
      setPkgDesc('');
      void loadOverview();
      onCatalogChanged();
    }
  };

  const handleTogglePkgStatus = async (pkg: PackageDTO) => {
    const next = pkg.status === 'published' ? 'draft' : 'published';
    const res = await runAdminMutation(
      `/api/admin/packages/${pkg.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: next }) },
      `${pkg.title} marked as ${next}.`,
    );
    if (res) {
      void loadOverview();
      onCatalogChanged();
    }
  };

  const handleDeletePkg = async (pkg: PackageDTO) => {
    const res = await runAdminMutation(`/api/admin/packages/${pkg.id}`, { method: 'DELETE' }, `Deleted ${pkg.title}.`);
    if (res) {
      void loadOverview();
      onCatalogChanged();
    }
  };

  const handleAddDeparture = async (e: FormEvent) => {
    e.preventDefault();
    const res = await runAdminMutation(
      '/api/admin/departures',
      {
        method: 'POST',
        body: JSON.stringify({
          packageId: depPkgId,
          departureDate: depDate,
          departureCity: depCity,
          totalSeats: depSeats,
        }),
      },
      `Departure added for ${depDate}.`,
    );
    if (res) {
      void loadOverview();
      onCatalogChanged();
    }
  };

  const handleAddCoupon = async (e: FormEvent) => {
    e.preventDefault();
    const res = await runAdminMutation(
      '/api/admin/coupons',
      {
        method: 'POST',
        body: JSON.stringify({
          code: couponCode,
          discountPercent: couponPercent,
          minAmountPkr: couponMin,
          expiresAt: couponExpiry,
        }),
      },
      'Promo code created.',
    );
    if (res) {
      setCouponCode('');
      void loadOverview();
    }
  };

  const handleToggleCoupon = async (c: CouponDTO) => {
    const res = await runAdminMutation(`/api/admin/coupons/${c.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !c.active }),
    });
    if (res) void loadOverview();
  };

  const handleReviewApproval = async (id: number, approved: boolean) => {
    const res = await runAdminMutation(
      `/api/admin/reviews/${id}`,
      { method: 'PATCH', body: JSON.stringify({ approved }) },
      approved ? 'Review published.' : 'Review hidden.',
    );
    if (res) {
      void loadOverview();
      onCatalogChanged();
    }
  };

  const handleMessageStatus = async (id: number, status: string) => {
    const res = await runAdminMutation(`/api/admin/messages/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res) void loadOverview();
  };

  const handleRoleChange = async (userId: number, role: UserRole) => {
    const res = await runAdminMutation(
      `/api/admin/users/${userId}/role`,
      { method: 'PATCH', body: JSON.stringify({ role }) },
      'Staff role updated.',
    );
    if (res) void loadOverview();
  };

  const TABS: { id: AdminTab; label: string }[] = [
    { id: 'bookings', label: 'Bookings' },
    { id: 'packages', label: 'Packages' },
    { id: 'departures', label: 'Departures' },
    { id: 'coupons', label: 'Coupons' },
    { id: 'reviews', label: 'Reviews' },
    { id: 'inquiries', label: 'Inquiries' },
    { id: 'staff', label: 'Staff Roles' },
    { id: 'logs', label: 'Audit Log' },
  ];

  return (
    <section className="py-10 md:py-12">
      <div className="max-w-[1240px] mx-auto px-5 md:px-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs text-ink-muted">
              Verified session · {currentUser.email} · {currentUser.role.replace('_', ' ')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink mt-1">Admin Dashboard</h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="px-4 py-2 text-sm font-medium text-ink bg-surface border border-line hover:bg-surface-muted rounded-md cursor-pointer min-h-[40px]"
            >
              Refresh Data
            </button>
            <button
              type="button"
              onClick={lockAdminSession}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-ink-secondary bg-surface border border-line hover:text-ink hover:bg-surface-muted rounded-md cursor-pointer min-h-[40px]"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lock Session</span>
            </button>
          </div>
        </div>

        {toast && (
          <div className="p-3.5 bg-surface-muted border border-accent/40 rounded-md text-sm text-ink">{toast}</div>
        )}
        {error && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">{error}</div>
        )}

        {data && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 bg-surface border border-line rounded-lg space-y-1">
              <p className="text-xs text-ink-muted">Total Bookings</p>
              <p className="font-mono text-2xl font-semibold text-ink tabular-nums">{data.stats.totalBookings}</p>
              <p className="text-xs text-ink-muted font-mono tabular-nums">{data.stats.pendingVerificationCount} pending review</p>
            </div>
            <div className="p-5 bg-surface border border-line rounded-lg space-y-1">
              <p className="text-xs text-ink-muted">Confirmed Revenue</p>
              <p className="font-mono text-2xl font-semibold text-ink tabular-nums">{formatMoney(data.stats.confirmedRevenuePkr, 'PKR')}</p>
              <p className="text-xs text-ink-muted">Verified &amp; completed trips</p>
            </div>
            <div className="p-5 bg-surface border border-line rounded-lg space-y-1">
              <p className="text-xs text-ink-muted">Active Packages</p>
              <p className="font-mono text-2xl font-semibold text-ink tabular-nums">{data.stats.activePackages}</p>
              <p className="text-xs text-ink-muted font-mono tabular-nums">{data.packages.length} total in catalog</p>
            </div>
            <div className="p-5 bg-surface border border-line rounded-lg space-y-1">
              <p className="text-xs text-ink-muted">Open Inquiries</p>
              <p className="font-mono text-2xl font-semibold text-ink tabular-nums">{data.stats.openInquiries}</p>
              <p className="text-xs text-ink-muted font-mono tabular-nums">{data.stats.pendingReviews} reviews awaiting approval</p>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1 p-1 bg-surface-muted border border-line rounded-lg overflow-x-auto">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
                activeTab === tab.id ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading && !data && <p className="text-sm text-ink-muted py-8">Loading dashboard records...</p>}

        {data && activeTab === 'bookings' && (
          <div className="bg-surface border border-line rounded-lg overflow-x-auto">
            {data.bookings.length === 0 ? (
              <p className="p-8 text-sm text-ink-muted text-center">No customer bookings yet.</p>
            ) : (
              <table className="w-full text-left text-sm min-w-[820px]">
                <thead className="bg-canvas border-b border-line text-xs text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Tour &amp; Date</th>
                    <th className="px-4 py-3 font-medium">Payment</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.bookings.map((b) => (
                    <tr key={b.id} className="align-top">
                      <td className="px-4 py-3.5 font-mono text-xs font-semibold text-ocean whitespace-nowrap">{b.bookingRef}</td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-ink">{b.contactName}</p>
                        <p className="text-xs text-ink-muted">{b.contactEmail}</p>
                        <a
                          href={`https://wa.me/${b.contactPhone.replace(/[^0-9]/g, '')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-accent mt-1 hover:underline"
                        >
                          <MessageCircle className="w-3 h-3" aria-hidden="true" />
                          {b.contactPhone}
                        </a>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-ink">{b.packageTitle}</p>
                        <p className="text-xs text-ink-muted font-mono tabular-nums">
                          {formatDateDisplay(b.departureDate)} · {b.adults + b.children} guests
                        </p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs tabular-nums">
                        <p className="font-semibold text-ink">{formatMoney(b.totalPkr, 'PKR')}</p>
                        <p className="text-ink-muted">Paid: {formatMoney(b.paidPkr, 'PKR')}</p>
                        <p className="text-ink-muted">{b.paymentMethod}{b.bankTransferRef ? ` · ${b.bankTransferRef}` : ''}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <select
                          value={b.status}
                          onChange={(e) => void handleBookingUpdate(b.id, e.target.value as BookingStatus)}
                          className="px-2.5 py-1.5 text-xs bg-canvas border border-line rounded-md min-h-[34px]"
                        >
                          {BOOKING_STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        {b.status !== 'Confirmed' && b.status !== 'Completed' && b.status !== 'Cancelled' && (
                          <button
                            type="button"
                            onClick={() => void handleBookingUpdate(b.id, 'Confirmed', b.totalPkr)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer"
                          >
                            Verify &amp; Confirm
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {data && activeTab === 'packages' && (
          <div className="space-y-6">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowPkgForm((s) => !s)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[42px]"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{showPkgForm ? 'Cancel' : 'Add New Package'}</span>
              </button>
            </div>

            {showPkgForm && (
              <form onSubmit={handleCreatePackage} className="p-6 bg-surface border border-line rounded-lg space-y-4">
                <h2 className="text-lg font-semibold text-ink">Create Tour Package</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <input type="text" required value={pkgTitle} onChange={(e) => setPkgTitle(e.target.value)} placeholder="Package Title" className="sm:col-span-2 px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]" />
                  <select value={pkgDestId} onChange={(e) => setPkgDestId(Number(e.target.value))} className="px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]">
                    {data.destinations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                  <select value={pkgCategory} onChange={(e) => setPkgCategory(e.target.value as 'Family' | 'Adventure' | 'Honeymoon' | 'Group')} className="px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]">
                    <option value="Family">Family</option>
                    <option value="Adventure">Adventure</option>
                    <option value="Honeymoon">Honeymoon</option>
                    <option value="Group">Group</option>
                  </select>
                  <input type="text" required value={pkgCity} onChange={(e) => setPkgCity(e.target.value)} placeholder="Departure City" className="px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]" />
                  <select value={pkgImage} onChange={(e) => setPkgImage(e.target.value)} className="px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]">
                    {IMAGE_PRESETS.map((p) => <option key={p.url} value={p.url}>{p.label}</option>)}
                  </select>
                  <input type="number" min={1} value={pkgDays} onChange={(e) => { const d = Number(e.target.value); setPkgDays(d); setPkgNights(Math.max(0, d - 1)); }} placeholder="Days" className="px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-md min-h-[42px]" />
                  <input type="number" min={1000} value={pkgPrice} onChange={(e) => setPkgPrice(Number(e.target.value))} placeholder="Adult Price PKR" className="px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-md min-h-[42px]" />
                  <input type="number" min={0} value={pkgChildPrice} onChange={(e) => setPkgChildPrice(Number(e.target.value))} placeholder="Child Price PKR" className="px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-md min-h-[42px]" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input type="number" min={0} max={70} value={pkgDiscount} onChange={(e) => setPkgDiscount(Number(e.target.value))} placeholder="Discount %" className="px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-md min-h-[42px]" />
                  <input type="text" required value={pkgPolicy} onChange={(e) => setPkgPolicy(e.target.value)} placeholder="Cancellation Policy" className="px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]" />
                </div>
                <textarea rows={2} required value={pkgDesc} onChange={(e) => setPkgDesc(e.target.value)} placeholder="Package overview description..." className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-md" />
                <textarea rows={2} value={pkgIncluded} onChange={(e) => setPkgIncluded(e.target.value)} placeholder="One inclusion per line" className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-md" />
                <button type="submit" className="px-5 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer">
                  Publish Package
                </button>
              </form>
            )}

            <div className="bg-surface border border-line rounded-lg overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[700px]">
                <thead className="bg-canvas border-b border-line text-xs text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Package</th>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium">Price</th>
                    <th className="px-4 py-3 font-medium">Departures</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.packages.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-ink">{p.title}</p>
                        <p className="text-xs text-ink-muted">{p.destinationName} · {p.durationDays}D/{p.durationNights}N</p>
                      </td>
                      <td className="px-4 py-3.5 text-ink-secondary">{p.category}</td>
                      <td className="px-4 py-3.5 font-mono tabular-nums">{formatMoney(p.pricePkr, 'PKR')}</td>
                      <td className="px-4 py-3.5 font-mono tabular-nums">{p.departures.length} dates</td>
                      <td className="px-4 py-3.5 text-xs font-medium capitalize">{p.status}</td>
                      <td className="px-4 py-3.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleTogglePkgStatus(p)}
                          className="px-3 py-1.5 text-xs font-medium text-ink bg-surface-muted hover:bg-line/70 rounded-md cursor-pointer"
                        >
                          {p.status === 'published' ? 'Unpublish' : 'Publish'}
                        </button>
                        {currentUser.role === 'super_admin' && (
                          <button
                            type="button"
                            onClick={() => void handleDeletePkg(p)}
                            className="p-1.5 text-red-700 hover:bg-red-50 rounded-md cursor-pointer align-middle"
                            aria-label={`Delete ${p.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {data && activeTab === 'departures' && (
          <div className="space-y-6">
            <form onSubmit={handleAddDeparture} className="p-6 bg-surface border border-line rounded-lg grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
              <div className="sm:col-span-2 space-y-1">
                <label className="block text-xs font-medium text-ink-muted">Package</label>
                <select value={depPkgId} onChange={(e) => setDepPkgId(Number(e.target.value))} className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]">
                  {data.packages.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-ink-muted">Date</label>
                <input type="date" required value={depDate} onChange={(e) => setDepDate(e.target.value)} className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-ink-muted">City</label>
                  <input type="text" required value={depCity} onChange={(e) => setDepCity(e.target.value)} className="w-full px-2.5 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]" />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-ink-muted">Seats</label>
                  <input type="number" min={1} max={200} value={depSeats} onChange={(e) => setDepSeats(Number(e.target.value))} className="w-full px-2.5 py-2 text-sm font-mono bg-canvas border border-line rounded-md min-h-[42px]" />
                </div>
              </div>
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[42px]">
                Add Schedule
              </button>
            </form>

            <div className="bg-surface border border-line rounded-lg overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[680px]">
                <thead className="bg-canvas border-b border-line text-xs text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Package</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">City</th>
                    <th className="px-4 py-3 font-medium">Seats Remaining</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.packages.flatMap((pkg) =>
                    pkg.departures.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3 font-medium text-ink">{pkg.title}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{formatDateDisplay(d.departureDate)}</td>
                        <td className="px-4 py-3 text-ink-secondary">{d.departureCity}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{d.availableSeats} / {d.totalSeats}</td>
                        <td className="px-4 py-3 text-xs capitalize">{d.status.replace('_', ' ')}</td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {data && activeTab === 'coupons' && (
          <div className="space-y-6">
            <form onSubmit={handleAddCoupon} className="p-6 bg-surface border border-line rounded-lg grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
              <input type="text" required value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} placeholder="CODE (e.g. SPRING15)" className="px-3 py-2 text-sm font-mono uppercase bg-canvas border border-line rounded-md min-h-[42px]" />
              <input type="number" min={1} max={50} value={couponPercent} onChange={(e) => setCouponPercent(Number(e.target.value))} placeholder="Discount %" className="px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-md min-h-[42px]" />
              <input type="number" min={0} value={couponMin} onChange={(e) => setCouponMin(Number(e.target.value))} placeholder="Min PKR" className="px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-md min-h-[42px]" />
              <input type="date" required value={couponExpiry} onChange={(e) => setCouponExpiry(e.target.value)} className="px-3 py-2 text-sm bg-canvas border border-line rounded-md min-h-[42px]" />
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[42px]">
                Add Coupon
              </button>
            </form>

            <div className="bg-surface border border-line divide-y divide-line rounded-lg">
              {data.coupons.map((c) => (
                <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-sm">
                  <div>
                    <span className="font-mono font-semibold text-ocean">{c.code}</span>
                    <span className="mx-2 text-ink-muted">·</span>
                    <span className="font-mono tabular-nums">{c.discountPercent}% off</span>
                    <span className="mx-2 text-ink-muted">·</span>
                    <span className="text-xs text-ink-muted font-mono tabular-nums">Min {formatMoney(c.minAmountPkr, 'PKR')} · Exp {c.expiresAt}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleCoupon(c)}
                    className="px-3 py-1.5 text-xs font-medium bg-surface-muted hover:bg-line/70 rounded-md cursor-pointer"
                  >
                    {c.active ? 'Disable' : 'Activate'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {data && activeTab === 'reviews' && (
          <div className="bg-surface border border-line divide-y divide-line rounded-lg">
            {data.reviews.map((r) => (
              <div key={r.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-ink-muted">
                    <span className="font-semibold text-ink">{r.authorName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{r.packageTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{r.rating}/5</span>
                  </div>
                  <p className="text-sm text-ink-secondary">{r.comment}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleReviewApproval(r.id, !r.approved)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md shrink-0 cursor-pointer ${
                    r.approved ? 'bg-surface-muted text-ink' : 'bg-accent text-white'
                  }`}
                >
                  {r.approved ? 'Hide Review' : 'Approve & Publish'}
                </button>
              </div>
            ))}
          </div>
        )}

        {data && activeTab === 'inquiries' && (
          <div className="bg-surface border border-line divide-y divide-line rounded-lg">
            {data.messages.length === 0 ? (
              <p className="p-8 text-sm text-ink-muted text-center">No custom trip requests or contact messages yet.</p>
            ) : (
              data.messages.map((m) => (
                <div key={m.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span className="font-semibold text-ink">{m.name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{m.type.replace('_', ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span>{m.email}</span>
                    </div>
                    {m.destinationPref && (
                      <p className="text-xs font-mono text-ink-secondary tabular-nums">
                        {m.destinationPref} · {m.travellers} guests · Budget {formatMoney(m.budgetPkr, 'PKR')}
                      </p>
                    )}
                    {m.message && <p className="text-ink-secondary leading-relaxed">{m.message}</p>}
                  </div>
                  <select
                    value={m.status}
                    onChange={(e) => void handleMessageStatus(m.id, e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-canvas border border-line rounded-md shrink-0"
                  >
                    <option value="new">New</option>
                    <option value="reviewed">Reviewed</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>
              ))
            )}
          </div>
        )}

        {data && activeTab === 'staff' && (
          <div className="bg-surface border border-line divide-y divide-line rounded-lg">
            {data.users.map((u) => (
              <div key={u.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-sm">
                <div>
                  <p className="font-medium text-ink">{u.fullName || u.email}</p>
                  <p className="text-xs text-ink-muted">{u.email}</p>
                </div>
                <select
                  disabled={currentUser.role !== 'super_admin' || u.id === currentUser.id}
                  value={u.role}
                  onChange={(e) => void handleRoleChange(u.id, e.target.value as UserRole)}
                  className="px-3 py-1.5 text-xs bg-canvas border border-line rounded-md disabled:opacity-60"
                >
                  <option value="customer">Customer</option>
                  <option value="content_manager">Content Manager</option>
                  <option value="booking_manager">Booking Manager</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
            ))}
          </div>
        )}

        {data && activeTab === 'logs' && (
          <div className="bg-surface border border-line divide-y divide-line rounded-lg">
            {data.auditLogs.length === 0 ? (
              <p className="p-8 text-sm text-ink-muted text-center">No activity logged yet.</p>
            ) : (
              data.auditLogs.map((l) => (
                <div key={l.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-ocean">{l.action}</span>
                    <span className="mx-2 text-ink-muted">·</span>
                    <span className="text-ink">{l.entityType} #{l.entityId}</span>
                    {l.details && <span className="text-ink-muted"> — {l.details}</span>}
                  </div>
                  <span className="text-ink-muted font-mono tabular-nums">
                    {l.actorEmail} · {l.createdAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
