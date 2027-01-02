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
        className="drawer-enter w-full max-w-md bg-white dark:bg-[#15120C] border-l border-[#E6DEC9] dark:border-[#352C1D] h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E6DEC9] dark:border-[#352C1D] flex items-center justify-between">
          <div>
            <p className="text-xs font-mono text-[#6B5F4B] dark:text-[#B0A38A]">{transaction.transactionRef}</p>
            <h2 className="text-lg font-display font-semibold text-[#21190B] dark:text-white capitalize">
              {transaction.category.replace('_', ' ')} Record
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction details"
            className="p-1.5 rounded-lg text-[#6B5F4B] hover:bg-slate-100 dark:hover:bg-[#201B12] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm">
          <div className="flex items-center justify-between">
            <StatusBadge status={transaction.status} />
            <span className="text-xs text-[#6B5F4B] dark:text-[#B0A38A]">
              {formatDateTime(transaction.gameTimestamp)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs border-y border-[#E6DEC9] dark:border-[#352C1D] py-4">
            <div>
              <p className="text-[#6B5F4B] dark:text-[#B0A38A]">Sender ({transaction.senderType})</p>
              <p className="mt-1 font-semibold text-[#1C160C] dark:text-white">{transaction.senderName}</p>
              {transaction.senderGameId && (
                <p className="font-mono text-[#6B5F4B] dark:text-[#B0A38A]">ID #{transaction.senderGameId}</p>
              )}
            </div>
            <div>
              <p className="text-[#6B5F4B] dark:text-[#B0A38A]">Receiver ({transaction.receiverType})</p>
              <p className="mt-1 font-semibold text-[#1C160C] dark:text-white">{transaction.receiverName}</p>
              {transaction.receiverGameId && (
                <p className="font-mono text-[#6B5F4B] dark:text-[#B0A38A]">ID #{transaction.receiverGameId}</p>
              )}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[#6B5F4B] dark:text-[#B0A38A] mb-3">
              Quantities Moved
            </h3>
            <div className="space-y-2">
              {resourceEntries.map((key) => {
                const def = RESOURCE_MAP[key];
                const amt = transaction.amounts[key] ?? 0;
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#FAF7F0] dark:bg-[#201B12]"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-[#1C160C] dark:text-white">
                      <ResourceIcon resource={key} className="w-4 h-4 text-[#9A6B0A] dark:text-[#E5BE4E]" />
                      <span>{def.displayName}</span>
                    </span>
                    <span className="font-mono font-semibold text-xs tabular-nums text-[#1C160C] dark:text-white">
                      {key === 'money' ? formatMoney(amt) : `${formatResourceQty(amt)} ${def.unitLabel}`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[#6B5F4B] dark:text-[#B0A38A] mb-2">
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
            <h3 className="text-xs font-semibold text-[#6B5F4B] dark:text-[#B0A38A] mb-1.5">
              Original Game Note (Preserved)
            </h3>
            <p className="p-3 rounded-lg bg-[#FAF7F0] dark:bg-[#0C0A07] border border-[#E6DEC9] dark:border-[#352C1D] text-xs font-mono text-[#1C160C] dark:text-[#F5EFE1]">
              {transaction.originalGameNote || '— No note recorded —'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-[#E6DEC9] dark:border-[#352C1D]">
            <div>
              <span className="text-[#6B5F4B] dark:text-[#B0A38A] block">Game Record ID</span>
              <span className="font-mono text-[#1C160C] dark:text-white">{transaction.gameRecordId || 'Pending / N/A'}</span>
            </div>
            <div>
              <span className="text-[#6B5F4B] dark:text-[#B0A38A] block">Source Feed</span>
              <span className="font-mono text-[#1C160C] dark:text-white">{transaction.sourceFeed}</span>
            </div>
            {transaction.associatedRequestId && (
              <div>
                <span className="text-[#6B5F4B] dark:text-[#B0A38A] block">Transfer Request</span>
                <span className="font-mono text-[#1C160C] dark:text-white">{transaction.associatedRequestId}</span>
              </div>
            )}
            {transaction.policyVersion && (
              <div>
                <span className="text-[#6B5F4B] dark:text-[#B0A38A] block">Tax Policy Version</span>
                <span className="font-mono text-[#1C160C] dark:text-white">v{transaction.policyVersion}</span>
              </div>
            )}
            <div>
              <span className="text-[#6B5F4B] dark:text-[#B0A38A] block">Imported</span>
              <span className="text-[#1C160C] dark:text-white">{formatDateTime(transaction.importedAt)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
