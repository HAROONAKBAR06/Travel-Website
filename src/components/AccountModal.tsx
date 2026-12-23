import { FormEvent, useEffect, useState } from 'react';
import { Check, Shield, X } from 'lucide-react';
import type { CurrentUserDTO } from '../shared/types.ts';
import { authFetch } from '../lib/firebase.ts';

interface AccountModalProps {
  open: boolean;
  currentUser: CurrentUserDTO | null;
  authLoading: boolean;
  onClose: () => void;
  onSignInGoogle: () => void;
  onProfileUpdated: (user: CurrentUserDTO) => void;
}

export function AccountModal({
  open,
  currentUser,
  authLoading,
  onClose,
  onSignInGoogle,
  onProfileUpdated,
}: AccountModalProps) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setFullName(currentUser?.fullName ?? '');
    setPhone(currentUser?.phone ?? '');
    setFeedback('');
    setError('');
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, currentUser, onClose]);

  if (!open) return null;

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    setError('');
    try {
      const res = await authFetch('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update profile.');
      onProfileUpdated(data.user);
      setFeedback('Profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ocean/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-surface border border-line rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-line">
          <h2 id="account-modal-title" className="text-lg font-semibold text-ink">
            {currentUser ? 'Account Profile' : 'Customer Sign In & Sign Up'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-9 h-9 rounded-md text-ink-secondary hover:bg-surface-muted cursor-pointer"
            aria-label="Close account modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {!currentUser ? (
            <>
              <div className="space-y-2">
                <p className="text-sm text-ink-secondary leading-relaxed">
                  Create your traveller account or sign in securely with Google. New accounts are created with standard customer access only.
                </p>
                <ul className="space-y-1.5 text-xs text-ink-secondary pt-1">
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                    <span>View full booking history and QR vouchers anytime</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                    <span>Faster checkout with saved name and WhatsApp number</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                    <span>Submit bank transfer references and cancel bookings directly</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                disabled={authLoading}
                onClick={() => {
                  onSignInGoogle();
                  onClose();
                }}
                className="w-full px-5 py-3 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-md cursor-pointer min-h-[44px]"
              >
                {authLoading ? 'Opening Google Sign-In...' : 'Continue with Google'}
              </button>

              <p className="text-xs text-ink-muted text-center flex items-center justify-center gap-1.5">
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Verified identity authentication · Guest checkout still available</span>
              </p>
            </>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{error}</div>
              )}
              {feedback && (
                <div className="p-3 bg-surface-muted border border-line rounded-md text-xs text-ink">{feedback}</div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-medium text-ink-muted">Verified email</label>
                <p className="px-3.5 py-2.5 text-sm text-ink bg-canvas border border-line rounded-md">
                  {currentUser.email}
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="acc-name" className="block text-sm font-medium text-ink">Full name</label>
                <input
                  id="acc-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="acc-phone" className="block text-sm font-medium text-ink">Phone / WhatsApp number</label>
                <input
                  id="acc-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+92 300 1234567"
                  className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]"
                />
              </div>

              <div className="pt-1 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-ink-secondary hover:text-ink rounded-md cursor-pointer min-h-[40px]"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-md cursor-pointer min-h-[40px]"
                >
                  {saving ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
