import React from 'react';
import {
  AlertTriangle,
  Atom,
  Banknote,
  Boxes,
  CheckCircle2,
  Clock,
  Crosshair,
  Droplets,
  Flame,
  Fuel,
  Hammer,
  Hexagon,
  Layers,
  Shield,
  Wheat,
  X,
  XCircle,
} from 'lucide-react';
import type { ResourceKey, TagDefinition, TransferStatus } from '../../../shared/types';

export function ResourceIcon({ resource, className = 'w-4 h-4' }: { resource: ResourceKey; className?: string }) {
  switch (resource) {
    case 'money': return <Banknote className={className} />;
    case 'coal': return <Flame className={className} />;
    case 'oil': return <Droplets className={className} />;
    case 'uranium': return <Atom className={className} />;
    case 'iron': return <Hammer className={className} />;
    case 'bauxite': return <Hexagon className={className} />;
    case 'lead': return <Shield className={className} />;
    case 'gasoline': return <Fuel className={className} />;
    case 'munitions': return <Crosshair className={className} />;
    case 'steel': return <Layers className={className} />;
    case 'aluminum': return <Boxes className={className} />;
    case 'food': return <Wheat className={className} />;
  }
}

const TAG_COLOR_CLASSES: Record<string, string> = {
  emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
  blue: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70',
  amber: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
  purple: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/70',
  teal: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/70',
  indigo: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70',
  green: 'bg-green-50 text-green-800 border-green-200 dark:bg-green-950/60 dark:text-green-300 dark:border-green-800/70',
  slate: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  red: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
};

const DEFAULT_TAG_COLOR_MAP: Record<string, string> = {
  deposits: 'emerald',
  taxes: 'blue',
  withdrawals: 'amber',
  transfers: 'purple',
  'alliance-transfer': 'purple',
  grants: 'teal',
  loans: 'indigo',
  repayments: 'green',
  adjustments: 'slate',
  refunds: 'emerald',
  treasury: 'slate',
  unclassified: 'red',
  cash: 'emerald',
  gasoline: 'amber',
  food: 'green',
  steel: 'blue',
  munitions: 'red',
  uranium: 'teal',
};

export function TagPill({
  tag,
  tagDefs,
  onClick,
  active,
}: {
  tag: string;
  tagDefs?: TagDefinition[];
  onClick?: (slug: string) => void;
  active?: boolean;
}) {
  const slug = tag.replace(/^#+/, '').toLowerCase();
  const def = tagDefs?.find((t) => t.slug === slug);
  const colorKey = def?.color ?? DEFAULT_TAG_COLOR_MAP[slug] ?? 'slate';
  const style = TAG_COLOR_CLASSES[colorKey] ?? TAG_COLOR_CLASSES.slate;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick(slug);
        }}
        className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          active
            ? 'bg-[#21190B] text-white border-[#21190B] dark:bg-[#D4A017] dark:border-[#E5BE4E] dark:text-[#161005]'
            : `${style} hover:opacity-80`
        }`}
      >
        #{slug}
      </button>
    );
  }

  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-full border whitespace-nowrap shrink-0 ${style}`}>
      #{slug}
    </span>
  );
}

export function StatusBadge({ status }: { status: TransferStatus | 'unresolved' | 'reviewed' | 'resolved' | 'balanced' | 'surplus' | 'deficit' | 'active' | 'overdue' | 'repaid' | 'partially_repaid' | 'paused' | 'closed' | 'requested' }) {
  const map: Record<string, { label: string; cls: string; icon: React.ReactNode }> = {
    completed: { label: 'Completed', cls: 'text-emerald-700 dark:text-emerald-400', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    resolved: { label: 'Resolved', cls: 'text-emerald-700 dark:text-emerald-400', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    balanced: { label: 'Balanced', cls: 'text-emerald-700 dark:text-emerald-400', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    repaid: { label: 'Repaid', cls: 'text-emerald-700 dark:text-emerald-400', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    active: { label: 'Active', cls: 'text-emerald-700 dark:text-emerald-400', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    approved: { label: 'Approved', cls: 'text-sky-700 dark:text-sky-400', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    pending_approval: { label: 'Pending Approval', cls: 'text-amber-700 dark:text-amber-400', icon: <Clock className="w-3.5 h-3.5" /> },
    awaiting_confirmation: { label: 'Awaiting Confirmation', cls: 'text-amber-700 dark:text-amber-400', icon: <Clock className="w-3.5 h-3.5" /> },
    submitted_to_game: { label: 'Submitted to Game', cls: 'text-sky-700 dark:text-sky-400', icon: <Clock className="w-3.5 h-3.5" /> },
    queued: { label: 'Queued', cls: 'text-sky-700 dark:text-sky-400', icon: <Clock className="w-3.5 h-3.5" /> },
    partially_repaid: { label: 'Partially Repaid', cls: 'text-amber-700 dark:text-amber-400', icon: <Clock className="w-3.5 h-3.5" /> },
    surplus: { label: 'Surplus', cls: 'text-amber-700 dark:text-amber-400', icon: <AlertTriangle className="w-3.5 h-3.5" /> },
    needs_review: { label: 'Needs Review', cls: 'text-amber-700 dark:text-amber-400', icon: <AlertTriangle className="w-3.5 h-3.5" /> },
    unresolved: { label: 'Unresolved', cls: 'text-amber-700 dark:text-amber-400', icon: <AlertTriangle className="w-3.5 h-3.5" /> },
    reviewed: { label: 'Reviewed', cls: 'text-sky-700 dark:text-sky-400', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    failed: { label: 'Failed', cls: 'text-rose-700 dark:text-rose-400', icon: <XCircle className="w-3.5 h-3.5" /> },
    rejected: { label: 'Rejected', cls: 'text-rose-700 dark:text-rose-400', icon: <XCircle className="w-3.5 h-3.5" /> },
    deficit: { label: 'Deficit', cls: 'text-rose-700 dark:text-rose-400', icon: <XCircle className="w-3.5 h-3.5" /> },
    overdue: { label: 'Overdue', cls: 'text-rose-700 dark:text-rose-400', icon: <AlertTriangle className="w-3.5 h-3.5" /> },
    cancelled: { label: 'Cancelled', cls: 'text-slate-500 dark:text-slate-400', icon: <XCircle className="w-3.5 h-3.5" /> },
    paused: { label: 'Paused', cls: 'text-amber-700 dark:text-amber-400', icon: <Clock className="w-3.5 h-3.5" /> },
    closed: { label: 'Closed', cls: 'text-slate-500 dark:text-slate-400', icon: <XCircle className="w-3.5 h-3.5" /> },
    requested: { label: 'Requested', cls: 'text-amber-700 dark:text-amber-400', icon: <Clock className="w-3.5 h-3.5" /> },
    draft: { label: 'Draft', cls: 'text-slate-500 dark:text-slate-400', icon: <Clock className="w-3.5 h-3.5" /> },
  };
  const cfg = map[status] ?? { label: status, cls: 'text-slate-600 dark:text-slate-300', icon: <Clock className="w-3.5 h-3.5" /> };
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.cls}`}>
      {cfg.icon}
      <span>{cfg.label}</span>
    </span>
  );
}

export function NationFlag({ code, size = 'md' }: { code: string; size?: 'sm' | 'md' | 'lg' }) {
  const [imgFailed, setImgFailed] = React.useState(false);
  const isUrl = /^https?:\/\//i.test(code);
  const dims = size === 'sm' ? 'w-6 h-4 text-[9px]' : size === 'lg' ? 'w-12 h-8 text-xs' : 'w-8 h-5 text-[10px]';

  if (isUrl && !imgFailed) {
    return (
      <img
        src={code}
        alt="Nation flag"
        onError={() => setImgFailed(true)}
        className={`rounded-sm object-cover border border-[#E6DEC9] dark:border-[#352C1D] shrink-0 ${dims}`}
      />
    );
  }

  const label = isUrl ? 'PNW' : code.slice(0, 2).toUpperCase() || '—';
  const palette = ['#21190B', '#9A6B0A', '#3D2B0B', '#7E5606', '#2C200C', '#5A3E0A'];
  const hash = label.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const bg = palette[hash % palette.length];
  return (
    <span
      className={`inline-flex items-center justify-center rounded-sm font-mono font-semibold text-white tracking-wider shrink-0 select-none ${dims}`}
      style={{
        background: `linear-gradient(180deg, ${bg} 82%, #E5BE4E 82%, #E5BE4E 92%, ${bg} 92%)`,
      }}
      aria-hidden="true"
    >
      <span className="-translate-y-px">{label.slice(0, 2)}</span>
    </span>
  );
}

export function BrandLogo({
  abbreviation = 'GB',
  primaryColor = '#21190B',
  secondaryColor = '#C9971F',
  size = 'md',
}: {
  abbreviation?: string;
  primaryColor?: string;
  secondaryColor?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dim = size === 'sm' ? 'w-7 h-7 text-xs' : size === 'lg' ? 'w-11 h-11 text-base' : 'w-9 h-9 text-sm';
  return (
    <div
      className={`inline-flex items-center justify-center rounded-lg font-display font-bold text-[#F7E8B5] tracking-tight shrink-0 ring-1 ring-[#E5BE4E]/35 shadow-sm shadow-amber-900/30 ${dim}`}
      style={{
        background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
      }}
      aria-hidden="true"
    >
      {abbreviation.slice(0, 2).toUpperCase()}
    </div>
  );
}

export function StatCard({
  label,
  value,
  subtext,
  tone = 'default',
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'default' | 'positive' | 'warning' | 'negative';
}) {
  const valTone =
    tone === 'positive'
      ? 'text-[#16805D] dark:text-emerald-400'
      : tone === 'warning'
      ? 'text-[#B7791F] dark:text-amber-400'
      : tone === 'negative'
      ? 'text-[#C43E4B] dark:text-rose-400'
      : 'text-[#1C160C] dark:text-[#F5EFE1]';

  return (
    <div className="bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-xl p-5 card-interactive">
      <p className="text-xs font-medium text-[#6B5F4B] dark:text-[#B0A38A]">{label}</p>
      <p className={`mt-2 text-2xl font-display font-semibold tabular-nums tracking-tight ${valTone}`}>{value}</p>
      {subtext && (
        <p className="mt-1.5 text-xs text-[#6B5F4B] dark:text-[#B0A38A]">{subtext}</p>
      )}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div
      className="modal-backdrop-enter fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#090704]/75 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`modal-panel-enter w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] sm:max-h-[90vh] flex flex-col pb-[env(safe-area-inset-bottom)] sm:pb-0`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab indicator */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600" />
        </div>
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-3.5 sm:py-4 border-b border-[#E6DEC9] dark:border-[#352C1D]">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-display font-semibold text-[#1C160C] dark:text-[#F5EFE1]">{title}</h2>
            {subtitle && <p className="text-xs text-[#6B5F4B] dark:text-[#B0A38A] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 -mr-2 -mt-1 sm:m-0 flex items-center justify-center p-1.5 rounded-lg text-[#6B5F4B] hover:text-[#1C160C] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#201B12] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 sm:p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="text-center py-12 px-6 border border-dashed border-[#E6DEC9] dark:border-[#352C1D] rounded-xl">
      <p className="text-sm font-medium text-[#1C160C] dark:text-[#F5EFE1]">{title}</p>
      <p className="text-xs text-[#6B5F4B] dark:text-[#B0A38A] mt-1 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  if (!iso) return 'Never synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
