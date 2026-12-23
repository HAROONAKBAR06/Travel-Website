import { useState } from 'react';
import { ChevronDown, LogOut, Menu, ShieldCheck, User, X } from 'lucide-react';
import { isStaffRole, type CurrentUserDTO } from '../shared/types.ts';

export type ActivePage = 'home' | 'destinations' | 'packages' | 'custom' | 'bookings' | 'admin';

interface TravelHeaderProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  currentUser: CurrentUserDTO | null;
  authLoading: boolean;
  onOpenAccount: () => void;
  onSignOut: () => void;
}

const PUBLIC_NAV_ITEMS: { id: ActivePage; label: string }[] = [
  { id: 'destinations', label: 'Destinations' },
  { id: 'packages', label: 'Packages' },
  { id: 'custom', label: 'Custom Trips' },
  { id: 'bookings', label: 'My Bookings' },
];

export function TravelHeader({
  activePage,
  onNavigate,
  currentUser,
  authLoading,
  onOpenAccount,
  onSignOut,
}: TravelHeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const isStaff = isStaffRole(currentUser?.role);

  const go = (page: ActivePage) => {
    setMobileOpen(false);
    setAccountMenuOpen(false);
    onNavigate(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <header className="sticky top-0 z-40 bg-surface/95 backdrop-blur-sm border-b border-line no-print">
      <div className="max-w-[1240px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => go('home')}
          className="font-display text-lg font-bold tracking-tight text-ocean whitespace-nowrap shrink-0 cursor-pointer"
        >
          Indus Trails
        </button>

        {/* Zone 2: Four public single-line navigation links (no public Admin link) */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-8">
          {PUBLIC_NAV_ITEMS.map((item) => {
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => go(item.id)}
                className={`text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 relative py-1 cursor-pointer ${
                  isActive
                    ? 'text-accent after:w-full'
                    : 'text-ink-secondary hover:text-ink after:w-0 hover:after:w-full'
                } after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:bg-accent after:transition-all after:duration-150`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Account / Sign In control */}
        <div className="flex items-center gap-3 shrink-0 relative">
          {currentUser ? (
            <>
              <button
                type="button"
                onClick={() => setAccountMenuOpen((o) => !o)}
                aria-expanded={accountMenuOpen}
                className="hidden sm:inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-ink bg-surface-muted hover:bg-line/70 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
              >
                <span className="max-w-[140px] truncate">
                  {currentUser.fullName || currentUser.email.split('@')[0]}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              </button>

              {accountMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setAccountMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 top-12 z-20 w-56 bg-surface border border-line rounded-lg shadow-lg py-1.5 text-sm">
                    <div className="px-3.5 py-2 border-b border-line">
                      <p className="font-medium text-ink truncate">
                        {currentUser.fullName || 'Traveller Account'}
                      </p>
                      <p className="text-xs text-ink-muted truncate">{currentUser.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onOpenAccount();
                      }}
                      className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 text-ink hover:bg-surface-muted cursor-pointer"
                    >
                      <User className="w-4 h-4 text-ink-muted" aria-hidden="true" />
                      <span>Account Profile</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => go('bookings')}
                      className="w-full px-3.5 py-2.5 text-left text-ink hover:bg-surface-muted cursor-pointer"
                    >
                      My Bookings
                    </button>
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => go('admin')}
                        className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 text-accent font-medium hover:bg-surface-muted border-t border-line cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                        <span>Admin Portal</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 text-ink-secondary hover:bg-surface-muted border-t border-line cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </>
              )}
            </>
          ) : (
            <button
              type="button"
              disabled={authLoading}
              onClick={onOpenAccount}
              className="hidden sm:inline-flex items-center justify-center px-5 py-2 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
            >
              {authLoading ? 'Signing in...' : 'Sign In / Up'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-md text-ink hover:bg-surface-muted transition-colors cursor-pointer"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-line bg-surface">
          <nav aria-label="Mobile" className="px-5 py-3 flex flex-col">
            <button
              type="button"
              onClick={() => go('home')}
              className="py-3 text-left text-base font-medium text-ink-secondary hover:text-ink border-b border-line/60 min-h-[44px]"
            >
              Home
            </button>
            {PUBLIC_NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => go(item.id)}
                className={`py-3 text-left text-base font-medium border-b border-line/60 min-h-[44px] ${
                  activePage === item.id ? 'text-accent' : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
            {isStaff && (
              <button
                type="button"
                onClick={() => go('admin')}
                className="py-3 text-left text-base font-medium text-accent border-b border-line/60 min-h-[44px]"
              >
                Admin Portal
              </button>
            )}
            <div className="pt-3 pb-2 space-y-2">
              {currentUser ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      onOpenAccount();
                    }}
                    className="w-full px-4 py-3 text-sm font-medium text-ink bg-surface-muted rounded-md min-h-[44px]"
                  >
                    Account Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      onSignOut();
                    }}
                    className="w-full px-4 py-3 text-sm font-medium text-ink-secondary border border-line rounded-md min-h-[44px]"
                  >
                    Sign Out
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAccount();
                  }}
                  className="w-full px-4 py-3 text-sm font-medium text-white bg-accent rounded-md min-h-[44px]"
                >
                  Sign In / Sign Up
                </button>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
