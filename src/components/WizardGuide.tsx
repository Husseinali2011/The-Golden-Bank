import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  ChevronLeft,
  Compass,
  ExternalLink,
  Landmark,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import type { User } from '../../shared/types';
import { buildPnwAllianceBankUrl } from '../../shared/pnwLinks';
import type { PageKey } from '../types/app';
import { Modal } from './ui/Primitives';

const OWNER_NATION_ID = 640402;

interface WizardStep {
  title: string;
  subtitle: string;
  description: string;
  bullets: string[];
  actionLabel?: string;
  actionPage?: PageKey;
  externalHref?: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function getWizardRoleGroup(user: User): 'owner' | 'staff' | 'member' {
  if (user.gameNationId === OWNER_NATION_ID || user.id === 'usr-operator') return 'owner';
  if (['administrator', 'leader', 'econ', 'senior_banker', 'banker', 'auditor', 'offshore_holder'].includes(user.role)) {
    return 'staff';
  }
  return 'member';
}

export function getWizardStorageKey(user: User): string {
  return `orbis_wizard_seen_${getWizardRoleGroup(user)}_${user.id}`;
}

export function WizardGuide({
  open,
  onClose,
  user,
  allianceId,
  allianceName,
  bankName,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  user: User;
  allianceId?: number | null;
  allianceName: string;
  bankName: string;
  onNavigate: (page: PageKey) => void;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [dontShowAgain, setDontShowAgain] = useState(true);

  const roleGroup = getWizardRoleGroup(user);
  const bankUrl = buildPnwAllianceBankUrl(allianceId);

  const steps: WizardStep[] = useMemo(() => {
    if (roleGroup === 'owner') {
      return [
        {
          title: `Welcome, Owner #${OWNER_NATION_ID}`,
          subtitle: 'Full Administrative Control',
          description: `You are recognized as the permanently locked Owner of ${bankName}. This alliance serves directly as the offshore bank holding member safekeeping and treasury funds.`,
          bullets: [
            'Only your nation (#640402) can promote or demote registered nations.',
            'Your role is permanently locked and cannot be removed.',
            'All API keys, Bot keys, and sender keys stay strictly encrypted server-side.',
          ],
          icon: ShieldCheck,
        },
        {
          title: 'Connect & Verify Game Keys',
          subtitle: 'Live Sync + Automated Payouts',
          description: `Verify ${allianceName}’s Politics & War API key in Game Integration to pull real bank records, member deposits, and taxes.`,
          bullets: [
            'Main API Key powers live bank syncs and verification messages.',
            'Bot Key (optional) unlocks one-tap automated payouts directly from the Transfer Queue.',
            'Verification Sender Key (optional) lets #640402 receive 6-digit codes without P&W self-message blocks.',
          ],
          actionLabel: 'Open Game Integration',
          actionPage: 'game_integration',
          icon: Landmark,
        },
        {
          title: 'Assign Admins & Gov Roles',
          subtitle: 'Delegate Safely',
          description: 'Once members verify their nations with a 6-digit code, visit Members to assign co-Admins, Leaders, Econ Officers, Bankers, or Auditors.',
          bullets: [
            'Promote trusted nations directly to Admin, Leader, or Econ.',
            'Filter by Registered Users to quickly find verified accounts.',
            'Review every role change in the Activity Log.',
          ],
          actionLabel: 'Manage Members & Roles',
          actionPage: 'members',
          icon: Users,
        },
        {
          title: 'Fulfill Withdrawals Fast',
          subtitle: 'Bot Key or Prefilled P&W Link',
          description: 'Every approved withdrawal now gives staff two instant fulfillment paths inspired by Locutus:',
          bullets: [
            'One-tap Send via Bot Key when configured.',
            'Or Open Prefilled P&W Payout Link (pre-fills recipient, cash, resources, and note).',
            'Paste the P&W bankrec ID afterward to close the ledger cleanly.',
          ],
          actionLabel: 'Open Transfer Queue',
          actionPage: 'transfer_queue',
          icon: ArrowRightLeft,
        },
      ];
    }

    if (roleGroup === 'staff') {
      return [
        {
          title: 'Staff & Government Workspace',
          subtitle: `${bankName} · ${allianceName}`,
          description: 'You have elevated access to help manage the offshore alliance bank, verify balances, and process member requests.',
          bullets: [
            'Use Transfer Queue to review, approve, reject, or fulfill withdrawals.',
            'Check Alliance Bank and Member Accounts for live holdings and obligations.',
            'Respond to member questions inside the Support Inbox.',
          ],
          icon: ShieldCheck,
        },
        {
          title: 'Approve & Fulfill Withdrawals',
          subtitle: 'Fast Two-Option Payouts',
          description: 'Open Transfer Queue to review pending requests. Each approved payout validates live available balance before release.',
          bullets: [
            'Send directly with the configured Bot Key, or',
            'Open the Prefilled P&W Payout Link to send manually with zero typos.',
            'Confirm with the in-game bankrec ID to update member balances.',
          ],
          actionLabel: 'Open Transfer Queue',
          actionPage: 'transfer_queue',
          icon: ArrowRightLeft,
        },
        {
          title: 'Review Balances & Reconciliation',
          subtitle: 'Audit-Ready Ledger',
          description: 'Keep bank holdings matched to member safekeeping balances and alliance treasury totals.',
          bullets: [
            'Inspect Alliance Bank totals and live net worth.',
            'Review unmatched deposits or tags in Reconciliation.',
            'Only the Owner (#640402) can grant or change Admin/Gov roles.',
          ],
          actionLabel: 'Open Alliance Bank',
          actionPage: 'alliance_bank',
          icon: Landmark,
        },
        {
          title: 'Support & Member Help',
          subtitle: 'Keep Communication Tight',
          description: 'Track deposit clarifications, missing tags, and withdrawal follow-ups in one inbox.',
          bullets: [
            'Filter open, in-progress, and resolved tickets.',
            'Jump directly to the relevant P&W alliance bank page when needed.',
          ],
          actionLabel: 'Open Support Inbox',
          actionPage: 'support',
          icon: Compass,
        },
      ];
    }

    return [
      {
        title: `Welcome to ${bankName}`,
        subtitle: `Verified Member${user.gameNationId ? ` · #${user.gameNationId}` : ''}`,
        description: `Your personal banking portal inside ${allianceName}. Track your deposits, taxes paid, net worth, and withdrawals from one mobile-friendly dashboard.`,
        bullets: [
          'Only your verified nation can submit withdrawal requests.',
          'Every balance reflects real synced bank records and ledger postings.',
          'Your safekeeping balance stays tracked separately from alliance treasury.',
        ],
        icon: Wallet,
      },
      {
        title: 'How to Deposit Funds',
        subtitle: 'Prefilled P&W Bank Link',
        description: 'Open Deposits to build a prefilled Politics & War bank link with your exact cash, resources, and note—then send it in-game in seconds.',
        bullets: [
          'Add #deposit in the bank note so sync tags it automatically.',
          'Once synced, your deposit credits your personal safekeeping balance.',
          'No manual spreadsheet tracking needed.',
        ],
        actionLabel: 'Go to Deposits',
        actionPage: 'deposits',
        externalHref: bankUrl ?? undefined,
        icon: Landmark,
      },
      {
        title: 'Requesting a Withdrawal',
        subtitle: 'Quick-Fill Amounts & Live Status',
        description: 'Head to Withdraw / Transfers whenever you need funds back. Use 25%, 50%, 75%, or MAX buttons to fill exact balances fast.',
        bullets: [
          'Pick a quick reason chip (City build, Warchest, Resource buy, etc.).',
          'Track pending requests right below the form and cancel anytime before payout.',
          'Staff receive an instant queue item with prefilled payout info.',
        ],
        actionLabel: 'Go to Withdraw',
        actionPage: 'transfers',
        icon: ArrowRightLeft,
      },
      {
        title: 'Taxes & Support',
        subtitle: 'Full Transparency',
        description: 'Check your Taxes page anytime to inspect taxed cash and resources synced from game records, or message staff via Support.',
        bullets: [
          'Review every deposit, tax, and withdrawal in Transactions.',
          'Need help with a missing bankrec or adjustment? Open a Support ticket.',
        ],
        actionLabel: 'View My Taxes',
        actionPage: 'taxes',
        icon: Compass,
      },
    ];
  }, [allianceId, allianceName, bankName, roleGroup, user.gameNationId]);

  const current = steps[Math.min(stepIndex, steps.length - 1)];
  const Icon = current.icon;
  const isLast = stepIndex >= steps.length - 1;

  const finish = (navigateTo?: PageKey) => {
    if (dontShowAgain) {
      localStorage.setItem(getWizardStorageKey(user), '1');
    }
    setStepIndex(0);
    onClose();
    if (navigateTo) {
      onNavigate(navigateTo);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => finish()}
      title="Setup & Banking Guide"
      subtitle={
        roleGroup === 'owner'
          ? `Owner workspace · Nation #${OWNER_NATION_ID}`
          : roleGroup === 'staff'
          ? 'Government & bank staff walkthrough'
          : 'Member quick-start walkthrough'
      }
      wide
    >
      <div className="space-y-5">
        {/* Progress bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#66788A] dark:text-[#9AABBE]">
            <span className="font-medium text-[#172B40] dark:text-white">
              Step {stepIndex + 1} of {steps.length}
            </span>
            <span className="font-mono">{Math.round(((stepIndex + 1) / steps.length) * 100)}%</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
            {steps.map((s, idx) => (
              <button
                key={s.title}
                type="button"
                onClick={() => setStepIndex(idx)}
                className={`h-1.5 rounded-full transition-colors cursor-pointer ${
                  idx <= stepIndex
                    ? 'bg-[#087F5B]'
                    : 'bg-[#E2E8F0] dark:bg-[#293C51]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Active Step Card */}
        <div className="rounded-xl border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB]/70 dark:bg-[#0B1420] p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#10243A] dark:bg-[#087F5B] text-white flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#087F5B] dark:text-emerald-400">
                {current.subtitle}
              </p>
              <h3 className="text-base sm:text-lg font-display font-semibold text-[#172B40] dark:text-white leading-snug">
                {current.title}
              </h3>
            </div>
          </div>

          <p className="text-sm text-[#172B40]/85 dark:text-[#E8EFF7]/85 leading-relaxed">
            {current.description}
          </p>

          <ul className="space-y-2">
            {current.bullets.map((bullet) => (
              <li key={bullet} className="flex items-start gap-2 text-xs sm:text-sm text-[#425466] dark:text-[#C5D2E0]">
                <CheckCircle2 className="w-4 h-4 text-[#087F5B] dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>

          {(current.actionLabel && current.actionPage) || current.externalHref ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {current.actionLabel && current.actionPage && (
                <button
                  type="button"
                  onClick={() => finish(current.actionPage)}
                  className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#10243A] dark:bg-[#087F5B] text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 hover:opacity-95 cursor-pointer"
                >
                  <span>{current.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {current.externalHref && (
                <a
                  href={current.externalHref}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#132235] text-[#172B40] dark:text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41]"
                >
                  <span>Open P&W Bank</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          ) : null}
        </div>

        {/* Footer controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-[#66788A] dark:text-[#9AABBE] cursor-pointer select-none min-h-[36px]">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="rounded border-[#CBD5E1] text-[#087F5B] focus:ring-[#087F5B]"
            />
            <span>Don’t open automatically next time</span>
          </label>

          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              disabled={stepIndex === 0}
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] text-xs font-medium text-[#172B40] dark:text-white disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            {isLast ? (
              <button
                type="button"
                onClick={() => finish()}
                className="min-h-[44px] sm:min-h-[38px] px-5 py-2 rounded-lg bg-[#087F5B] text-white text-xs sm:text-sm font-semibold hover:bg-[#06694B] cursor-pointer"
              >
                Finish Guide
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.min(steps.length - 1, i + 1))}
                className="min-h-[44px] sm:min-h-[38px] px-5 py-2 rounded-lg bg-[#087F5B] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#06694B] cursor-pointer"
              >
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
