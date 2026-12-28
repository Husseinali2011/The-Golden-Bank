import React from 'react';
import { X } from 'lucide-react';
import { ALL_RESOURCE_KEYS, RESOURCE_MAP, formatMoney, formatResourceQty } from '../../shared/resources';
import type { BankTransaction, TagDefinition } from '../../shared/types';
import { ResourceIcon, StatusBadge, TagPill, formatDateTime } from './ui/Primitives';

export function TransactionDrawer({
  transaction,
  tagDefs,
  onClose,
  onTagClick,
}: {
  transaction: BankTransaction | null;
  tagDefs: TagDefinition[];
  onClose: () => void;
  onTagClick?: (tag: string) => void;
}) {
  if (!transaction) return null;

  const resourceEntries = ALL_RESOURCE_KEYS.filter(
    (k) => Math.abs(transaction.amounts[k] ?? 0) > 0
  );

  return (
    <div
      className="modal-backdrop-enter fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Transaction details ${transaction.transactionRef}`}
    >
      <div
        className="drawer-enter w-full max-w-md bg-white dark:bg-[#132235] border-l border-[#E2E8F0] dark:border-[#293C51] h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-[#293C51] flex items-center justify-between">
          <div>
            <p className="text-xs font-mono text-[#66788A] dark:text-[#9AABBE]">{transaction.transactionRef}</p>
            <h2 className="text-lg font-display font-semibold text-[#10243A] dark:text-white capitalize">
              {transaction.category.replace('_', ' ')} Record
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction details"
            className="p-1.5 rounded-lg text-[#66788A] hover:bg-slate-100 dark:hover:bg-[#1A2C41] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm">
          <div className="flex items-center justify-between">
            <StatusBadge status={transaction.status} />
            <span className="text-xs text-[#66788A] dark:text-[#9AABBE]">
              {formatDateTime(transaction.gameTimestamp)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs border-y border-[#E2E8F0] dark:border-[#293C51] py-4">
            <div>
              <p className="text-[#66788A] dark:text-[#9AABBE]">Sender ({transaction.senderType})</p>
              <p className="mt-1 font-semibold text-[#172B40] dark:text-white">{transaction.senderName}</p>
              {transaction.senderGameId && (
                <p className="font-mono text-[#66788A] dark:text-[#9AABBE]">ID #{transaction.senderGameId}</p>
              )}
            </div>
            <div>
              <p className="text-[#66788A] dark:text-[#9AABBE]">Receiver ({transaction.receiverType})</p>
              <p className="mt-1 font-semibold text-[#172B40] dark:text-white">{transaction.receiverName}</p>
              {transaction.receiverGameId && (
                <p className="font-mono text-[#66788A] dark:text-[#9AABBE]">ID #{transaction.receiverGameId}</p>
              )}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[#66788A] dark:text-[#9AABBE] mb-3">
              Quantities Moved
            </h3>
            <div className="space-y-2">
              {resourceEntries.map((key) => {
                const def = RESOURCE_MAP[key];
                const amt = transaction.amounts[key] ?? 0;
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#F5F7FB] dark:bg-[#1A2C41]"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-[#172B40] dark:text-white">
                      <ResourceIcon resource={key} className="w-4 h-4 text-[#087F5B] dark:text-emerald-400" />
                      <span>{def.displayName}</span>
                    </span>
                    <span className="font-mono font-semibold text-xs tabular-nums text-[#172B40] dark:text-white">
                      {key === 'money' ? formatMoney(amt) : `${formatResourceQty(amt)} ${def.unitLabel}`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[#66788A] dark:text-[#9AABBE] mb-2">
              Automatic &amp; Custom Hashtags
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {transaction.autoTags.map((t) => (
                <TagPill key={t} tag={t} tagDefs={tagDefs} onClick={onTagClick} />
              ))}
              {transaction.customTags.map((t) => (
                <TagPill key={`c-${t}`} tag={t} tagDefs={tagDefs} onClick={onTagClick} />
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[#66788A] dark:text-[#9AABBE] mb-1.5">
              Original Game Note (Preserved)
            </h3>
            <p className="p-3 rounded-lg bg-[#F5F7FB] dark:bg-[#0B1420] border border-[#E2E8F0] dark:border-[#293C51] text-xs font-mono text-[#172B40] dark:text-[#E8EFF7]">
              {transaction.originalGameNote || '— No note recorded —'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-[#E2E8F0] dark:border-[#293C51]">
            <div>
              <span className="text-[#66788A] dark:text-[#9AABBE] block">Game Record ID</span>
              <span className="font-mono text-[#172B40] dark:text-white">{transaction.gameRecordId || 'Pending / N/A'}</span>
            </div>
            <div>
              <span className="text-[#66788A] dark:text-[#9AABBE] block">Source Feed</span>
              <span className="font-mono text-[#172B40] dark:text-white">{transaction.sourceFeed}</span>
            </div>
            {transaction.associatedRequestId && (
              <div>
                <span className="text-[#66788A] dark:text-[#9AABBE] block">Transfer Request</span>
                <span className="font-mono text-[#172B40] dark:text-white">{transaction.associatedRequestId}</span>
              </div>
            )}
            {transaction.policyVersion && (
              <div>
                <span className="text-[#66788A] dark:text-[#9AABBE] block">Tax Policy Version</span>
                <span className="font-mono text-[#172B40] dark:text-white">v{transaction.policyVersion}</span>
              </div>
            )}
            <div>
              <span className="text-[#66788A] dark:text-[#9AABBE] block">Imported</span>
              <span className="text-[#172B40] dark:text-white">{formatDateTime(transaction.importedAt)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
