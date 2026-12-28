import React, { useState } from 'react';
import { LogOut, Mail, ShieldCheck } from 'lucide-react';
import type { User } from '../../shared/types';
import { api } from '../lib/api';

export function requiresAdminEmail(
  user: User | null | undefined,
  adminEmailConfirmed: boolean
): boolean {
  if (!user) return false;
  const isOwner = user.gameNationId === 640402 || user.nationId === 'nat-640402';
  const isAdmin = user.role === 'administrator' || isOwner;
  if (!isAdmin) return false;
  return !user.adminEmail?.trim() || !adminEmailConfirmed;
}

export function AdminEmailGate({
  user,
  hasRegisteredEmail,
  onConfirmed,
  onSignOut,
  notify,
}: {
  user: User;
  hasRegisteredEmail: boolean;
  onConfirmed: (updatedUser: User, token?: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOwner = user.gameNationId === 640402 || user.nationId === 'nat-640402';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(cleaned)) {
      setError('Please enter a valid email address.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await api.saveAdminEmail(cleaned);
      notify(
        'success',
        res.mode === 'registered' ? 'Email registered' : 'Admin email confirmed',
        res.mode === 'registered'
          ? 'Saved securely. You will enter this email on future admin logins.'
          : 'Your admin session is now unlocked.'
      );
      await onConfirmed(res.user, res.token);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify email address.';
      setError(msg);
      notify('error', hasRegisteredEmail ? 'Email does not match' : 'Could not save email', msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-email-title"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#07111C]/80 backdrop-blur-sm modal-backdrop-enter"
    >
      <div className="modal-panel-enter w-full max-w-md rounded-2xl bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] shadow-2xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#087F5B]/15 text-[#087F5B] dark:text-emerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2
              id="admin-email-title"
              className="text-base font-display font-bold text-[#10243A] dark:text-white"
            >
              {hasRegisteredEmail ? 'Confirm Admin Email' : 'Admin Email Required'}
            </h2>
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-1 leading-relaxed">
              Signed in as{' '}
              <strong className="text-[#172B40] dark:text-white">
                {user.displayName} ({isOwner ? 'Owner #640402' : 'Admin'})
              </strong>
              .{' '}
              {hasRegisteredEmail
                ? 'Enter your registered admin email address to unlock banking controls for this login.'
                : 'Register your email address to continue. You will be asked to enter this email every time you log in.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-email-input"
              className="block text-xs font-medium text-[#172B40] dark:text-white mb-1.5"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#66788A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="admin-email-input"
                type="email"
                autoComplete="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
              />
            </div>
            {error && <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{error}</p>}
            <p className="mt-1.5 text-[11px] text-[#66788A] dark:text-[#9AABBE]">
              No email code is sent. You can change your registered email anytime in <strong>Profile / Preferences</strong> once signed in.
            </p>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] text-xs font-medium text-[#66788A] hover:text-[#172B40] dark:hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] px-5 py-2 rounded-lg bg-[#087F5B] hover:bg-[#06694B] disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
            >
              {busy ? 'Checking...' : hasRegisteredEmail ? 'Confirm & Continue' : 'Save & Continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
