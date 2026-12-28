import React, { useRef, useState } from 'react';
import { ArrowLeft, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { Modal } from './ui/Primitives';
import { api } from '../lib/api';
import type { User } from '../../shared/types';

export function AuthModal({
  open,
  onClose,
  onAuthenticated,
  notify,
  bankName,
  serverApiKeyConfigured,
}: {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: User, adminEmailConfirmed?: boolean, hasAdminEmail?: boolean) => Promise<void> | void;
  notify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
  bankName: string;
  serverApiKeyConfigured: boolean;
}) {
  const [step, setStep] = useState<'nation' | 'code'>('nation');
  const [nationIdInput, setNationIdInput] = useState('');
  const [personalKeyInput, setPersonalKeyInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [nationPreview, setNationPreview] = useState<{ nationName: string; leaderName: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selfBlockedMode, setSelfBlockedMode] = useState<'none' | 'ready' | 'needs_key'>('none');
  const [fallbackKeyInput, setFallbackKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  // Held transiently only while offering the explicit self-message verification step; always cleared on close/back/success.
  const pendingFallbackKeyRef = useRef<string>('');

  const clearSensitive = () => {
    setPersonalKeyInput('');
    setFallbackKeyInput('');
    pendingFallbackKeyRef.current = '';
    setSelfBlockedMode('none');
  };

  const resetAndClose = () => {
    setStep('nation');
    setErrorMsg(null);
    setCodeInput('');
    clearSensitive();
    setNationPreview(null);
    onClose();
  };

  const submitStart = async (allowSelfFallback: boolean) => {
    setErrorMsg(null);
    const cleanedId = Number(nationIdInput.replace(/[^\d]/g, ''));
    if (!Number.isInteger(cleanedId) || cleanedId <= 0) {
      setErrorMsg('Enter a valid numeric Politics & War Nation ID.');
      return;
    }

    const keyToSend = allowSelfFallback
      ? (pendingFallbackKeyRef.current || fallbackKeyInput.trim())
      : personalKeyInput.trim();

    if (allowSelfFallback && !keyToSend) {
      setErrorMsg('Paste the personal Politics & War API key for this nation to verify ownership.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.authStart(
        cleanedId,
        keyToSend || undefined,
        allowSelfFallback
      );
      clearSensitive();

      if (res.verifiedImmediately && res.token && res.user) {
        await onAuthenticated(res.token, res.user, res.adminEmailConfirmed, res.hasAdminEmail);
        notify('success', 'Nation verified', `Welcome, ${res.user.displayName}. Your banking profile is ready.`);
        resetAndClose();
        return;
      }

      if (res.challengeSent) {
        setNationPreview({
          nationName: res.nationName ?? `Nation #${cleanedId}`,
          leaderName: res.leaderName ?? 'Leader',
        });
        setStep('code');
        notify(
          'info',
          'Verification code sent',
          `Check your Politics & War inbox for ${res.nationName ?? `Nation #${cleanedId}`}.`
        );
      }
    } catch (err) {
      const apiErr = err as Error & { code?: string; details?: Record<string, unknown> };
      const msg = apiErr instanceof Error ? apiErr.message : 'Unable to start verification.';
      if (apiErr?.code === 'SELF_MESSAGE_BLOCKED') {
        const canFallback = Boolean(apiErr.details?.canFallbackWithApiKey && keyToSend);
        if (canFallback) {
          pendingFallbackKeyRef.current = keyToSend;
          setSelfBlockedMode('ready');
        } else {
          pendingFallbackKeyRef.current = '';
          setSelfBlockedMode('needs_key');
        }
        setPersonalKeyInput('');
        setErrorMsg(null);
      } else {
        // Keep the inline fallback visible if the user mistyped their fallback key
        if (!allowSelfFallback) {
          clearSensitive();
        }
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitStart(false);
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanedId = Number(nationIdInput.replace(/[^\d]/g, ''));
    const cleanedCode = codeInput.trim().replace(/\s+/g, '');
    if (cleanedCode.length !== 6) {
      setErrorMsg('Enter the 6-digit code sent to your Politics & War inbox.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.authVerify(cleanedId, cleanedCode);
      await onAuthenticated(res.token, res.user, res.adminEmailConfirmed, res.hasAdminEmail);
      notify('success', 'Nation verified', `Signed in as ${res.user.displayName} (${res.user.role.replace('_', ' ')}).`);
      resetAndClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={resetAndClose}
      title={step === 'nation' ? `Verify Your Nation — ${bankName}` : 'Enter In-Game Verification Code'}
      subtitle={
        step === 'nation'
          ? 'Sign in with your Politics & War Nation ID. We always send a one-time 6-digit code to your in-game inbox.'
          : `Enter the 6-digit code delivered to ${nationPreview?.nationName ?? `Nation #${nationIdInput}`}.`
      }
    >
      {step === 'nation' ? (
        <form onSubmit={handleStart} className="space-y-4 text-xs">
          <div>
            <label htmlFor="auth-nation-id" className="block font-medium text-[#172B40] dark:text-white mb-1.5">
              Politics &amp; War Nation ID
            </label>
            <input
              id="auth-nation-id"
              type="text"
              inputMode="numeric"
              required
              autoFocus
              value={nationIdInput}
              onChange={(e) => {
                setNationIdInput(e.target.value);
                setSelfBlockedMode('none');
                setFallbackKeyInput('');
                pendingFallbackKeyRef.current = '';
              }}
              placeholder="e.g. 649419"
              className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
            />
            <p className="mt-1 text-[11px] text-[#66788A] dark:text-[#9AABBE]">
              Found in your nation URL: politicsandwar.com/nation/id=<strong>YOUR_ID</strong>
            </p>
          </div>

          {selfBlockedMode === 'none' && (
            <div>
              <label htmlFor="auth-api-key" className="flex items-center justify-between font-medium text-[#172B40] dark:text-white mb-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span>Personal API Key</span>
                </span>
                <span className="text-[11px] font-normal text-[#66788A]">Optional · Encrypted server-side</span>
              </label>
              <input
                id="auth-api-key"
                type="password"
                autoComplete="off"
                value={personalKeyInput}
                onChange={(e) => {
                  setPersonalKeyInput(e.target.value);
                  setSelfBlockedMode('none');
                  pendingFallbackKeyRef.current = '';
                }}
                placeholder="Optional for automated banking features"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
              />
              <p className="mt-1 text-[11px] text-[#66788A] dark:text-[#9AABBE]">
                We send a 6-digit code to your in-game inbox. If you include your personal key, it is validated, encrypted on the server, and saved after verification.
              </p>
            </div>
          )}

          {selfBlockedMode !== 'none' && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-100 text-[11px] space-y-3">
              <p className="leading-relaxed">
                <strong>Self-message blocked by Politics &amp; War:</strong> the configured alliance API key belongs to this same nation, so P&amp;W won&apos;t let it send a message to itself. Verify ownership using your personal API key below to sign in now. To receive inbox codes on this nation in the future, add a separate <strong>Verification Sender API Key</strong> in Game Integration.
              </p>
              {selfBlockedMode === 'needs_key' && (
                <div>
                  <label htmlFor="auth-fallback-key" className="block font-medium mb-1">
                    Personal API Key for Nation #{nationIdInput.replace(/[^\d]/g, '')}
                  </label>
                  <input
                    id="auth-fallback-key"
                    type="password"
                    autoComplete="off"
                    autoFocus
                    value={fallbackKeyInput}
                    onChange={(e) => setFallbackKeyInput(e.target.value)}
                    placeholder="Paste your Politics & War API key"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#0B1420] text-[#172B40] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                  />
                </div>
              )}
              <button
                type="button"
                disabled={busy || (selfBlockedMode === 'needs_key' && !fallbackKeyInput.trim())}
                onClick={() => submitStart(true)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#10243A] hover:bg-[#091827] dark:bg-[#087F5B] dark:hover:bg-[#06694b] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{busy ? 'Verifying...' : 'Verify Ownership & Sign In'}</span>
              </button>
            </div>
          )}

          {!serverApiKeyConfigured && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-[11px]">
              No main alliance API key is configured yet, so in-game message codes cannot be sent. Add a sender nation API key in Game Integration (or configure <span className="font-mono">PNW_API_KEY</span>).
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 text-[11px]">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#66788A]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#087F5B]" />
              Stays signed in for 7 days until you sign out
            </span>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{busy ? 'Sending...' : 'Send Code In-Game'}</span>
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleVerify} className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200">
            We sent a 6-digit verification message to <strong>{nationPreview?.nationName}</strong> ({nationPreview?.leaderName}) on Politics &amp; War. It expires in 15 minutes.
          </div>

          <div>
            <label htmlFor="auth-code-input" className="block font-medium text-[#172B40] dark:text-white mb-1.5">
              6-Digit Verification Code
            </label>
            <input
              id="auth-code-input"
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              autoFocus
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="123456"
              className="w-full px-4 py-3 text-center text-2xl tracking-[0.45em] font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
            />
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 text-[11px]">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setStep('nation');
                setErrorMsg(null);
                setCodeInput('');
                clearSensitive();
              }}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs text-[#66788A] hover:text-[#172B40] dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Change Nation</span>
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {busy ? 'Verifying...' : 'Verify & Open Banking Profile'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
