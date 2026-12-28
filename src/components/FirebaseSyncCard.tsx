import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import { CheckCircle2, Cloud, Database, ExternalLink, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID, auth, googleProvider } from '../lib/firebase';
import {
  ensureFirebaseUserProfile,
  loadFirestoreOverview,
  syncBankingSnapshotToFirestore,
  type FirestoreOverview,
} from '../lib/firebaseSync';
import type { BootstrapResponse } from '../types/app';
import { formatMoney } from '../../shared/resources';
import { formatDateTime } from './ui/Primitives';

const FIREBASE_CONSOLE_DB_SEGMENT = FIREBASE_DATABASE_ID === '(default)' ? '-default-' : FIREBASE_DATABASE_ID;
const FIREBASE_CONSOLE_DATA_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_CONSOLE_DB_SEGMENT}/data`;
const FIREBASE_AUTO_SYNC_MS = 5 * 60 * 1000;

export function FirebaseSyncCard({
  data,
  notify,
}: {
  data: BootstrapResponse;
  notify?: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [overview, setOverview] = useState<FirestoreOverview | null>(null);
  const [busy, setBusy] = useState<'signin' | 'sync' | 'load' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      setAuthReady(true);
      if (!user) {
        setOverview(null);
      }
    });
    return unsub;
  }, []);

  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    if (!authReady || !fbUser) return;
    let active = true;
    setBusy('load');
    loadFirestoreOverview(fbUser.uid)
      .then((res) => {
        if (active) {
          setOverview(res);
          setErrorMsg(null);
        }
      })
      .catch((err) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load Firebase summary.');
        }
      })
      .finally(() => {
        if (active) setBusy(null);
      });
    return () => {
      active = false;
    };
  }, [authReady, fbUser]);

  // Automatically sync banking snapshots to Firebase every 5 minutes while connected
  useEffect(() => {
    if (!authReady || !fbUser) return;
    const timer = setInterval(() => {
      void (async () => {
        try {
          await ensureFirebaseUserProfile(fbUser);
          await syncBankingSnapshotToFirestore(fbUser, dataRef.current);
          const ov = await loadFirestoreOverview(fbUser.uid);
          setOverview(ov);
          setErrorMsg(null);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Automatic Firebase sync failed.');
        }
      })();
    }, FIREBASE_AUTO_SYNC_MS);
    return () => clearInterval(timer);
  }, [authReady, fbUser]);

  const handleSignIn = async () => {
    setErrorMsg(null);
    setBusy('signin');
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await ensureFirebaseUserProfile(cred.user);
      const ov = await loadFirestoreOverview(cred.user.uid);
      setOverview(ov);
      notify?.('success', 'Firebase connected', `Signed in as ${cred.user.email || cred.user.displayName}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in cancelled or failed.';
      setErrorMsg(msg);
      notify?.('error', 'Firebase sign-in failed', msg);
    } finally {
      setBusy(null);
    }
  };

  const handleSync = async () => {
    if (!fbUser) return;
    setErrorMsg(null);
    setBusy('sync');
    try {
      await ensureFirebaseUserProfile(fbUser);
      const res = await syncBankingSnapshotToFirestore(fbUser, data);
      const ov = await loadFirestoreOverview(fbUser.uid);
      setOverview(ov);
      notify?.(
        'success',
        'Saved to Firebase',
        `Synced ${res.syncedCount} record(s) across Main Alliance, Offshore Holder, and Members.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed.';
      setErrorMsg(msg);
      notify?.('error', 'Firebase sync failed', msg);
    } finally {
      setBusy(null);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setOverview(null);
    setErrorMsg(null);
    notify?.('info', 'Firebase disconnected', 'Google cloud session signed out.');
  };

  const mainSaved = overview?.alliances.find((a) => a.side === 'main_alliance');
  const offshoreSaved = overview?.alliances.find((a) => a.side === 'offshore');

  return (
    <section className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6 space-y-5 text-xs card-interactive">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E2E8F0] dark:border-[#293C51]">
        <div className="min-w-0">
          <h3 className="text-sm font-display font-semibold text-[#10243A] dark:text-white inline-flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[#087F5B] dark:text-emerald-400" />
            <span>Firebase Cloud Database</span>
          </h3>
          <p className="text-[#66788A] dark:text-[#9AABBE] mt-0.5 leading-relaxed">
            Stores structured snapshots of your Main Alliance, Offshore Holder, Members, transactions, withdrawals, and support tickets in <span className="font-mono text-[#172B40] dark:text-white">{FIREBASE_PROJECT_ID}</span>. Auto-syncs every 5 minutes while connected. API keys never leave the encrypted server vault.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#087F5B] dark:text-emerald-400 whitespace-nowrap shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Protected by Rules</span>
        </span>
      </div>

      <div className="grid sm:grid-cols-2 gap-3 text-[11px]">
        <div className="p-3 rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/70 border border-[#E2E8F0] dark:border-[#293C51]">
          <p className="text-[#66788A] dark:text-[#9AABBE]">Project</p>
          <p className="mt-0.5 font-mono font-semibold text-[#172B40] dark:text-white truncate">{FIREBASE_PROJECT_ID}</p>
        </div>
        <div className="p-3 rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/70 border border-[#E2E8F0] dark:border-[#293C51]">
          <p className="text-[#66788A] dark:text-[#9AABBE]">Firestore Database</p>
          <p className="mt-0.5 font-mono font-semibold text-[#172B40] dark:text-white truncate">{FIREBASE_DATABASE_ID}</p>
        </div>
      </div>

      {/* Direct Firebase Console Access Guide */}
      <div className="p-4 rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/70 border border-[#E2E8F0] dark:border-[#293C51] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 text-[11px]">
          <p className="font-semibold text-[#172B40] dark:text-white">How to access your database</p>
          <ol className="list-decimal list-inside text-[#66788A] dark:text-[#9AABBE] space-y-0.5">
            <li>Open the Firebase Console link signed into your project Google account.</li>
            <li>Verify database <span className="font-mono text-[#172B40] dark:text-white">{FIREBASE_DATABASE_ID}</span> is selected.</li>
            <li>Browse collections: alliances, members, transactions, transferRequests, supportTickets, syncLogs, and users.</li>
          </ol>
        </div>
        <a
          href={FIREBASE_CONSOLE_DATA_URL}
          target="_blank"
          rel="noreferrer"
          className="min-h-[40px] px-4 py-2 rounded-lg bg-[#10243A] hover:bg-[#0B1A2B] dark:bg-[#1E3A5F] dark:hover:bg-[#274B78] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <span>Open Firebase Console</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {!authReady ? (
        <div className="py-4 text-center text-[#66788A] dark:text-[#9AABBE]">Checking Firebase session...</div>
      ) : !fbUser ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-[#F5F7FB] dark:bg-[#1A2C41]/70 border border-[#E2E8F0] dark:border-[#293C51]">
          <div>
            <p className="font-semibold text-[#172B40] dark:text-white">Connect Google to back up &amp; sync</p>
            <p className="text-[#66788A] dark:text-[#9AABBE] mt-0.5">
              Sign in with Google to write and inspect live alliance, offshore, and member collections in Firestore.
            </p>
          </div>
          <button
            type="button"
            disabled={busy === 'signin'}
            onClick={handleSignIn}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] disabled:opacity-60 rounded-lg transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{busy === 'signin' ? 'Connecting...' : 'Connect Google Account'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="font-medium text-[#172B40] dark:text-white truncate">
                Connected as {fbUser.email || fbUser.displayName}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busy === 'sync'}
                onClick={handleSync}
                className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] disabled:opacity-60 rounded-lg transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy === 'sync' ? 'animate-spin' : ''}`} />
                <span>{busy === 'sync' ? 'Syncing...' : 'Sync Snapshot to Firebase'}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#66788A] hover:text-[#172B40] dark:hover:text-white border border-[#E2E8F0] dark:border-[#293C51] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          </div>

          {overview && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {[
                  ['Alliances', overview.counts.alliances],
                  ['Members', overview.counts.members],
                  ['Transactions', overview.counts.transactions],
                  ['Withdrawals', overview.counts.transferRequests],
                  ['Tickets', overview.counts.supportTickets],
                  ['Sync Logs', overview.counts.syncLogs],
                ].map(([label, count]) => (
                  <div
                    key={String(label)}
                    className="p-3 rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/70 border border-[#E2E8F0] dark:border-[#293C51]"
                  >
                    <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE]">{label}</p>
                    <p className="mt-1 text-lg font-mono font-semibold tabular-nums text-[#172B40] dark:text-white">
                      {count}
                    </p>
                  </div>
                ))}
              </div>

              {(mainSaved || offshoreSaved) && (
                <div className="grid sm:grid-cols-2 gap-3">
                  {mainSaved && (
                    <div className="p-3.5 rounded-xl bg-[#F5F7FB] dark:bg-[#1A2C41]/60 border border-[#E2E8F0] dark:border-[#293C51]">
                      <p className="text-[11px] font-medium text-[#087F5B] dark:text-emerald-400">Main Alliance (Saved)</p>
                      <p className="text-sm font-semibold text-[#172B40] dark:text-white mt-0.5">
                        {mainSaved.name} #{mainSaved.gameAllianceId}
                      </p>
                      <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] mt-1 font-mono tabular-nums">
                        {formatMoney(mainSaved.cash, false)} · {mainSaved.memberCount} members · {formatDateTime(mainSaved.lastSyncAt || '')}
                      </p>
                    </div>
                  )}
                  {offshoreSaved && (
                    <div className="p-3.5 rounded-xl bg-[#F5F7FB] dark:bg-[#1A2C41]/60 border border-[#E2E8F0] dark:border-[#293C51]">
                      <p className="text-[11px] font-medium text-sky-600 dark:text-sky-400">Offshore Holder (Saved)</p>
                      <p className="text-sm font-semibold text-[#172B40] dark:text-white mt-0.5">
                        {offshoreSaved.name} #{offshoreSaved.gameAllianceId}
                      </p>
                      <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] mt-1 font-mono tabular-nums">
                        {formatMoney(offshoreSaved.cash, false)} · Holder #{offshoreSaved.holderNationId || '—'} · {formatDateTime(offshoreSaved.lastSyncAt || '')}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 text-[11px] break-words">
          {errorMsg}
        </div>
      )}
    </section>
  );
}
