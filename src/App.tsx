import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { ArrowRight, CalendarDays, MessageCircle, Search, Star } from 'lucide-react';
import {
  formatDateDisplay,
  formatMoney,
  type CurrencyCode,
  type CurrentUserDTO,
  type DepartureDTO,
  type DestinationDTO,
  type PackageDTO,
  type ReviewDTO,
} from './shared/types.ts';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import { TravelHeader, type ActivePage } from './components/TravelHeader.tsx';
import { ResilientImage } from './components/ResilientImage.tsx';
import { PackageDetailModal } from './components/PackageDetailModal.tsx';
import { BookingModal } from './components/BookingModal.tsx';
import { MyBookingsView } from './components/MyBookingsView.tsx';
import { CustomTripView } from './components/CustomTripView.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AccountModal } from './components/AccountModal.tsx';

function pageFromPath(pathname: string): ActivePage {
  if (pathname === '/admin') return 'admin';
  if (pathname === '/destinations') return 'destinations';
  if (pathname === '/packages') return 'packages';
  if (pathname === '/custom-trips') return 'custom';
  if (pathname === '/my-bookings') return 'bookings';
  return 'home';
}

function pathFromPage(page: ActivePage): string {
  switch (page) {
    case 'admin': return '/admin';
    case 'destinations': return '/destinations';
    case 'packages': return '/packages';
    case 'custom': return '/custom-trips';
    case 'bookings': return '/my-bookings';
    default: return '/';
  }
}

const HERO_IMAGE = '/src/assets/images/pk_hero_hunza_1798053157039.jpg';
const CATEGORIES = ['All', 'Family', 'Adventure', 'Honeymoon', 'Group'] as const;

export default function App() {
  const [activePage, setActivePageState] = useState<ActivePage>(() => pageFromPath(window.location.pathname));
  const [currency, setCurrency] = useState<CurrencyCode>('PKR');
  const [currentUser, setCurrentUser] = useState<CurrentUserDTO | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const setActivePage = useCallback((page: ActivePage) => {
    setActivePageState(page);
    const nextPath = pathFromPage(page);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActivePageState(pageFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [destinations, setDestinations] = useState<DestinationDTO[]>([]);
  const [packages, setPackages] = useState<PackageDTO[]>([]);
  const [reviews, setReviews] = useState<(ReviewDTO & { packageTitle: string })[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDest, setSelectedDest] = useState('All');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'featured' | 'price_asc' | 'price_desc'>('featured');

  // Modals
  const [detailPkgId, setDetailPkgId] = useState<number | null>(null);
  const [bookingPkg, setBookingPkg] = useState<PackageDTO | null>(null);
  const [bookingDep, setBookingDep] = useState<DepartureDTO | null>(null);

  // Newsletter
  const [newsEmail, setNewsEmail] = useState('');
  const [newsMsg, setNewsMsg] = useState('');

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError('');
    try {
      const [dRes, pRes, rRes] = await Promise.all([
        fetch('/api/destinations'),
        fetch('/api/packages'),
        fetch('/api/reviews'),
      ]);
      const [dJson, pJson, rJson] = await Promise.all([dRes.json(), pRes.json(), rRes.json()]);
      if (!dRes.ok || !pRes.ok) {
        throw new Error(dJson.error || pJson.error || 'Could not load travel catalog.');
      }
      setDestinations(dJson.destinations ?? []);
      setPackages(pJson.packages ?? []);
      setReviews(rJson.reviews ?? []);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setCurrentUser(null);
        return;
      }
      try {
        const res = await authFetch('/api/auth/me');
        if (res.ok) {
          const data = await res.json();
          setCurrentUser(data.user);
        }
      } catch {
        setCurrentUser(null);
      }
    });
    return () => unsub();
  }, []);

  const handleSignIn = async () => {
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Sign-in cancelled or failed:', err);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setCurrentUser(null);
  };

  const filteredPackages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = packages.filter((pkg) => {
      if (selectedCategory !== 'All' && pkg.category !== selectedCategory) return false;
      if (selectedDest !== 'All' && pkg.destinationName !== selectedDest) return false;
      if (q) {
        const hay = `${pkg.title} ${pkg.destinationName} ${pkg.destinationRegion} ${pkg.departureCity} ${pkg.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.pricePkr - b.pricePkr);
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.pricePkr - a.pricePkr);
    }
    return list;
  }, [packages, selectedCategory, selectedDest, searchQuery, sortBy]);

  const discountedPackages = useMemo(
    () => packages.filter((p) => p.discountPercent > 0),
    [packages],
  );

  const handleHeroSearch = (e: FormEvent) => {
    e.preventDefault();
    setActivePage('packages');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleExploreDestination = (name: string) => {
    setSelectedDest(name);
    setSelectedCategory('All');
    setActivePage('packages');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNewsletter = async (e: FormEvent) => {
    e.preventDefault();
    setNewsMsg('');
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Newsletter Subscriber',
          email: newsEmail.trim(),
          type: 'newsletter',
          message: 'Subscribed to seasonal Pakistan tour alerts.',
        }),
      });
      if (!res.ok) throw new Error();
      setNewsEmail('');
      setNewsMsg('Subscribed! You will receive seasonal northern tour openings.');
    } catch {
      setNewsMsg('Please enter a valid email address.');
    }
  };

  const renderPackageCard = (pkg: PackageDTO) => {
    const discountedPrice = Math.round(pkg.pricePkr * (1 - pkg.discountPercent / 100));
    const nextOpen = pkg.departures.find((d) => d.status === 'open' && d.availableSeats > 0);
    return (
      <article
        key={pkg.id}
        className="group bg-surface border border-line rounded-lg overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
      >
        <button
          type="button"
          onClick={() => setDetailPkgId(pkg.id)}
          className="text-left flex flex-col h-full cursor-pointer"
        >
          <ResilientImage
            src={pkg.coverImage}
            alt={pkg.title}
            fallbackTitle={pkg.title}
            aspectClassName="aspect-[4/3]"
            className="transition-transform duration-300 group-hover:scale-[1.02]"
          />

          <div className="p-5 flex-1 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <span>{pkg.destinationName}</span>
                <span aria-hidden="true">·</span>
                <span>{pkg.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{pkg.durationDays}D / {pkg.durationNights}N</span>
              </div>
              <h3 className="text-lg font-semibold tracking-tight text-ink group-hover:text-accent transition-colors">
                {pkg.title}
              </h3>
              <p className="text-sm text-ink-secondary line-clamp-2 leading-relaxed">
                {pkg.description}
              </p>
            </div>

            <div className="space-y-3 pt-3 border-t border-line">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
                  {nextOpen ? `${formatDateDisplay(nextOpen.departureDate)} · ${nextOpen.availableSeats} seats` : 'On request'}
                </span>
                <span className="inline-flex items-center gap-1 text-ink font-mono tabular-nums">
                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" aria-hidden="true" />
                  {pkg.avgRating.toFixed(1)}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-lg font-semibold text-ink tabular-nums">
                    {formatMoney(discountedPrice, currency)}
                  </span>
                  {pkg.discountPercent > 0 && (
                    <span className="font-mono text-xs text-ink-muted line-through tabular-nums">
                      {formatMoney(pkg.pricePkr, currency)}
                    </span>
                  )}
                </div>
                <span className="text-xs font-medium text-accent whitespace-nowrap">
                  View &amp; Book
                </span>
              </div>
            </div>
          </div>
        </button>
      </article>
    );
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      <TravelHeader
        activePage={activePage}
        onNavigate={setActivePage}
        currentUser={currentUser}
        authLoading={authLoading}
        onOpenAccount={() => setAccountModalOpen(true)}
        onSignOut={handleSignOut}
      />

      <main className="flex-1">
        {activePage === 'home' && (
          <>
            {/* Hero Section with full-width scenic Hunza photo and search bar */}
            <section className="relative bg-ocean text-white">
              <div className="absolute inset-0 overflow-hidden">
                <img
                  src={HERO_IMAGE}
                  alt="Hunza Valley turquoise river and Karakoram snow peaks in northern Pakistan"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-ocean/90 via-ocean/55 to-ocean/35" />
              </div>

              <div className="relative max-w-[1240px] mx-auto px-5 md:px-8 pt-20 pb-20 md:pt-28 md:pb-24 space-y-10">
                <div className="max-w-2xl space-y-4">
                  <p className="text-sm font-medium text-white/85">
                    Verified Northern Pakistan tours · PKR, USD &amp; AED pricing
                  </p>
                  <h1 className="text-[clamp(2.25rem,4.5vw,3.75rem)] font-semibold leading-[1.08] tracking-[-0.025em] [text-wrap:balance]">
                    Explore Pakistan and Beyond.
                  </h1>
                  <p className="text-base sm:text-lg text-white/90 leading-relaxed max-w-[56ch]">
                    Browse Hunza, Skardu, Swat, Naran, Kashmir, and Murree packages with real-time departure seat counts and instant QR booking vouchers.
                  </p>
                </div>

                {/* Integrated Travel Search Bar */}
                <form
                  onSubmit={handleHeroSearch}
                  className="bg-surface text-ink p-3 sm:p-4 rounded-lg shadow-lg border border-line max-w-4xl grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                >
                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="hero-search" className="block text-xs font-medium text-ink-muted">
                      Destination or tour name
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        id="hero-search"
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Hunza, Skardu, Swat, Naran..."
                        className="w-full pl-9 pr-3 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="hero-cat" className="block text-xs font-medium text-ink-muted">
                      Trip category
                    </label>
                    <select
                      id="hero-cat"
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]"
                    >
                      {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>

                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[44px] whitespace-nowrap"
                  >
                    <span>Search Tours</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </form>

                {/* Subtle Currency Switch below hero search */}
                <div className="flex flex-wrap items-center gap-3 text-xs text-white/85">
                  <span>Display currency:</span>
                  <div className="inline-flex items-center gap-1 p-0.5 bg-white/15 backdrop-blur-sm rounded-md">
                    {(['PKR', 'USD', 'AED'] as CurrencyCode[]).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setCurrency(code)}
                        className={`px-2.5 py-1 rounded text-xs font-mono font-medium cursor-pointer transition-colors ${
                          currency === code ? 'bg-white text-ocean' : 'text-white hover:bg-white/10'
                        }`}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Error state if catalog unreachable */}
            {catalogError && (
              <div className="max-w-[1240px] mx-auto px-5 md:px-8 pt-8">
                <div className="p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">{catalogError}</div>
              </div>
            )}

            {/* Popular Destinations */}
            <section className="py-16 md:py-24 bg-surface border-b border-line">
              <div className="max-w-[1240px] mx-auto px-5 md:px-8 space-y-10">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="space-y-2">
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink">Popular Destinations</h2>
                    <p className="text-sm text-ink-secondary">Six curated regions across Gilgit-Baltistan, Khyber Pakhtunkhwa, and Azad Kashmir.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActivePage('destinations')}
                    className="text-sm font-medium text-accent hover:underline cursor-pointer whitespace-nowrap"
                  >
                    See all destinations
                  </button>
                </div>

                {catalogLoading ? (
                  <p className="text-sm text-ink-muted py-6">Loading destinations...</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {destinations.map((dest) => (
                      <button
                        key={dest.id}
                        type="button"
                        onClick={() => handleExploreDestination(dest.name)}
                        className="group relative rounded-lg overflow-hidden border border-line text-left cursor-pointer"
                      >
                        <ResilientImage
                          src={dest.coverImage}
                          alt={dest.name}
                          fallbackTitle={dest.name}
                          aspectClassName="aspect-[4/3]"
                          className="transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-ocean/85 via-ocean/25 to-transparent" />
                        <div className="absolute bottom-0 inset-x-0 p-5 text-white space-y-1">
                          <p className="text-xs text-white/80">{dest.region} · Best {dest.bestSeason}</p>
                          <h3 className="text-xl font-semibold">{dest.name}</h3>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Featured Tour Packages */}
            <section className="py-16 md:py-24 bg-canvas">
              <div className="max-w-[1240px] mx-auto px-5 md:px-8 space-y-10">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="space-y-2">
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink">Featured Tour Packages</h2>
                    <p className="text-sm text-ink-secondary">Live seat counts linked to independent departure schedules.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDest('All');
                      setActivePage('packages');
                    }}
                    className="text-sm font-medium text-accent hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Browse full catalog
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {packages.slice(0, 6).map(renderPackageCard)}
                </div>
              </div>
            </section>

            {/* Why Choose Us & Seasonal Offer */}
            <section className="py-16 md:py-20 bg-surface border-y border-line">
              <div className="max-w-[1240px] mx-auto px-5 md:px-8 space-y-14">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
                  {[
                    { num: '01.', title: 'Verified Seat Inventory', desc: 'PostgreSQL transactions prevent overbooking on every departure date.' },
                    { num: '02.', title: 'PKR & Local Payments', desc: 'Bank transfer verification, cash office option, and wallet-ready checkout.' },
                    { num: '03.', title: 'Licensed Local Guides', desc: 'Experienced northern mountain leaders and inspected 4x4 jeep fleets.' },
                    { num: '04.', title: 'WhatsApp & Support', desc: 'Fast human assistance from Islamabad for families and international guests.' },
                  ].map((item) => (
                    <div key={item.num} className="pt-4 border-t border-ocean/25 space-y-2">
                      <span className="font-mono text-xs text-accent tabular-nums">{item.num}</span>
                      <h3 className="text-base font-semibold text-ink">{item.title}</h3>
                      <p className="text-sm text-ink-secondary leading-relaxed">{item.desc}</p>
                    </div>
                  ))}
                </div>

                {discountedPackages.length > 0 && (
                  <div className="p-6 sm:p-8 bg-canvas border border-line rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="space-y-2">
                      <p className="text-xs font-mono text-accent">Seasonal Offers · Code WINTER10 or FAMILY15</p>
                      <h3 className="text-xl sm:text-2xl font-semibold text-ink">
                        Save up to 15% on group and early-bird departures.
                      </h3>
                      <p className="text-sm text-ink-secondary">
                        Apply promo code <strong className="font-mono text-ink">WINTER10</strong> (10% off orders over PKR 20,000) or <strong className="font-mono text-ink">FAMILY15</strong> (15% off orders over PKR 50,000) during checkout.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDetailPkgId(discountedPackages[0].id)}
                      className="px-5 py-3 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md whitespace-nowrap shrink-0 cursor-pointer min-h-[44px]"
                    >
                      View Discounted Tours
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Customer Reviews & Newsletter */}
            <section className="py-16 md:py-24 bg-canvas">
              <div className="max-w-[1240px] mx-auto px-5 md:px-8 space-y-16">
                {reviews.length > 0 && (
                  <div className="space-y-8">
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink">What Travellers Say</h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      {reviews.slice(0, 3).map((rev) => (
                        <figure key={rev.id} className="p-6 bg-surface border border-line rounded-lg flex flex-col justify-between gap-4">
                          <blockquote className="text-sm text-ink-secondary leading-relaxed">
                            &ldquo;{rev.comment}&rdquo;
                          </blockquote>
                          <figcaption className="pt-3 border-t border-line flex items-center justify-between gap-3 text-xs">
                            <div>
                              <p className="font-semibold text-ink">{rev.authorName}</p>
                              <p className="text-ink-muted">{rev.packageTitle}</p>
                            </div>
                            <span className="font-mono text-ink font-medium tabular-nums">{rev.rating}.0 / 5</span>
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </div>
                )}

                <form
                  onSubmit={handleNewsletter}
                  className="p-6 sm:p-8 bg-surface border border-line rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-6"
                >
                  <div className="space-y-1">
                    <h3 className="text-lg font-semibold text-ink">Seasonal departure alerts</h3>
                    <p className="text-sm text-ink-secondary">Receive new Hunza, Skardu, and Naran batch dates before seats sell out.</p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto">
                    <input
                      type="email"
                      required
                      value={newsEmail}
                      onChange={(e) => setNewsEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md sm:min-w-[260px] min-h-[44px]"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer whitespace-nowrap min-h-[44px]"
                    >
                      Subscribe
                    </button>
                  </div>
                </form>
                {newsMsg && <p className="text-sm text-accent -mt-12">{newsMsg}</p>}
              </div>
            </section>
          </>
        )}

        {activePage === 'destinations' && (
          <section className="py-12 md:py-16">
            <div className="max-w-[1240px] mx-auto px-5 md:px-8 space-y-10">
              <div className="space-y-2 max-w-2xl">
                <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink">Explore Pakistan Destinations</h1>
                <p className="text-[15px] text-ink-secondary">Select a valley to view matching tour packages and upcoming departure schedules.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {destinations.map((dest) => (
                  <article key={dest.id} className="bg-surface border border-line rounded-lg overflow-hidden flex flex-col">
                    <ResilientImage src={dest.coverImage} alt={dest.name} fallbackTitle={dest.name} aspectClassName="aspect-[4/3]" />
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-2">
                        <p className="text-xs text-ink-muted">{dest.region} · Best season: {dest.bestSeason}</p>
                        <h2 className="text-xl font-semibold text-ink">{dest.name}</h2>
                        <p className="text-sm text-ink-secondary leading-relaxed">{dest.description}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleExploreDestination(dest.name)}
                        className="px-4 py-2.5 text-sm font-medium text-white bg-accent hover:bg-accent-hover rounded-md cursor-pointer min-h-[42px]"
                      >
                        View {dest.name} Tours
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {activePage === 'packages' && (
          <section className="py-12 md:py-16">
            <div className="max-w-[1240px] mx-auto px-5 md:px-8 space-y-8">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div className="space-y-2">
                  <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink">Tour Packages</h1>
                  <p className="text-sm text-ink-secondary">Filter by valley, category, or keyword and pick your preferred departure date.</p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-surface-muted border border-line rounded-md self-start md:self-auto">
                  {(['PKR', 'USD', 'AED'] as CurrencyCode[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCurrency(code)}
                      className={`px-3 py-1.5 text-xs font-mono font-medium rounded cursor-pointer ${
                        currency === code ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 bg-surface border border-line rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search destination or keyword..."
                  className="px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[42px]"
                />
                <select
                  value={selectedDest}
                  onChange={(e) => setSelectedDest(e.target.value)}
                  className="px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[42px]"
                >
                  <option value="All">All Destinations</option>
                  {destinations.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
                </select>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[42px]"
                >
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>)}
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'featured' | 'price_asc' | 'price_desc')}
                  className="px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[42px]"
                >
                  <option value="featured">Sort: Recommended</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                </select>
              </div>

              {filteredPackages.length === 0 ? (
                <div className="p-12 bg-surface border border-line rounded-lg text-center space-y-3">
                  <p className="text-base font-medium text-ink">No matching packages found</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedDest('All');
                      setSelectedCategory('All');
                    }}
                    className="px-4 py-2 text-sm font-medium text-accent hover:underline cursor-pointer"
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredPackages.map(renderPackageCard)}
                </div>
              )}
            </div>
          </section>
        )}

        {activePage === 'custom' && <CustomTripView />}

        {activePage === 'bookings' && (
          <MyBookingsView currentUser={currentUser} currency={currency} onSignIn={handleSignIn} />
        )}

        {activePage === 'admin' && (
          <AdminDashboard
            currentUser={currentUser}
            onSignIn={handleSignIn}
            onGoHome={() => setActivePage('home')}
            onCatalogChanged={loadCatalog}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-line bg-surface py-12 no-print">
        <div className="max-w-[1240px] mx-auto px-5 md:px-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1">
            <p className="font-display text-base font-bold text-ocean">Indus Trails</p>
            <p className="text-xs text-ink-muted">Blue Area, Islamabad · info@industrails.pk</p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm text-ink-secondary">
            <button type="button" onClick={() => setActivePage('destinations')} className="hover:text-ink cursor-pointer">Destinations</button>
            <button type="button" onClick={() => setActivePage('packages')} className="hover:text-ink cursor-pointer">Packages</button>
            <button type="button" onClick={() => setActivePage('custom')} className="hover:text-ink cursor-pointer">FAQ &amp; Policies</button>
            <button type="button" onClick={() => setActivePage('bookings')} className="hover:text-ink cursor-pointer">My Bookings</button>
            <a
              href="https://wa.me/923001234567"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-accent"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
          </div>

          <p className="text-xs text-ink-muted">© 2026 Indus Trails Pakistan</p>
        </div>
      </footer>

      <PackageDetailModal
        packageId={detailPkgId}
        currency={currency}
        onClose={() => setDetailPkgId(null)}
        onBookPackage={(pkg, dep) => {
          setDetailPkgId(null);
          setBookingPkg(pkg);
          setBookingDep(dep);
        }}
      />

      <BookingModal
        pkg={bookingPkg}
        initialDeparture={bookingDep}
        currency={currency}
        currentUser={currentUser}
        onClose={() => setBookingPkg(null)}
        onSuccess={() => void loadCatalog()}
      />

      <AccountModal
        open={accountModalOpen}
        currentUser={currentUser}
        authLoading={authLoading}
        onClose={() => setAccountModalOpen(false)}
        onSignInGoogle={handleSignIn}
        onProfileUpdated={(updated) => setCurrentUser(updated)}
      />
    </div>
  );
}
