import React, { useEffect, useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import type { DiscordButton, DiscordResponse, BootstrapResponse } from '../../types/app';
import type { User } from '../../../shared/types';
import { api } from '../../lib/api';

const EMBED_BORDER: Record<DiscordResponse['color'], string> = {
  navy: '#21190B',
  emerald: '#9A6B0A',
  blue: '#2563EB',
  amber: '#D97706',
  red: '#C43E4B',
  slate: '#64748B',
};

const QUICK_COMMANDS = [
  '/balance',
  '/deposits',
  '/taxes',
  '/transfer recipient:<nation-id> recipient-type:nation cash:4000000 gasoline:300 reason:Approved withdrawal',
  '/requests',
  '/bank',
  '/tags',
  '/status',
  '/sync',
  '/help',
];

export function DiscordIntegrationPage({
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
  const { store, derived } = data;
  const [commandInput, setCommandInput] = useState('/balance');
  const [feed, setFeed] = useState<DiscordResponse[]>([
    {
      ephemeral: true,
      color: 'amber',
      title: 'The Golden Bank Bot Ready',
      description:
        'Execute any of the 19 slash commands below. Commands call the exact same backend banking service and ledger as the website.',
      fields: [
        { name: 'Connected Guild', value: store.branding.discordGuildName, inline: true },
        { name: 'Active Identity', value: `${user.displayName} (${user.role.replace('_', ' ')})`, inline: true },
      ],
      footer: `${store.branding.bankName} · Shared Service Console`,
      timestamp: new Date().toISOString(),
      command: '/status',
    },
  ]);
  const [busy, setBusy] = useState(false);
  const [channels, setChannels] = useState(store.discordConfig.channels);
  const [handledButtons, setHandledButtons] = useState<Record<string, string>>({});

  useEffect(() => {
    setChannels(store.discordConfig.channels);
  }, [store.discordConfig.channels]);

  const runCmd = async (cmdStr: string) => {
    const text = cmdStr.trim();
    if (!text) return;
    setBusy(true);
    try {
      const { response } = await api.runDiscordCommand(user.id, text);
      setFeed((prev) => [response, ...prev].slice(0, 12));
      if (text.startsWith('/sync') || text.startsWith('/approve') || text.startsWith('/reject') || text.startsWith('/withdraw') || text.startsWith('/link')) {
        await onRefresh();
      }
    } catch (err) {
      notify('error', 'Command error', err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const handleButtonClick = async (msgKey: string, btn: DiscordButton) => {
    setBusy(true);
    try {
      const { response } = await api.clickDiscordButton(user.id, btn.customId, btn.payload);
      setFeed((prev) => [response, ...prev].slice(0, 12));
      setHandledButtons((prev) => ({
        ...prev,
        [msgKey]: btn.customId === 'confirm_transfer' ? 'Confirmed' : 'Cancelled',
      }));
      await onRefresh();
      if (btn.customId === 'confirm_transfer') {
        notify('success', 'Discord transfer created', 'Now visible in the website Transfer Queue.');
      }
    } catch (err) {
      notify('error', 'Interaction failed', err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const saveChannels = async () => {
    try {
      await api.updateDiscordConfig(user.id, { channels });
      await onRefresh();
      notify('success', 'Discord channels saved');
    } catch (err) {
      notify('error', 'Unable to save', err instanceof Error ? err.message : 'Admin permission required');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#21190B] dark:text-white">Discord Bot &amp; Integration</h2>
          <p className="text-xs text-[#6B5F4B] dark:text-[#B0A38A]">
            Interactive bot console wired to the shared banking engine · Live Discord gateway:{' '}
            {derived.discordConfigured ? 'Token configured' : 'Token unset (add DISCORD_BOT_TOKEN for live server)'}
          </p>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Interactive Console */}
        <div className="lg:col-span-8 bg-[#1E242E] text-slate-100 border border-[#2F3744] rounded-2xl overflow-hidden shadow-lg">
          <div className="px-5 py-3 bg-[#151A22] border-b border-[#2F3744] flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono text-slate-400">#</span>
              <span className="font-semibold text-white">the-golden-bank-bot</span>
              <span className="text-slate-400">· {store.branding.discordGuildName}</span>
            </div>
            <span className="text-[11px] font-mono text-emerald-400">@{user.discordUsername}</span>
          </div>

          <div className="p-4 border-b border-[#2F3744] space-y-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runCmd(commandInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="/transfer recipient:<nation-id> recipient-type:nation cash:5000000 reason:Withdrawal"
                aria-label="Discord slash command"
                className="flex-1 px-3.5 py-2 text-xs font-mono rounded-lg bg-[#11151C] border border-[#323B49] text-white focus:outline-none focus:ring-2 focus:ring-[#9A6B0A]"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#9A6B0A] hover:bg-[#7E5606] rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Run</span>
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_COMMANDS.map((qc) => (
                <button
                  key={qc}
                  type="button"
                  onClick={() => {
                    setCommandInput(qc);
                    runCmd(qc);
                  }}
                  className="px-2 py-1 text-[10px] font-mono bg-[#2A313D] hover:bg-[#384152] text-slate-200 rounded-md cursor-pointer"
                >
                  {qc.split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          {/* Embed Feed */}
          <div className="p-5 space-y-4 max-h-[540px] overflow-y-auto">
            {feed.map((msg, i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="font-semibold text-white">{store.discordConfig.botDisplayName}</span>
                  <span>used</span>
                  <code className="text-emerald-300">{msg.command}</code>
                  {msg.ephemeral && <span className="text-slate-500">· Only you can see this</span>}
                </div>

                <div
                  className="rounded-lg bg-[#262D38] p-4 max-w-xl"
                  style={{ borderLeft: `4px solid ${EMBED_BORDER[msg.color]}` }}
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {store.branding.bankName}
                  </p>
                  <h4 className="text-sm font-semibold text-white mt-0.5">{msg.title}</h4>
                  {msg.description && (
                    <p className="text-xs text-slate-300 mt-1.5 leading-relaxed whitespace-pre-line">
                      {msg.description}
                    </p>
                  )}
                  {msg.fields.length > 0 && (
                    <div className="grid sm:grid-cols-3 gap-3 mt-3">
                      {msg.fields.map((f, fi) => (
                        <div key={fi} className={f.inline ? '' : 'sm:col-span-3'}>
                          <p className="text-[10px] font-semibold text-slate-400">{f.name}</p>
                          <p className="text-xs text-slate-100 mt-0.5 whitespace-pre-line font-mono">
                            {f.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[10px] text-slate-500 mt-3">
                    {msg.footer} · {new Date(msg.timestamp).toLocaleTimeString()}
                  </p>
                </div>

                {msg.buttons && msg.buttons.length > 0 && (() => {
                  const msgKey = `${msg.timestamp}-${msg.command}`;
                  const resolvedLabel = handledButtons[msgKey];
                  if (resolvedLabel) {
                    return (
                      <p className="text-[11px] font-medium text-emerald-400 pt-1">
                        {resolvedLabel === 'Confirmed' ? '✓ Action confirmed — request sent to queue.' : 'Preview cancelled.'}
                      </p>
                    );
                  }
                  return (
                    <div className="flex gap-2 pt-1">
                      {msg.buttons.map((b) => (
                        <button
                          key={b.customId}
                          type="button"
                          disabled={busy}
                          onClick={() => handleButtonClick(msgKey, b)}
                          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50 ${
                            b.style === 'success'
                              ? 'bg-[#9A6B0A] hover:bg-[#7E5606] text-white'
                              : b.style === 'danger'
                              ? 'bg-[#C43E4B] text-white'
                              : 'bg-[#475569] hover:bg-[#64748B] text-white'
                          }`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            ))}
          </div>
        </div>

        {/* Channel config + Command index */}
        <div className="lg:col-span-4 space-y-5">
          <div className="bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-2xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-[#21190B] dark:text-white">Notification Channels</h3>
            {Object.entries(channels).map(([key, val]) => (
              <div key={key}>
                <label className="block text-[#6B5F4B] capitalize mb-1">{key.replace(/([A-Z])/g, ' $1')}</label>
                <input
                  type="text"
                  value={val}
                  onChange={(e) => setChannels({ ...channels, [key]: e.target.value })}
                  className="w-full px-3 py-1.5 font-mono rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
                />
              </div>
            ))}
            <button
              type="button"
              onClick={saveChannels}
              className="w-full mt-2 py-2 font-semibold text-white bg-[#21190B] dark:bg-[#9A6B0A] rounded-lg cursor-pointer"
            >
              Save Channel Routing
            </button>
          </div>

          <div className="bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-2xl p-5 text-xs">
            <h3 className="text-sm font-semibold text-[#21190B] dark:text-white mb-3">
              Slash Commands ({derived.discordCommands.length})
            </h3>
            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {derived.discordCommands.map((cmd) => (
                <div key={cmd.name} className="pb-2 border-b border-[#E6DEC9] dark:border-[#352C1D] last:border-0">
                  <p className="font-mono font-semibold text-[#9A6B0A] dark:text-[#E5BE4E]">/{cmd.name}</p>
                  <p className="text-[#6B5F4B] dark:text-[#B0A38A] mt-0.5">{cmd.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
