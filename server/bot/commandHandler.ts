import {
  ALL_RESOURCE_KEYS,
  RESOURCE_MAP,
  formatMoney,
  formatResourceQty,
  resolveResourceAlias,
  summarizeResources,
} from '../../shared/resources';
import {
  computeAllianceTotals,
  computeReconciliationRows,
  getMemberAccount,
  hasCapability,
  sumAmountsList,
} from '../../shared/banking';
import {
  AdminConfigService,
  BankAccountService,
  BankingError,
  GameSyncService,
  TransferService,
  getStore,
} from '../services/bankingService';
import { getPnwIntegrationStatus } from '../pnw/client';
import type { ResourceAmounts } from '../../shared/types';

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordButton {
  customId: string;
  label: string;
  style: 'primary' | 'secondary' | 'success' | 'danger';
  payload?: Record<string, unknown>;
}

export interface DiscordResponse {
  ephemeral: boolean;
  color: 'navy' | 'emerald' | 'blue' | 'amber' | 'red' | 'slate';
  title: string;
  description?: string;
  fields: DiscordEmbedField[];
  footer: string;
  timestamp: string;
  buttons?: DiscordButton[];
  command: string;
}

export const DISCORD_COMMAND_DOCS: Array<{
  name: string;
  category: 'Member' | 'Transfers' | 'Staff' | 'System';
  usage: string;
  description: string;
  ephemeralDefault: boolean;
}> = [
  { name: 'balance', category: 'Member', usage: '/balance [nation]', description: 'Shows cash, resource balances, and reserved amounts.', ephemeralDefault: true },
  { name: 'deposit', category: 'Member', usage: '/deposit [nation] [limit]', description: 'Shows deposit instructions and recent deposit records.', ephemeralDefault: true },
  { name: 'deposits', category: 'Member', usage: '/deposits [nation] [resource] [days]', description: 'Displays deposit history tagged #deposits.', ephemeralDefault: true },
  { name: 'taxes', category: 'Member', usage: '/taxes [nation] [period] [resource]', description: 'Shows tax records and totals tagged #taxes.', ephemeralDefault: true },
  { name: 'resources', category: 'Member', usage: '/resources [resource] [nation]', description: 'Displays resource inventory quantities.', ephemeralDefault: true },
  { name: 'transactions', category: 'Member', usage: '/transactions [tag] [resource] [nation]', description: 'Lists recent transactions with automatic hashtags.', ephemeralDefault: true },
  { name: 'nation', category: 'Member', usage: '/nation [nation-id]', description: 'Shows linked nation profile and bracket.', ephemeralDefault: true },
  { name: 'link', category: 'Member', usage: '/link <nation-id>', description: 'Starts nation ownership verification.', ephemeralDefault: true },
  { name: 'withdraw', category: 'Transfers', usage: '/withdraw [cash] [resource] [amount] [reason]', description: 'Creates a withdrawal request in the website queue.', ephemeralDefault: true },
  { name: 'transfer', category: 'Transfers', usage: '/transfer recipient:<id> recipient-type:<nation|alliance> [cash] [gasoline] [food] reason:<text>', description: 'Prepares a transfer preview with Confirm / Cancel buttons.', ephemeralDefault: true },
  { name: 'requests', category: 'Transfers', usage: '/requests', description: 'Shows personal withdrawal requests or staff review queue.', ephemeralDefault: true },
  { name: 'approve', category: 'Staff', usage: '/approve request-id:<REQ-XXXX>', description: 'Approves a pending transfer request.', ephemeralDefault: false },
  { name: 'reject', category: 'Staff', usage: '/reject request-id:<REQ-XXXX> reason:<text>', description: 'Rejects a pending request and releases reservation.', ephemeralDefault: false },
  { name: 'bank', category: 'Staff', usage: '/bank', description: 'Alliance bank overview: holdings, obligations, treasury, reconciliation.', ephemeralDefault: true },
  { name: 'report', category: 'Staff', usage: '/report [period] [category]', description: 'Generates a summary report for permitted roles.', ephemeralDefault: true },
  { name: 'sync', category: 'Staff', usage: '/sync [bankrecs|taxrecs|all]', description: 'Requests a game synchronization job.', ephemeralDefault: false },
  { name: 'tags', category: 'System', usage: '/tags', description: 'Lists active automatic and custom hashtags.', ephemeralDefault: true },
  { name: 'status', category: 'System', usage: '/status', description: 'Shows website, bot, and game sync status.', ephemeralDefault: true },
  { name: 'help', category: 'System', usage: '/help', description: 'Displays this categorized command guide.', ephemeralDefault: true },
];

function parseSlashCommand(rawInput: string): { cmd: string; args: Record<string, string> } {
  const trimmed = rawInput.trim().replace(/^\/+/, '');
  const firstSpace = trimmed.indexOf(' ');
  const cmd = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toLowerCase();
  const rest = firstSpace === -1 ? '' : trimmed.slice(firstSpace + 1);

  const args: Record<string, string> = {};
  // Parse key:value pairs where values can run until the next key: token
  const regex = /([a-zA-Z0-9_-]+):("([^"]+)"|[^\s]+(?:\s+(?![a-zA-Z0-9_-]+:)[^\s]+)*)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rest)) !== null) {
    args[match[1].toLowerCase()] = (match[3] ?? match[2]).trim();
  }

  // Allow bare single argument for /approve REQ-1001 or /link 104821
  if (Object.keys(args).length === 0 && rest.trim()) {
    args._raw = rest.trim();
  }

  return { cmd, args };
}

function makeBase(command: string, title: string, color: DiscordResponse['color'], ephemeral = true): DiscordResponse {
  const store = getStore();
  return {
    ephemeral,
    color,
    title,
    fields: [],
    footer: `${store.branding.bankName} · ${store.branding.allianceName}`,
    timestamp: new Date().toISOString(),
    command,
  };
}

export async function executeDiscordCommand(rawInput: string, actorUserId: string): Promise<DiscordResponse> {
  const store = getStore();
  const user = store.users.find((u) => u.id === actorUserId) ?? store.users[0];
  const { cmd, args } = parseSlashCommand(rawInput);

  if (store.discordConfig.commandsEnabled[cmd] === false) {
    const res = makeBase(`/${cmd}`, 'Command Disabled', 'amber', true);
    res.description = `/${cmd} is currently disabled by alliance administrators.`;
    return res;
  }

  try {
    switch (cmd) {
      case 'help': {
        const res = makeBase('/help', 'The Golden Bank Command Guide', 'amber', true);
        res.description = 'Commands call the same banking service and ledger as the web platform.';
        const groups = ['Member', 'Transfers', 'Staff', 'System'] as const;
        for (const g of groups) {
          const list = DISCORD_COMMAND_DOCS.filter((d) => d.category === g)
            .map((d) => `\`/${d.name}\` — ${d.description}`)
            .join('\n');
          res.fields.push({ name: `${g} Commands`, value: list, inline: false });
        }
        return res;
      }

      case 'balance': {
        const canInspect = hasCapability(store, user.role, 'view_member_accounts');
        const requestedNation = args.nation || args._raw;
        const targetNation = requestedNation && canInspect
          ? store.nations.find((n) => String(n.gameNationId) === requestedNation || n.name.toLowerCase().includes(requestedNation.toLowerCase()))
          : store.nations.find((n) => n.id === user.nationId);

        if (!targetNation) {
          const res = makeBase('/balance', 'Nation Not Linked', 'amber', true);
          res.description = 'Use `/link nation-id:<id>` or sign in on the website to connect your Politics & War nation.';
          return res;
        }
        const info = BankAccountService.getMemberBalancesByNation(targetNation.id);
        if (!info) throw new BankingError('Account not found');

        const res = makeBase('/balance', `Account Overview — ${targetNation.name}`, 'blue', true);
        res.description = `Account \`${info.account.accountCode}\` · Private response`;
        res.fields.push(
          { name: 'Available Cash', value: formatMoney(info.balances.available.money), inline: true },
          { name: 'Reserved Cash', value: formatMoney(info.balances.reserved.money), inline: true },
          { name: 'Total Cash', value: formatMoney(info.balances.total.money), inline: true },
          { name: 'Gasoline', value: `${formatResourceQty(info.balances.available.gasoline)} (${formatResourceQty(info.balances.reserved.gasoline)} res.)`, inline: true },
          { name: 'Food', value: formatResourceQty(info.balances.available.food), inline: true },
          { name: 'Steel', value: formatResourceQty(info.balances.available.steel), inline: true },
          { name: 'Aluminum', value: formatResourceQty(info.balances.available.aluminum), inline: true },
          { name: 'Munitions', value: formatResourceQty(info.balances.available.munitions), inline: true },
          { name: 'Uranium', value: formatResourceQty(info.balances.available.uranium), inline: true }
        );
        return res;
      }

      case 'deposit':
      case 'deposits': {
        const canInspect = hasCapability(store, user.role, 'view_member_accounts');
        const filterNation = args.nation;
        const limit = Math.min(10, Math.max(1, Number(args.limit) || 5));
        const resKey = args.resource ? resolveResourceAlias(args.resource) : null;

        let deposits = store.transactions.filter((t) => t.category === 'deposit');
        if (filterNation && canInspect) {
          deposits = deposits.filter((t) => String(t.senderGameId) === filterNation || t.senderName.toLowerCase().includes(filterNation.toLowerCase()));
        } else if (!canInspect) {
          deposits = deposits.filter((t) => t.senderId === user.nationId);
        }
        if (resKey) {
          deposits = deposits.filter((t) => (t.amounts[resKey] ?? 0) > 0);
        }

        const res = makeBase(`/${cmd}`, cmd === 'deposit' ? 'Deposit Instructions & Recent Records' : 'Deposit History', 'emerald', true);
        if (cmd === 'deposit') {
          res.description = `Real deposits must be sent to **${store.alliance.name} (#${store.alliance.gameAllianceId})** inside Politics & War. Running this command never credits funds locally.`;
        }
        const slice = deposits.slice(0, limit);
        if (slice.length === 0) {
          res.fields.push({ name: 'Records', value: 'No matching deposit records found.' });
        } else {
          for (const d of slice) {
            const cash = d.amounts.money ? formatMoney(d.amounts.money) : '—';
            const rSum = summarizeResources(d.amounts);
            res.fields.push({
              name: `${d.transactionRef} · ${d.senderName}`,
              value: `Cash: **${cash}** · Resources: ${rSum}\nTags: ${d.autoTags.map((t) => `\`#${t}\``).join(' ')}`,
              inline: false,
            });
          }
        }
        return res;
      }

      case 'taxes': {
        const canInspect = hasCapability(store, user.role, 'view_alliance_bank');
        let recs = store.taxRecords;
        if (args.nation && canInspect) {
          recs = recs.filter((r) => String(r.gameNationId) === args.nation || r.nationName.toLowerCase().includes(args.nation.toLowerCase()));
        } else if (!canInspect) {
          recs = recs.filter((r) => r.nationId === user.nationId);
        }
        const sum = sumAmountsList(recs.map((r) => r.amounts));
        const res = makeBase('/taxes', canInspect ? 'Alliance Tax Summary' : 'Personal Tax Records', 'blue', true);
        const activePolicy = store.taxPolicies[store.taxPolicies.length - 1];
        res.description = activePolicy
          ? `Active policy: **${activePolicy.name}**`
          : 'No tax allocation policy configured yet.';
        res.fields.push(
          { name: 'Cash Collected', value: formatMoney(sum.money), inline: true },
          { name: 'Food', value: formatResourceQty(sum.food), inline: true },
          { name: 'Gasoline', value: formatResourceQty(sum.gasoline), inline: true },
          { name: 'Records Matched', value: String(recs.length), inline: true },
          {
            name: 'Recent Entries',
            value: recs.slice(0, 4).map((r) => `• ${r.nationName}: ${formatMoney(r.amounts.money ?? 0)} · \`#taxes\``).join('\n') || 'None',
            inline: false,
          }
        );
        return res;
      }

      case 'resources': {
        const targetNation = user.nationId ? store.nations.find((n) => n.id === user.nationId) : null;
        if (!targetNation) throw new BankingError('Link a nation first to view resources.');
        const info = BankAccountService.getMemberBalancesByNation(targetNation.id);
        if (!info) throw new BankingError('Member account not found.');
        const resKey = args.resource ? resolveResourceAlias(args.resource) : null;
        const res = makeBase('/resources', `Resource Holdings — ${targetNation.name}`, 'blue', true);
        const list = resKey ? [resKey] : ALL_RESOURCE_KEYS.filter((k) => k !== 'money');
        for (const k of list) {
          const def = RESOURCE_MAP[k];
          res.fields.push({
            name: def.displayName,
            value: `${formatResourceQty(info.balances.available[k])} ${def.unitLabel}`,
            inline: true,
          });
        }
        return res;
      }

      case 'transactions': {
        const canViewAll = hasCapability(store, user.role, 'view_alliance_bank');
        const tagFilter = args.tag?.replace(/^#+/, '').toLowerCase();
        let txs = store.transactions;
        if (!canViewAll) {
          txs = txs.filter((t) => t.senderId === user.nationId || t.receiverId === user.nationId);
        }
        if (tagFilter) {
          txs = txs.filter((t) => t.autoTags.includes(tagFilter) || t.customTags.includes(tagFilter));
        }
        const res = makeBase('/transactions', 'Recent Transactions', 'blue', true);
        const items = txs.slice(0, 6);
        res.description = items.length ? `Showing ${items.length} of ${txs.length} matching records.` : 'No transactions matched that filter.';
        for (const t of items) {
          res.fields.push({
            name: `${t.transactionRef} · ${t.category.toUpperCase()} (${t.status})`,
            value: `${t.senderName} → ${t.receiverName} | ${t.amounts.money ? formatMoney(t.amounts.money) : ''} ${summarizeResources(t.amounts)}\n${[...t.autoTags, ...t.customTags].map((x) => `\`#${x}\``).join(' ')}`,
            inline: false,
          });
        }
        return res;
      }

      case 'transfer': {
        if (!hasCapability(store, user.role, 'prepare_transfer')) {
          throw new BankingError('Only authorized bankers or administrators can run /transfer. Members can use /withdraw.');
        }
        const recipientIdNum = Number(args.recipient || 0);
        const recipientType = (args['recipient-type'] === 'alliance' ? 'alliance' : 'nation') as 'nation' | 'alliance';
        const reason = args.reason;
        if (!recipientIdNum || !reason) {
          const res = makeBase('/transfer', 'Invalid Transfer Syntax', 'amber', true);
          res.description = 'Example: `/transfer recipient:104821 recipient-type:nation cash:12000000 gasoline:1500 reason:Approved withdrawal`';
          return res;
        }

        const recipient = recipientType === 'nation'
          ? store.nations.find((n) => n.gameNationId === recipientIdNum)
          : store.externalAlliances.find((a) => a.gameAllianceId === recipientIdNum);
        if (!recipient) throw new BankingError(`Recipient ${recipientType} #${recipientIdNum} not found.`);

        const amounts: ResourceAmounts = {};
        for (const [k, v] of Object.entries(args)) {
          const mapped = resolveResourceAlias(k);
          if (!mapped) continue;
          const num = Number(v.replace(/[$,]/g, ''));
          if (!Number.isNaN(num) && num > 0) amounts[mapped] = num;
        }

        if (Object.keys(amounts).length === 0) {
          throw new BankingError('Provide at least one positive cash or resource amount.');
        }

        const transferType = recipientType === 'alliance'
          ? 'alliance_transfer'
          : (args.tag?.includes('grant') ? 'grant_payment' : 'member_withdrawal');

        const tagPreview = [
          recipientType === 'alliance' ? '#alliance-transfer' : '#transfers',
          transferType === 'member_withdrawal' ? '#withdrawals' : transferType === 'grant_payment' ? '#grants' : '#transfers',
          ...Object.keys(amounts).map((k) => `#${k === 'money' ? 'cash' : k}`),
        ];

        const res = makeBase('/transfer', 'Transfer Review', 'amber', true);
        res.description = 'Confirm below to create a live request in the shared transfer queue. Funds are only marked completed after game confirmation.';
        res.fields.push(
          { name: 'Recipient', value: `${recipient.name} (#${recipientIdNum})`, inline: true },
          { name: 'Type', value: transferType.replace('_', ' '), inline: true },
          { name: 'Cash', value: amounts.money ? formatMoney(amounts.money) : '$0.00', inline: true },
          { name: 'Resources', value: summarizeResources(amounts, 8), inline: false },
          { name: 'Reason', value: reason, inline: false },
          { name: 'Tags', value: Array.from(new Set(tagPreview)).map((t) => `\`${t}\``).join(' '), inline: false },
          { name: 'Status', value: 'Awaiting confirmation', inline: true }
        );
        res.buttons = [
          {
            customId: `confirm_transfer`,
            label: 'Confirm',
            style: 'success',
            payload: {
              transferType,
              recipientType,
              recipientGameId: recipientIdNum,
              amounts,
              reason,
              fundingSource: recipientType === 'nation' && transferType === 'member_withdrawal' ? 'member' : 'treasury',
              idempotencyKey: `discord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            },
          },
          { customId: 'cancel_preview', label: 'Cancel', style: 'secondary' },
        ];
        return res;
      }

      case 'withdraw': {
        if (!user.nationId) throw new BankingError('Link your nation before requesting a withdrawal.');
        const nation = store.nations.find((n) => n.id === user.nationId);
        if (!nation) throw new BankingError('Linked nation not found.');
        const amounts: ResourceAmounts = {};
        if (args.cash) amounts.money = Number(args.cash.replace(/[$,]/g, ''));
        if (args.resource && args.amount) {
          const mapped = resolveResourceAlias(args.resource);
          if (!mapped) throw new BankingError(`Unknown resource alias: ${args.resource}`);
          amounts[mapped] = Number(args.amount.replace(/,/g, ''));
        }
        const req = TransferService.createRequest({
          actorId: user.id,
          transferType: 'member_withdrawal',
          recipientType: 'nation',
          recipientGameId: nation.gameNationId,
          amounts,
          reason: args.reason || 'Discord withdrawal request',
          fundingSource: 'member',
          sourceChannel: 'discord',
        });
        const res = makeBase('/withdraw', `Withdrawal Request Created — ${req.requestRef}`, 'amber', true);
        res.description = 'This request now appears in the website Transfer Queue and reserves the requested funds.';
        res.fields.push(
          { name: 'Cash', value: formatMoney(req.amounts.money ?? 0), inline: true },
          { name: 'Resources', value: summarizeResources(req.amounts), inline: true },
          { name: 'Status', value: req.status.replace('_', ' '), inline: true }
        );
        return res;
      }

      case 'requests': {
        const isStaff = hasCapability(store, user.role, 'approve_transfer_standard');
        const list = isStaff
          ? store.transferRequests.filter((r) => ['pending_approval', 'approved', 'needs_review'].includes(r.status))
          : store.transferRequests.filter((r) => r.requesterId === user.id);
        const res = makeBase('/requests', isStaff ? 'Staff Review Queue' : 'My Requests', 'blue', true);
        if (list.length === 0) {
          res.description = 'No active requests found.';
        } else {
          for (const r of list.slice(0, 6)) {
            res.fields.push({
              name: `${r.requestRef} · ${r.recipientName} (${r.status.replace('_', ' ')})`,
              value: `${r.amounts.money ? formatMoney(r.amounts.money) : ''} ${summarizeResources(r.amounts)} · ${r.approvals.length}/${r.requiredApprovals} approvals`,
              inline: false,
            });
          }
        }
        return res;
      }

      case 'approve': {
        const ref = args['request-id'] || args.id || args._raw;
        if (!ref) throw new BankingError('Usage: `/approve request-id:REQ-1001`');
        const req = TransferService.approveRequest(user.id, ref, 'Approved via Discord slash command');
        const res = makeBase('/approve', `Approved ${req.requestRef}`, 'emerald', false);
        res.description = req.status === 'approved'
          ? 'Required approvals met. Complete the game-side transfer or match the record on the website.'
          : `Approval recorded (${req.approvals.length}/${req.requiredApprovals}). Waiting for additional sign-off.`;
        res.fields.push(
          { name: 'Recipient', value: req.recipientName, inline: true },
          { name: 'Status', value: req.status.replace('_', ' '), inline: true }
        );
        return res;
      }

      case 'reject': {
        const ref = args['request-id'] || args.id;
        if (!ref) throw new BankingError('Usage: `/reject request-id:REQ-1001 reason:Text`');
        const req = TransferService.rejectRequest(user.id, ref, args.reason || 'Rejected via Discord');
        const res = makeBase('/reject', `Rejected ${req.requestRef}`, 'red', false);
        res.description = `Reservation released. Reason: ${req.failureReason}`;
        return res;
      }

      case 'bank': {
        if (!hasCapability(store, user.role, 'view_alliance_bank')) {
          throw new BankingError('Only authorized alliance staff can run /bank.');
        }
        const totals = computeAllianceTotals(store);
        const recon = computeReconciliationRows(store);
        const flagged = recon.filter((r) => r.status !== 'balanced');
        const res = makeBase('/bank', `${store.alliance.name} — Bank Overview`, 'navy', true);
        res.fields.push(
          { name: 'Confirmed Game Cash', value: formatMoney(totals.confirmedHoldings.money), inline: true },
          { name: 'Member Obligations', value: formatMoney(totals.memberObligations.money), inline: true },
          { name: 'Treasury Allocation', value: formatMoney(totals.treasuryTotal.money), inline: true },
          { name: 'Reserved Cash', value: formatMoney(totals.totalReserved.money), inline: true },
          { name: 'Reconciliation', value: flagged.length === 0 ? 'Balanced across all resources' : `${flagged.length} resource(s) flagged`, inline: true },
          { name: 'Last Sync', value: store.lastFullSyncAt ? new Date(store.lastFullSyncAt).toLocaleString() : 'Never synced', inline: true }
        );
        return res;
      }

      case 'tags': {
        const res = makeBase('/tags', 'Configured Hashtags', 'blue', true);
        res.fields.push({
          name: 'System Tags',
          value: store.tags.filter((t) => t.kind !== 'custom' && t.enabled).map((t) => `\`${t.label}\` — ${t.description}`).join('\n'),
          inline: false,
        });
        res.fields.push({
          name: 'Custom Tags',
          value: store.tags.filter((t) => t.kind === 'custom' && t.enabled).map((t) => `\`${t.label}\` — ${t.description}`).join('\n') || 'None',
          inline: false,
        });
        return res;
      }

      case 'nation': {
        const nid = args['nation-id'] || args._raw;
        const nation = nid
          ? store.nations.find((n) => String(n.gameNationId) === nid)
          : store.nations.find((n) => n.id === user.nationId);
        if (!nation) throw new BankingError('Nation not found.');
        const bracket = store.taxBrackets.find((b) => b.id === nation.taxBracketId);
        const res = makeBase('/nation', `${nation.name} (#${nation.gameNationId})`, 'blue', true);
        res.fields.push(
          { name: 'Leader', value: nation.leaderName, inline: true },
          { name: 'Alliance', value: nation.allianceName, inline: true },
          { name: 'Cities / Score', value: `${nation.cities} / ${nation.score}`, inline: true },
          { name: 'Tax Bracket', value: bracket ? `${bracket.name} (${bracket.moneyRate}%/${bracket.resourceRate}%)` : 'None', inline: false }
        );
        return res;
      }

      case 'link': {
        const nid = args['nation-id'] || args._raw;
        if (!nid) throw new BankingError('Usage: `/link nation-id:155902`');
        const out = AdminConfigService.linkNationRequest(user.id, nid);
        const res = makeBase('/link', 'Verification Pending', 'amber', true);
        res.description = `Nation **${out.nation.name}** matched. Ownership verification requires code \`${out.verificationCode}\` or admin approval on the website.`;
        return res;
      }

      case 'status': {
        const pnw = getPnwIntegrationStatus();
        const res = makeBase('/status', 'Platform Status', 'blue', true);
        res.fields.push(
          { name: 'Mode', value: store.bankAccessMode === 'alliance_bank' ? 'Live Alliance Bank' : store.bankAccessMode === 'nation_only' ? 'Live Nation Only' : 'Awaiting API Key', inline: true },
          { name: 'P&W API Key', value: pnw.apiKeyConfigured ? 'Configured' : 'Not configured', inline: true },
          { name: 'Auto Transfers', value: pnw.automatedTransfersAvailable ? 'Available' : 'Manual workflow', inline: true },
          { name: 'Last Sync', value: store.lastFullSyncAt ? new Date(store.lastFullSyncAt).toLocaleString() : 'Never synced', inline: false }
        );
        return res;
      }

      case 'report': {
        if (!hasCapability(store, user.role, 'view_reports')) {
          throw new BankingError('Only bankers, auditors, or administrators can generate reports.');
        }
        const deps = store.transactions.filter((t) => t.category === 'deposit');
        const wds = store.transactions.filter((t) => t.category === 'withdrawal' && t.status === 'completed');
        const depSum = sumAmountsList(deps.map((t) => t.amounts));
        const taxSum = sumAmountsList(store.taxRecords.map((t) => t.amounts));
        const wdSum = sumAmountsList(wds.map((t) => t.amounts));
        const res = makeBase('/report', 'Banking Summary Report', 'navy', true);
        res.fields.push(
          { name: 'Deposits', value: formatMoney(depSum.money), inline: true },
          { name: 'Taxes', value: formatMoney(taxSum.money), inline: true },
          { name: 'Completed Withdrawals', value: formatMoney(wdSum.money), inline: true },
          { name: 'Note', value: 'Export full CSV or printable views on the Reports page.', inline: false }
        );
        return res;
      }

      case 'sync': {
        const job = await GameSyncService.runSync(user.id, 'all');
        const res = makeBase(
          '/sync',
          job.status === 'completed' ? 'Synchronization Complete' : 'Synchronization Failed',
          job.status === 'completed' ? 'emerald' : 'red',
          false
        );
        res.description = job.note;
        res.fields.push(
          { name: 'Imported', value: String(job.importedCount), inline: true },
          { name: 'Duplicates Skipped', value: String(job.skippedDuplicates), inline: true },
          { name: 'Needs Review', value: String(job.needsReviewCount), inline: true }
        );
        return res;
      }

      default: {
        const res = makeBase(`/${cmd}`, 'Unknown Command', 'red', true);
        res.description = `Run \`/help\` to view all ${DISCORD_COMMAND_DOCS.length} available commands.`;
        return res;
      }
    }
  } catch (err) {
    const res = makeBase(`/${cmd}`, 'Action Cannot Be Completed', 'red', true);
    res.description = err instanceof Error ? err.message : 'Unexpected banking error';
    return res;
  }
}

export function executeDiscordButton(
  customId: string,
  payload: Record<string, unknown> | undefined,
  actorUserId: string
): DiscordResponse {
  if (customId === 'cancel_preview') {
    const res = makeBase('button:cancel', 'Transfer Cancelled', 'slate', true);
    res.description = 'No request was created and no balances were reserved.';
    return res;
  }

  if (customId === 'confirm_transfer' && payload) {
    try {
      const req = TransferService.createRequest({
        actorId: actorUserId,
        transferType: payload.transferType as 'member_withdrawal' | 'grant_payment' | 'alliance_transfer',
        recipientType: payload.recipientType as 'nation' | 'alliance',
        recipientGameId: Number(payload.recipientGameId),
        amounts: payload.amounts as ResourceAmounts,
        reason: String(payload.reason ?? 'Confirmed in Discord'),
        fundingSource: payload.fundingSource as 'member' | 'treasury',
        idempotencyKey: String(payload.idempotencyKey ?? ''),
        sourceChannel: 'discord',
      });
      const res = makeBase('button:confirm', `Request Created — ${req.requestRef}`, 'emerald', true);
      res.description = 'Submitted to the shared transfer queue. Awaiting required approvals and game confirmation.';
      res.fields.push(
        { name: 'Recipient', value: `${req.recipientName} (#${req.recipientGameId})`, inline: true },
        { name: 'Cash', value: formatMoney(req.amounts.money ?? 0), inline: true },
        { name: 'Status', value: req.status.replace('_', ' '), inline: true },
        { name: 'Tags', value: req.tags.map((t) => `\`#${t}\``).join(' '), inline: false }
      );
      return res;
    } catch (err) {
      const res = makeBase('button:confirm', 'Transfer Blocked', 'red', true);
      res.description = err instanceof Error ? err.message : 'Unable to create transfer request.';
      return res;
    }
  }

  const res = makeBase('button', 'Unknown Action', 'red', true);
  res.description = 'Button interaction expired or unrecognized.';
  return res;
}
