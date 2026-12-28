import React from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Landmark,
  Moon,
  ShieldCheck,
  Sun,
  Users,
} from 'lucide-react';
import { ALL_RESOURCE_KEYS, RESOURCE_MAP } from '../../shared/resources';
import { BrandLogo, TagPill } from './ui/Primitives';
import type { AuthStatusResponse } from '../types/app';

const FEATURES = [
  {
    index: '01',
    title: 'Main Alliance (Deposits & Tracking)',
    description:
      'Connect your main alliance API key where members deposit money and resources. Automatically tracks all 12 bank fields, tax brackets, and member logs.',
    icon: Building2,
  },
  {
    index: '02',
    title: 'Offshore Holder (Money Vault)',
    description:
      'Track the offshore alliance holding the funds separately from member deposits, with live holdings sync, holder Nation ID tracking, and payout oversight.',
    icon: Landmark,
  },
  {
    index: '03',
    title: 'Members (Balances & Withdrawals)',
    description:
      'Verified nations view their personal balance, taxes paid, and full history, submit withdrawal requests, and open support tickets with staff.',
    icon: Users,
  },
];

export function LandingPage({
  status,
  onSignIn,
  theme = 'dark',
  onToggleTheme,
}: {
  status: AuthStatusResponse | null;
  onSignIn: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}) {
  const bankName = status?.bankName || 'Orbis Bank';
  const apiReady = Boolean(status?.serverApiKeyConfigured);
  const logoText =
    bankName
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'OB';

  return (
    <div id="home" className="min-h-screen bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-[#E8EFF7]">
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#0B1420]/90 backdrop-blur-md border-b border-[#E2E8F0] dark:border-[#293C51]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#home"
            className="flex items-center gap-2.5 text-lg font-display font-bold tracking-tight text-[#10243A] dark:text-white whitespace-nowrap shrink-0"
          >
            <BrandLogo
              abbreviation={logoText}
              primaryColor="#10243A"
              secondaryColor="#087F5B"
              size="sm"
            />
            <span>{bankName}</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#66788A] dark:text-[#9AABBE]">
            <a href="#home" className="hover:text-[#10243A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Home
            </a>
            <a href="#features" className="hover:text-[#10243A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#tax-and-bank" className="hover:text-[#10243A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Tax &amp; Bank
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="min-w-[40px] min-h-[40px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-[#293C51] text-[#66788A] dark:text-[#9AABBE] hover:text-[#10243A] dark:hover:text-white hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-sm font-medium text-white bg-[#10243A] hover:bg-[#091827] dark:bg-[#087F5B] dark:hover:bg-[#18A77A] rounded-lg transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden">
        <div
          className="absolute inset-0 pointer-events-none opacity-60 dark:opacity-35"
          style={{
            background:
              'radial-gradient(60rem 30rem at 85% 15%, rgba(8, 127, 91, 0.14), transparent 70%), radial-gradient(50rem 28rem at 15% 10%, rgba(16, 36, 58, 0.08), transparent 70%)',
          }}
          aria-hidden="true"
        />

        <div className="relative max-w-7xl mx-auto px-6 py-16 lg:py-24 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 stagger-1">
            <h1 className="text-[clamp(2.4rem,4.5vw,3.6rem)] font-display font-bold leading-[1.08] tracking-tight text-[#10243A] dark:text-white [text-wrap:balance]">
              Alliance banking, verified by your nation.
            </h1>
            <p className="mt-5 text-base lg:text-lg text-[#66788A] dark:text-[#9AABBE] leading-relaxed max-w-xl">
              Built around three clear sides: your main alliance tracks deposits and taxes, your offshore bank holds the treasury safely, and verified members manage balances and withdrawals.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={onSignIn}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] rounded-lg transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <span>Sign In with Nation ID</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#features"
                className="min-h-[48px] inline-flex items-center justify-center px-6 py-3 text-sm font-semibold text-[#10243A] dark:text-[#E8EFF7] bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] hover:border-[#087F5B]/60 rounded-lg transition-colors whitespace-nowrap"
              >
                Explore Features
              </a>
            </div>
            <p className="mt-6 text-xs text-[#66788A] dark:text-[#9AABBE]">
              Account balances and tax logs remain private until you verify your Nation ID with the 6-digit in-game code.
            </p>
          </div>

          {/* Public Alliance Card — Zero Private Balances */}
          <div className="lg:col-span-6 stagger-2">
            <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 shadow-xl shadow-slate-900/15 dark:shadow-black/35 card-interactive">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0] dark:border-[#293C51]">
                <div>
                  <p className="text-xs font-medium text-[#66788A] dark:text-[#9AABBE]">Alliance Banking</p>
                  <p className="text-sm font-semibold text-[#172B40] dark:text-white mt-0.5">
                    {status?.allianceName || 'Main Alliance'}
                    {status?.allianceId ? ` (#${status.allianceId})` : ''}
                  </p>
                </div>
                <span className="text-xs font-mono text-[#66788A] dark:text-[#9AABBE]">API v3</span>
              </div>

              <div className="mt-4 rounded-xl p-5 text-white balance-hero-gradient">
                <div className="flex items-center gap-2 text-xs text-white/80 font-medium">
                  {apiReady ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                  ) : (
                    <Clock className="w-4 h-4 text-amber-300" />
                  )}
                  <span>{apiReady ? 'In-Game Code Verification Active' : 'Awaiting Alliance API Key'}</span>
                </div>
                <p className="mt-2 text-xl lg:text-2xl font-display font-bold tracking-tight">
                  Sign in to view your account
                </p>
                <p className="mt-2 text-xs text-white/75 leading-relaxed">
                  Enter your Politics &amp; War Nation ID to receive a 6-digit verification code in your in-game inbox. Optionally link a personal API key for automated banking.
                </p>
              </div>

              <div className="mt-5">
                <p className="text-xs font-medium text-[#66788A] dark:text-[#9AABBE] mb-2.5">
                  12 Tracked Bank &amp; Tax Resources
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-xs">
                  {ALL_RESOURCE_KEYS.map((key) => (
                    <div
                      key={key}
                      className="px-2.5 py-2 rounded-lg bg-[#F5F7FB] dark:bg-[#1A2C41] text-[#172B40] dark:text-[#E8EFF7] font-medium truncate"
                    >
                      {RESOURCE_MAP[key].displayName}
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-[#E2E8F0] dark:border-[#293C51] flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <TagPill tag="deposits" />
                  <TagPill tag="taxes" />
                  <TagPill tag="withdrawals" />
                </div>
                <span className="text-[#66788A] dark:text-[#9AABBE] font-mono whitespace-nowrap">
                  Live Sync
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Features Section */}
      <section id="features" className="max-w-7xl mx-auto px-6 py-20 border-t border-[#E2E8F0] dark:border-[#293C51]">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-display font-bold tracking-tight text-[#10243A] dark:text-white">
            Everything your alliance bank needs
          </h2>
          <p className="mt-3 text-base text-[#66788A] dark:text-[#9AABBE]">
            Real data synced from Politics &amp; War into one ledger for balances, member taxes, withdrawals, and support.
          </p>
        </div>

        <div className="mt-12 grid md:grid-cols-3 gap-6">
          {FEATURES.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.index}
                className={`bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-xl p-6 flex flex-col justify-between card-interactive stagger-${idx + 1}`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-medium text-[#087F5B] dark:text-emerald-400">
                      {item.index}.
                    </span>
                    <Icon className="w-5 h-5 text-[#10243A] dark:text-[#9AABBE]" />
                  </div>
                  <h3 className="mt-4 text-lg font-display font-semibold text-[#172B40] dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm text-[#66788A] dark:text-[#9AABBE] leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Tax & Bank Verification Section */}
      <section id="tax-and-bank" className="max-w-7xl mx-auto px-6 py-20 border-t border-[#E2E8F0] dark:border-[#293C51]">
        <div className="grid lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-5">
            <h2 className="text-2xl lg:text-3xl font-display font-bold tracking-tight text-[#10243A] dark:text-white">
              Nation-verified access in seconds
            </h2>
            <p className="mt-4 text-sm text-[#66788A] dark:text-[#9AABBE] leading-relaxed">
              No passwords to manage. Ownership is verified with a one-time code sent directly to your Politics &amp; War inbox, and any API key saved on the server is encrypted at rest and never sent back to the browser.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#10243A] hover:bg-[#091827] dark:bg-[#087F5B] dark:hover:bg-[#18A77A] rounded-lg transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Sign In with Nation ID</span>
            </button>
          </div>

          <div className="lg:col-span-7 grid sm:grid-cols-3 gap-4">
            {[
              { step: 'Step 1', title: 'Enter Nation ID', text: 'Provide your numeric P&W Nation ID. Optionally include a personal API key for automation.' },
              { step: 'Step 2', title: 'Enter Inbox Code', text: 'Receive a 6-digit verification code in your Politics & War messages.' },
              { step: 'Step 3', title: 'Open Your Bank', text: 'View your balance, tax totals, withdrawal eligibility, and transaction history.' },
            ].map((item) => (
              <div
                key={item.step}
                className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-xl p-5"
              >
                <span className="text-[11px] font-mono text-[#087F5B] dark:text-emerald-400">{item.step}</span>
                <h3 className="mt-2 text-sm font-semibold text-[#172B40] dark:text-white">{item.title}</h3>
                <p className="mt-1.5 text-xs text-[#66788A] dark:text-[#9AABBE] leading-relaxed">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-[#E2E8F0] dark:border-[#293C51] py-8 px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#66788A] dark:text-[#9AABBE]">
          <span>{bankName} · Politics &amp; War Alliance Banking</span>
          <span>Live GraphQL API v3 integration · Not affiliated with Politics &amp; War</span>
        </div>
      </footer>
    </div>
  );
}
