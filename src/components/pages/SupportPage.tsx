import React, { useState } from 'react';
import { LifeBuoy, MessageSquarePlus, Send } from 'lucide-react';
import { hasCapability } from '../../../shared/banking';
import type { SupportTicket, User } from '../../../shared/types';
import type { BootstrapResponse } from '../../types/app';
import { formatDateTime } from '../ui/Primitives';
import { api } from '../../lib/api';

const STATUS_STYLE: Record<SupportTicket['status'], string> = {
  open: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
  in_review: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300',
  resolved: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300',
};

export function SupportPage({
  data,
  user,
  onRefresh,
  notify,
}: {
  data: BootstrapResponse;
  user: User;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const isStaff = hasCapability(data.store, user.role, 'manage_support');
  const tickets = data.store.supportTickets ?? [];

  const [category, setCategory] = useState<SupportTicket['category']>('general');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicket['status']>('all');

  const visibleTickets = tickets.filter((t) => statusFilter === 'all' || t.status === statusFilter);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createSupportTicket({ category, subject, message });
      setSubject('');
      setMessage('');
      await onRefresh();
      notify('success', 'Support request submitted', 'Alliance Leaders and Econs can now review and reply.');
    } catch (err) {
      notify('error', 'Submission failed', err instanceof Error ? err.message : 'Unable to submit ticket');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (ticketId: string) => {
    const draft = (replyDrafts[ticketId] ?? '').trim();
    if (!draft) return;
    try {
      await api.replySupportTicket(ticketId, draft);
      setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
      await onRefresh();
      notify('success', 'Reply sent');
    } catch (err) {
      notify('error', 'Reply failed', err instanceof Error ? err.message : 'Unable to send reply');
    }
  };

  const handleStatusChange = async (ticketId: string, status: SupportTicket['status']) => {
    try {
      await api.updateSupportStatus(ticketId, status);
      await onRefresh();
      notify('success', `Ticket marked ${status.replace('_', ' ')}`);
    } catch (err) {
      notify('error', 'Update failed', err instanceof Error ? err.message : 'Unable to update status');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#21190B] dark:bg-[#9A6B0A] text-white flex items-center justify-center">
            <LifeBuoy className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-2xl font-display font-bold text-[#21190B] dark:text-white">
              {isStaff ? 'Support Inbox' : 'Member Support'}
            </h2>
            <p className="text-xs text-[#6B5F4B] dark:text-[#B0A38A]">
              {isStaff
                ? 'Respond to member questions, balance discrepancies, tax disputes, and grant inquiries.'
                : 'Send a direct request to Main Alliance Leaders & Econs.'}
            </p>
          </div>
        </div>
      </div>

      {/* Create Ticket Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-2xl p-5 sm:p-6 space-y-4 text-xs"
      >
        <h3 className="text-sm font-semibold text-[#21190B] dark:text-white flex items-center gap-2">
          <MessageSquarePlus className="w-4 h-4 text-[#9A6B0A]" />
          <span>Open New Support Request</span>
        </h3>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="sup-cat" className="block font-medium text-[#1C160C] dark:text-white mb-1">Category</label>
            <select
              id="sup-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as SupportTicket['category'])}
              className="w-full px-3 py-2 rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
            >
              <option value="general">General Question</option>
              <option value="withdrawal">Withdrawal Issue</option>
              <option value="tax">Tax Question / Rebate</option>
              <option value="discrepancy">Balance Discrepancy</option>
              <option value="grant">Grant / Loan Inquiry</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="sup-subj" className="block font-medium text-[#1C160C] dark:text-white mb-1">Subject</label>
            <input
              id="sup-subj"
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of your request"
              className="w-full px-3 py-2 rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
            />
          </div>
        </div>
        <div>
          <label htmlFor="sup-msg" className="block font-medium text-[#1C160C] dark:text-white mb-1">Details</label>
          <textarea
            id="sup-msg"
            rows={3}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Include any relevant transaction IDs, bankrec references, or amounts."
            className="w-full px-3 py-2 rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 font-semibold text-white bg-[#9A6B0A] hover:bg-[#7E5606] disabled:opacity-60 rounded-lg cursor-pointer"
          >
            {submitting ? 'Submitting...' : 'Submit Support Request'}
          </button>
        </div>
      </form>

      {/* Filter */}
      <div className="flex flex-wrap gap-1.5">
        {(['all', 'open', 'in_review', 'resolved'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize cursor-pointer ${
              statusFilter === st
                ? 'bg-[#21190B] text-white dark:bg-[#9A6B0A]'
                : 'bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] text-[#6B5F4B]'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

      {/* Tickets List */}
      <div className="space-y-4">
        {visibleTickets.length === 0 ? (
          <div className="bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-2xl p-8 text-center text-xs text-[#6B5F4B]">
            No support tickets match this filter.
          </div>
        ) : (
          visibleTickets.map((t) => (
            <div
              key={t.id}
              className="bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-2xl p-5 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#21190B] dark:text-white">{t.ticketRef}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${STATUS_STYLE[t.status]}`}>
                      {t.status.replace('_', ' ')}
                    </span>
                    <span className="text-[#6B5F4B] capitalize">{t.category}</span>
                  </div>
                  <h4 className="text-sm font-semibold text-[#1C160C] dark:text-white mt-1">{t.subject}</h4>
                  <p className="text-[#6B5F4B] mt-0.5">
                    {t.nationName} {t.gameNationId ? `(#${t.gameNationId})` : ''} · {formatDateTime(t.createdAt)}
                  </p>
                </div>

                {isStaff && (
                  <select
                    aria-label={`Status for ${t.ticketRef}`}
                    value={t.status}
                    onChange={(e) => handleStatusChange(t.id, e.target.value as SupportTicket['status'])}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
                  >
                    <option value="open">Open</option>
                    <option value="in_review">In Review</option>
                    <option value="resolved">Resolved</option>
                  </select>
                )}
              </div>

              <p className="text-[#1C160C] dark:text-[#F5EFE1] whitespace-pre-wrap leading-relaxed bg-[#FAF7F0] dark:bg-[#201B12] rounded-xl p-3.5">
                {t.message}
              </p>

              {t.replies.length > 0 && (
                <div className="space-y-2 pl-3 border-l-2 border-[#9A6B0A]/40">
                  {t.replies.map((r) => (
                    <div key={r.id} className="space-y-0.5">
                      <p className="text-[11px] font-semibold text-[#1C160C] dark:text-white">
                        {r.authorName}{' '}
                        <span className="font-normal text-[#6B5F4B] capitalize">
                          ({r.authorRole.replace('_', ' ')}) · {formatDateTime(r.createdAt)}
                        </span>
                      </p>
                      <p className="text-[#6B5F4B] dark:text-[#B0A38A] whitespace-pre-wrap">{r.message}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={replyDrafts[t.id] ?? ''}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                  placeholder="Write a reply..."
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => handleReply(t.id)}
                  className="inline-flex items-center gap-1 px-3.5 py-2 font-semibold text-white bg-[#21190B] dark:bg-[#9A6B0A] rounded-lg cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Reply</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
