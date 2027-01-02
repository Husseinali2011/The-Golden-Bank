import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { hasCapability } from './shared/banking';
import {
  AdminConfigService,
  BankingError,
  DepositService,
  GameSyncService,
  ReconciliationService,
  TaxService,
  TransferService,
  getStore,
  persistStore,
  resetDemoStore,
} from './server/services/bankingService';
import {
  AuthService,
  MainAllianceService,
  OffshoreService,
  SupportService,
  buildScopedBootstrap,
  ensureStoreSchema,
  getRoleSide,
  isMainAdminNation,
} from './server/services/threeSideService';
import {
  DISCORD_COMMAND_DOCS,
  executeDiscordButton,
  executeDiscordCommand,
} from './server/bot/commandHandler';
import { getPnwIntegrationStatus } from './server/pnw/client';
import {
  KeyVault,
  SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  isAllowedSameOriginRequest,
  parseCookieHeader,
  timingSafeEqualStrings,
  verifySessionToken,
} from './server/security/auth';
import type { RoleName, SupportTicket } from './shared/types';

declare global {
  namespace Express {
    interface Request {
      authUserId?: string;
      authSource?: 'bearer' | 'cookie';
      adminEmailConfirmed?: boolean;
    }
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  if (!KeyVault.getMainApiKey() && !process.env.PNW_API_KEY?.trim()) {
    throw new Error(
      'A persistent Main Alliance API key is required. Configure PNW_API_KEY in server secrets or provide a main key in the persistent encrypted vault.'
    );
  }
  const allowedOrigins = new Set(
    (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );

  app.use((req, res, next) => {
    const origin = req.header('origin');
    if (!origin || allowedOrigins.size === 0) {
      next();
      return;
    }
    if (!allowedOrigins.has(origin)) {
      res.status(403).json({ error: 'This website is not allowed to access the API.' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  const wrap = (
    fn: (req: express.Request, res: express.Response) => unknown
  ): express.RequestHandler => {
    return (req, res) => {
      Promise.resolve()
        .then(() => fn(req, res))
        .then((result) => {
          if (!res.headersSent) {
            if (shouldSyncAfterMutation(req)) schedulePostActionSync();
            res.json(result);
          }
        })
        .catch((err) => {
          if (err instanceof BankingError) {
            res.status(err.statusCode).json({
              error: err.message,
              code: err.code,
              details: err.details,
            });
            return;
          }
          console.error('API Error:', err);
          res.status(500).json({
            error: err instanceof Error ? err.message : 'Internal server error',
          });
        });
    };
  };

  const requireAuth: express.RequestHandler = (req, res, next) => {
    const authHeader = req.header('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    let rawToken: string | null = null;
    let authSource: 'bearer' | 'cookie' = 'bearer';

    if (match) {
      rawToken = match[1].trim();
      authSource = 'bearer';
    } else {
      rawToken = parseCookieHeader(req.header('cookie'), SESSION_COOKIE_NAME);
      authSource = 'cookie';
    }

    if (!rawToken) {
      res.status(401).json({
        error: 'Authentication required. Please sign in with your Politics & War Nation ID.',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
    if (
      authSource === 'cookie' &&
      isMutating &&
      !isAllowedSameOriginRequest({
        origin: req.header('origin'),
        host: req.header('host'),
        forwardedHost: req.header('x-forwarded-host'),
        xRequestedWith: req.header('x-requested-with'),
      })
    ) {
      res.status(403).json({
        error: 'Cross-site request blocked for your protection.',
        code: 'CSRF_BLOCKED',
      });
      return;
    }

    const payload = verifySessionToken(rawToken);
    if (!payload) {
      if (authSource === 'cookie') {
        res.append('Set-Cookie', buildClearSessionCookieHeader());
      }
      res.status(401).json({
        error: 'Your session has expired or is invalid. Please sign in again.',
        code: 'INVALID_SESSION',
      });
      return;
    }
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === payload.userId);
    if (!user) {
      if (authSource === 'cookie') {
        res.append('Set-Cookie', buildClearSessionCookieHeader());
      }
      res.status(401).json({
        error: 'Account not found for this session. Please sign in again.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    if (user.accountStatus === 'suspended') {
      res.status(403).json({
        error: 'This account is suspended.',
        code: 'ACCOUNT_SUSPENDED',
      });
      return;
    }
    const isAdminOrOwner = user.role === 'administrator' || isMainAdminNation(user.gameNationId);
    const adminEmailConfirmed = !isAdminOrOwner
      ? true
      : payload.adminEmailConfirmed === true
      ? true
      : payload.adminEmailConfirmed === false
      ? false
      : Boolean(user.adminEmail?.trim());

    req.authUserId = user.id;
    req.authSource = authSource;
    req.adminEmailConfirmed = adminEmailConfirmed;

    const reqPath = req.path || '';
    const isAdminGateAllowed =
      reqPath === '/api/auth/admin-email' ||
      reqPath === '/api/auth/logout' ||
      reqPath === '/api/auth/me';
    if (isMutating && isAdminOrOwner && !adminEmailConfirmed && !isAdminGateAllowed) {
      res.status(403).json({
        error: 'Please enter your admin email address to unlock this session.',
        code: 'ADMIN_EMAIL_REQUIRED',
      });
      return;
    }
    next();
  };

  function getActorId(req: express.Request): string {
    if (!req.authUserId) {
      throw new BankingError('Authentication required.', 'UNAUTHORIZED', 401);
    }
    return req.authUserId;
  }

  function requireCapability(req: express.Request, cap: Parameters<typeof hasCapability>[2]) {
    const actorId = getActorId(req);
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === actorId);
    if (!user || !hasCapability(store, user.role, cap)) {
      throw new BankingError('Insufficient permissions for this action.', 'FORBIDDEN', 403);
    }
    if ((user.role === 'administrator' || isMainAdminNation(user.gameNationId)) && !req.adminEmailConfirmed) {
      throw new BankingError('Please enter your admin email address to unlock this session.', 'ADMIN_EMAIL_REQUIRED', 403);
    }
    return user;
  }

  // --- Public health & auth endpoints ---
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'orbis-bank', timestamp: new Date().toISOString() });
  });

  app.get('/api/auth/status', wrap(() => AuthService.getPublicStatus()));

  app.post('/api/auth/start', wrap(async (req, res) => {
    const result = await AuthService.startNationAuth({
      nationId: Number(req.body?.nationId),
      personalApiKey: req.body?.personalApiKey ? String(req.body.personalApiKey) : undefined,
      allowSelfFallback: Boolean(req.body?.allowSelfFallback),
    });
    if (result.verifiedImmediately && result.token) {
      res.append('Set-Cookie', buildSessionCookieHeader(result.token));
    }
    return result;
  }));

  app.post('/api/auth/verify', wrap((req, res) => {
    const result = AuthService.verifyChallenge({
      nationId: Number(req.body?.nationId),
      code: String(req.body?.code ?? ''),
      personalApiKey: req.body?.personalApiKey ? String(req.body.personalApiKey) : undefined,
    });
    if (result.token) {
      res.append('Set-Cookie', buildSessionCookieHeader(result.token));
    }
    return result;
  }));

  app.post('/api/auth/logout', (_req, res) => {
    res.append('Set-Cookie', buildClearSessionCookieHeader());
    res.json({ ok: true });
  });

  app.get('/api/auth/session', (req, res) => {
    const authHeader = req.header('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const rawToken = match
      ? match[1].trim()
      : parseCookieHeader(req.header('cookie'), SESSION_COOKIE_NAME);
    const authSource: 'bearer' | 'cookie' = match ? 'bearer' : 'cookie';

    if (!rawToken) {
      res.json({ authenticated: false, user: null });
      return;
    }

    const payload = verifySessionToken(rawToken);
    if (!payload) {
      if (authSource === 'cookie') {
        res.append('Set-Cookie', buildClearSessionCookieHeader());
      }
      res.json({ authenticated: false, user: null });
      return;
    }

    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === payload.userId);
    if (!user || user.accountStatus === 'suspended') {
      if (authSource === 'cookie') {
        res.append('Set-Cookie', buildClearSessionCookieHeader());
      }
      res.json({ authenticated: false, user: null });
      return;
    }

    const isAdminOrOwner = user.role === 'administrator' || isMainAdminNation(user.gameNationId);
    const adminEmailConfirmed = !isAdminOrOwner
      ? true
      : payload.adminEmailConfirmed === true
      ? true
      : payload.adminEmailConfirmed === false
      ? false
      : Boolean(user.adminEmail?.trim());

    const refreshedToken = createSessionToken({
      userId: user.id,
      gameNationId: payload.gameNationId,
      role: user.role,
      adminEmailConfirmed,
    });
    res.append('Set-Cookie', buildSessionCookieHeader(refreshedToken));

    const hasAdminEmail = Boolean(user.adminEmail?.trim());
    const safeUser = {
      ...user,
      hasPersonalApiKey: KeyVault.hasMemberApiKey(user.id),
      hasAdminEmail,
      adminEmail: adminEmailConfirmed ? user.adminEmail : undefined,
    };

    res.json({
      authenticated: true,
      adminEmailConfirmed,
      hasAdminEmail,
      user: safeUser,
    });
  });

  // --- Authenticated session & personal key endpoints ---
  app.get('/api/auth/me', requireAuth, wrap((req) => {
    const actorId = getActorId(req);
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === actorId);
    if (!user) throw new BankingError('Account not found.', 'UNAUTHORIZED', 401);
    const confirmed = Boolean(req.adminEmailConfirmed);
    const hasAdminEmail = Boolean(user.adminEmail?.trim());
    return {
      adminEmailConfirmed: confirmed,
      hasAdminEmail,
      user: {
        ...user,
        hasPersonalApiKey: KeyVault.hasMemberApiKey(user.id),
        hasAdminEmail,
        adminEmail: confirmed ? user.adminEmail : undefined,
      },
    };
  }));

  app.post('/api/auth/personal-key', requireAuth, wrap(async (req) => {
    return AuthService.savePersonalApiKey(getActorId(req), String(req.body?.apiKey ?? ''));
  }));

  app.delete('/api/auth/personal-key', requireAuth, wrap((req) => {
    return AuthService.revokePersonalApiKey(getActorId(req));
  }));

  app.post('/api/auth/admin-email', requireAuth, wrap((req, res) => {
    const actorId = getActorId(req);
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === actorId);
    if (!user) throw new BankingError('Account not found.', 'UNAUTHORIZED', 401);
    const isAdminOrOwner = user.role === 'administrator' || isMainAdminNation(user.gameNationId);
    if (!isAdminOrOwner) {
      throw new BankingError('Email entry is only required for Owner and Admin accounts.', 'FORBIDDEN', 403);
    }
    const rawEmail = String(req.body?.email ?? '').trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!rawEmail || rawEmail.length > 254 || !emailRegex.test(rawEmail)) {
      throw new BankingError('Please enter a valid email address.', 'INVALID_EMAIL', 400);
    }

    const existingEmail = user.adminEmail?.trim().toLowerCase() || '';
    const isUpdatingFromSettings = Boolean(existingEmail && req.adminEmailConfirmed);

    let mode: 'registered' | 'verified' | 'updated' = 'verified';
    if (!existingEmail) {
      user.adminEmail = rawEmail;
      mode = 'registered';
    } else if (isUpdatingFromSettings) {
      user.adminEmail = rawEmail;
      mode = 'updated';
    } else {
      // Every new login requires entering the matching registered admin email
      if (!timingSafeEqualStrings(rawEmail, existingEmail)) {
        throw new BankingError(
          'That email does not match the registered email for this Admin/Owner account.',
          'EMAIL_MISMATCH',
          403
        );
      }
      mode = 'verified';
    }

    user.lastActiveAt = new Date().toISOString();
    store.activityLog.unshift({
      id: `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      actorId: user.id,
      actorName: user.displayName,
      actorRole: user.role,
      action:
        mode === 'registered'
          ? 'auth.admin_email_saved'
          : mode === 'updated'
          ? 'auth.admin_email_updated'
          : 'auth.admin_email_verified_login',
      entityType: 'user',
      entityId: user.id,
      reason:
        mode === 'registered'
          ? 'Registered admin/owner email address'
          : mode === 'updated'
          ? 'Updated admin/owner email address in settings'
          : 'Confirmed admin/owner email address on login',
      timestamp: new Date().toISOString(),
    });
    persistStore(store);

    const confirmedToken = createSessionToken({
      userId: user.id,
      gameNationId: user.gameNationId ?? 0,
      role: user.role,
      adminEmailConfirmed: true,
    });
    res.append('Set-Cookie', buildSessionCookieHeader(confirmedToken));

    return {
      ok: true,
      mode,
      updated: mode === 'updated',
      token: confirmedToken,
      adminEmailConfirmed: true,
      user: { ...user, hasPersonalApiKey: KeyVault.hasMemberApiKey(user.id) },
    };
  }));

  // --- Role-scoped bootstrap payload ---
  app.get('/api/bootstrap', requireAuth, wrap((req) => {
    const scoped = buildScopedBootstrap(getActorId(req));
    if (!req.adminEmailConfirmed) {
      scoped.store = {
        ...scoped.store,
        users: scoped.store.users.map((u) => ({ ...u, adminEmail: undefined })),
      };
    }
    return {
      store: scoped.store,
      derived: {
        ...scoped.derived,
        discordCommands: DISCORD_COMMAND_DOCS,
      },
    };
  }));

  app.post('/api/demo/reset', requireAuth, wrap((req) => {
    requireCapability(req, 'manage_settings');
    resetDemoStore();
    ensureStoreSchema(getStore());
    return { ok: true };
  }));

  // --- Main Alliance config routes (Main Admin only) ---
  app.post('/api/main-alliance/configure', requireAuth, wrap(async (req) => {
    return withSyncLock(() => MainAllianceService.configureMainAlliance(getActorId(req), {
      allianceId: req.body?.allianceId ? Number(req.body.allianceId) : undefined,
      apiKey: req.body?.apiKey ? String(req.body.apiKey) : undefined,
      botKey: req.body?.botKey ? String(req.body.botKey) : undefined,
      senderApiKey: req.body?.senderApiKey ? String(req.body.senderApiKey) : undefined,
    }));
  }));

  app.delete('/api/main-alliance/keys', requireAuth, wrap((req) => {
    return MainAllianceService.clearMainKeys(getActorId(req));
  }));

  app.delete('/api/main-alliance/sender-key', requireAuth, wrap((req) => {
    return MainAllianceService.clearSenderKey(getActorId(req));
  }));

  // --- Offshore Bank routes ---
  app.post('/api/offshore/configure', requireAuth, wrap(async (req) => {
    const offshore = await withSyncLock(() => OffshoreService.configureOffshore(getActorId(req), {
      allianceId: Number(req.body?.allianceId),
      holderNationId: req.body?.holderNationId ? Number(req.body.holderNationId) : null,
      apiKey: req.body?.apiKey ? String(req.body.apiKey) : undefined,
      botKey: req.body?.botKey ? String(req.body.botKey) : undefined,
    }));
    return { offshore };
  }));

  app.post('/api/offshore/sync', requireAuth, wrap(async (req) => {
    const offshore = await withSyncLock(() => OffshoreService.syncOffshore(getActorId(req)));
    return { offshore };
  }));

  app.delete('/api/offshore/keys', requireAuth, wrap((req) => {
    const offshore = OffshoreService.clearOffshoreKeys(getActorId(req));
    return { offshore };
  }));

  // --- Support ticket routes ---
  app.post('/api/support', requireAuth, wrap((req) => {
    const ticket = SupportService.createTicket(getActorId(req), {
      category: (req.body?.category ?? 'general') as SupportTicket['category'],
      subject: String(req.body?.subject ?? ''),
      message: String(req.body?.message ?? ''),
    });
    return { ticket };
  }));

  app.post('/api/support/:id/reply', requireAuth, wrap((req) => {
    const ticket = SupportService.replyTicket(
      getActorId(req),
      String(req.params.id),
      String(req.body?.message ?? '')
    );
    return { ticket };
  }));

  app.patch('/api/support/:id/status', requireAuth, wrap((req) => {
    const status = String(req.body?.status ?? '') as SupportTicket['status'];
    if (!['open', 'in_review', 'resolved'].includes(status)) {
      throw new BankingError('Invalid support ticket status.', 'INVALID_STATUS', 400);
    }
    const ticket = SupportService.updateStatus(getActorId(req), String(req.params.id), status);
    return { ticket };
  }));

  // --- Transfers ---
  app.post('/api/transfers', requireAuth, wrap((req) => {
    const actorId = getActorId(req);
    const created = TransferService.createRequest({
      actorId,
      transferType: req.body.transferType,
      recipientType: req.body.recipientType,
      recipientGameId: Number(req.body.recipientGameId),
      amounts: req.body.amounts ?? {},
      reason: String(req.body.reason ?? ''),
      gameNote: req.body.gameNote ? String(req.body.gameNote) : undefined,
      customTags: Array.isArray(req.body.customTags) ? req.body.customTags : undefined,
      fundingSource: req.body.fundingSource,
      idempotencyKey: req.body.idempotencyKey,
      sourceChannel: 'website',
    });
    return { request: created };
  }));

  app.post('/api/transfers/:id/approve', requireAuth, wrap((req) => {
    const request = TransferService.approveRequest(
      getActorId(req),
      String(req.params.id),
      String(req.body.reason ?? 'Approved after balance verification')
    );
    return { request };
  }));

  app.post('/api/transfers/:id/reject', requireAuth, wrap((req) => {
    const request = TransferService.rejectRequest(
      getActorId(req),
      String(req.params.id),
      String(req.body.reason ?? 'Rejected by banker')
    );
    return { request };
  }));

  app.post('/api/transfers/:id/cancel', requireAuth, wrap((req) => {
    const request = TransferService.cancelRequest(getActorId(req), String(req.params.id));
    return { request };
  }));

  app.post('/api/transfers/:id/confirm', requireAuth, wrap((req) => {
    const result = TransferService.confirmGameRecord(
      getActorId(req),
      String(req.params.id),
      String(req.body.gameRecordRef ?? '')
    );
    return result;
  }));

  app.post('/api/transfers/:id/execute', requireAuth, wrap(async (req) => {
    const result = await withSyncLock(() => TransferService.executeWithBotKey(
      getActorId(req),
      String(req.params.id)
    ));
    return result;
  }));

  app.post('/api/transfers/:id/offshore-execute', requireAuth, wrap(async (req) => {
    const request = await withSyncLock(() => OffshoreService.executeApprovedPayout(
      getActorId(req),
      String(req.params.id)
    ));
    return { request };
  }));

  app.post('/api/transfers/:id/needs-review', requireAuth, wrap((req) => {
    const request = TransferService.markNeedsReview(
      getActorId(req),
      String(req.params.id),
      String(req.body.note ?? 'Uncertain game response')
    );
    return { request };
  }));

  // --- Game sync & imports ---
  app.post('/api/sync', requireAuth, wrap(async (req) => {
    const job = await withSyncLock(async () => {
      const result = await GameSyncService.runSync(
        getActorId(req),
        req.body.jobType ?? 'all'
      );
      const store = ensureStoreSchema(getStore());
      if (store.offshore?.allianceId && (store.offshore.apiKeyConfigured || process.env.PNW_API_KEY?.trim())) {
        try {
          await OffshoreService.syncOffshore('system');
        } catch (err) {
          console.warn('Manual sync offshore refresh failed:', err instanceof Error ? err.message : err);
        }
      }
      return result;
    });
    return { job };
  }));

  app.post('/api/imports/deposit', requireAuth, wrap((req) => {
    requireCapability(req, 'reconcile_records');
    return DepositService.importGameDeposit({
      gameRecordId: String(req.body.gameRecordId),
      senderGameNationId: Number(req.body.senderGameNationId),
      senderName: req.body.senderName,
      amounts: req.body.amounts ?? {},
      originalGameNote: String(req.body.originalGameNote ?? ''),
    });
  }));

  // --- Reconciliation & adjustments ---
  app.post('/api/reconciliation/:id/resolve', requireAuth, wrap((req) => {
    const item = ReconciliationService.resolveItem(
      getActorId(req),
      String(req.params.id),
      req.body.action,
      { nationId: req.body.nationId, note: String(req.body.note ?? '') }
    );
    return { item };
  }));

  app.post('/api/adjustments', requireAuth, wrap((req) => {
    const transaction = ReconciliationService.createManualAdjustment(getActorId(req), {
      accountId: String(req.body.accountId),
      resource: req.body.resource,
      amount: Number(req.body.amount),
      reason: String(req.body.reason ?? ''),
    });
    return { transaction };
  }));

  // --- Tax policy ---
  app.post('/api/tax-policy', requireAuth, wrap((req) => {
    const policy = TaxService.updateTaxPolicy(getActorId(req), {
      name: String(req.body.name ?? ''),
      memberCreditEnabled: Boolean(req.body.memberCreditEnabled),
      cashCreditPercent: Number(req.body.cashCreditPercent),
      resourceCreditPercent: Number(req.body.resourceCreditPercent),
    });
    return { policy };
  }));

  // --- Admin settings ---
  app.patch('/api/settings/branding', requireAuth, wrap((req) => {
    return { branding: AdminConfigService.updateBranding(getActorId(req), req.body) };
  }));

  app.patch('/api/settings/policies', requireAuth, wrap((req) => {
    return { policies: AdminConfigService.updatePolicies(getActorId(req), req.body) };
  }));

  app.patch('/api/settings/discord', requireAuth, wrap((req) => {
    return { discordConfig: AdminConfigService.updateDiscordConfig(getActorId(req), req.body) };
  }));

  app.post('/api/tags', requireAuth, wrap((req) => {
    return { tag: AdminConfigService.upsertTag(getActorId(req), req.body) };
  }));

  app.patch('/api/members/:id/role', requireAuth, wrap((req) => {
    const role = req.body.role as RoleName;
    const user = AdminConfigService.updateMemberRole(getActorId(req), String(req.params.id), role);
    const store = ensureStoreSchema(getStore());
    const storedUser = store.users.find((u) => u.id === user.id);
    if (storedUser) {
      storedUser.side = getRoleSide(role);
      persistStore(store);
      return { user: storedUser };
    }
    return { user };
  }));

  app.post('/api/members/link', requireAuth, wrap((req) => {
    return AdminConfigService.linkNationRequest(getActorId(req), String(req.body.nationInput ?? ''));
  }));

  app.post('/api/members/:id/approve-link', requireAuth, wrap((req) => {
    return { user: AdminConfigService.approveNationLink(getActorId(req), String(req.params.id)) };
  }));

  app.post('/api/loans', requireAuth, wrap((req) => {
    return { loan: AdminConfigService.createLoan(getActorId(req), req.body) };
  }));

  app.post('/api/notifications/read', requireAuth, wrap((req) => {
    AdminConfigService.markNotificationRead(getActorId(req), req.body?.notificationId);
    return { ok: true };
  }));

  // --- Discord shared command endpoints ---
  app.post('/api/discord/command', requireAuth, wrap(async (req) => {
    const command = String(req.body.command ?? '');
    const response = await withSyncLock(() =>
      executeDiscordCommand(command, getActorId(req))
    );
    return { response };
  }));

  app.post('/api/discord/button', requireAuth, wrap(async (req) => {
    const customId = String(req.body.customId ?? '');
    return withSyncLock(async () => {
      const response = executeDiscordButton(customId, req.body.payload, getActorId(req));
      return { response };
    });
  }));

  // --- Static / Vite dev middleware ---
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
  const POST_ACTION_SYNC_DEBOUNCE_MS = 1_500;
  let autoSyncInFlight = false;
  let postActionSyncRequested = false;
  let postActionSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let activeSync: Promise<void> | null = null;

  function shouldSyncAfterMutation(req: express.Request): boolean {
    if (req.method === 'GET' || req.method === 'OPTIONS') return false;
    const route = req.path;
    if (
      route === '/api/discord/command' &&
      String(req.body?.command ?? '').trim().toLowerCase() === 'sync'
    ) {
      return false;
    }
    return (
      route === '/api/transfers' ||
      route.startsWith('/api/transfers/') ||
      route === '/api/imports/deposit' ||
      route.startsWith('/api/reconciliation/') ||
      route === '/api/adjustments' ||
      route === '/api/tax-policy' ||
      route === '/api/loans' ||
      route === '/api/members/link' ||
      /^\/api\/members\/[^/]+\/approve-link$/.test(route) ||
      route.startsWith('/api/discord/command') ||
      route.startsWith('/api/discord/button')
    );
  }

  function schedulePostActionSync(): void {
    postActionSyncRequested = true;
    if (postActionSyncTimer) clearTimeout(postActionSyncTimer);
    postActionSyncTimer = setTimeout(() => {
      postActionSyncTimer = null;
      postActionSyncRequested = false;
      void runScheduledFullSync();
    }, POST_ACTION_SYNC_DEBOUNCE_MS);
    postActionSyncTimer.unref?.();
  }

  async function withSyncLock<T>(sync: () => Promise<T>): Promise<T> {
    while (activeSync) await activeSync;
    let release!: () => void;
    activeSync = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      return await sync();
    } finally {
      activeSync = null;
      release();
    }
  }

  async function runScheduledFullSync(): Promise<void> {
    if (autoSyncInFlight) {
      postActionSyncRequested = true;
      return;
    }
    const hasMain = getPnwIntegrationStatus().apiKeyConfigured || KeyVault.hasMainApiKey();
    const hasOffshore = KeyVault.hasOffshoreApiKey();
    if (!hasMain && !hasOffshore) return;

    autoSyncInFlight = true;
    try {
      await withSyncLock(async () => {
        if (hasMain) {
          await GameSyncService.runSync('system', 'all');
        }
        if (hasOffshore || hasMain) {
          await OffshoreService.syncOffshore('system');
        }
      });
    } catch (err) {
      console.warn('Scheduled banking sync failed:', err instanceof Error ? err.message : err);
    } finally {
      autoSyncInFlight = false;
      if (postActionSyncRequested) schedulePostActionSync();
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`The Golden Bank server running on http://localhost:${PORT}`);
    ensureStoreSchema(getStore());
    void runScheduledFullSync();
    const syncTimer = setInterval(() => {
      void runScheduledFullSync();
    }, AUTO_SYNC_INTERVAL_MS);
    syncTimer.unref?.();
    const clearSyncTimer = () => clearInterval(syncTimer);
    process.once('SIGINT', clearSyncTimer);
    process.once('SIGTERM', clearSyncTimer);
    process.once('SIGINT', () => {
      if (postActionSyncTimer) clearTimeout(postActionSyncTimer);
    });
    process.once('SIGTERM', () => {
      if (postActionSyncTimer) clearTimeout(postActionSyncTimer);
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start The Golden Bank server:', err);
  process.exit(1);
});
