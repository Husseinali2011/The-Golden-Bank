import type { OffshoreBankState, SupportTicket, TransferRequest, User } from '../../shared/types';
import type { AuthStatusResponse, BootstrapResponse, DiscordResponse } from '../types/app';

// Session Bearer token held strictly in JavaScript memory (never localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

type UnauthorizedHandler = (message: string) => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

const PUBLIC_AUTH_PATHS = new Set([
  '/api/auth/status',
  '/api/auth/start',
  '/api/auth/verify',
  '/api/auth/session',
  '/api/auth/logout',
]);

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

async function request<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const { headers, ...rest } = options;
  const res = await fetch(`${API_BASE_URL}${url}`, {
    ...rest,
    credentials: API_BASE_URL ? 'include' : 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data.error || (
      res.status === 405
        ? 'The backend API is unavailable at this address. Deploy the Express server and configure VITE_API_BASE_URL for a static frontend.'
        : `Request failed (${res.status})`
    );
    const err = new Error(message) as Error & {
      status?: number;
      code?: string;
      details?: Record<string, unknown>;
    };
    err.status = res.status;
    err.code = data.code;
    err.details = data.details;
    if (
      res.status === 401 &&
      !PUBLIC_AUTH_PATHS.has(url.split('?')[0]) &&
      (data.code === 'INVALID_SESSION' || data.code === 'UNAUTHORIZED')
    ) {
      unauthorizedHandler?.(message);
    }
    throw err;
  }
  return data as T;
}

export interface AuthStartResponse {
  verifiedImmediately: boolean;
  challengeSent: boolean;
  token?: string;
  adminEmailConfirmed?: boolean;
  hasAdminEmail?: boolean;
  user?: User;
  nationName?: string;
  leaderName?: string;
  expiresInMinutes?: number;
}

export interface AuthVerifyResponse {
  token: string;
  adminEmailConfirmed?: boolean;
  hasAdminEmail?: boolean;
  user: User;
}

export const api = {
  // Public auth & status
  authStatus: () => request<AuthStatusResponse>('/api/auth/status'),
  authStart: (nationId: number, personalApiKey?: string, allowSelfFallback?: boolean) =>
    request<AuthStartResponse>('/api/auth/start', {
      method: 'POST',
      body: JSON.stringify({
        nationId,
        personalApiKey: personalApiKey || undefined,
        allowSelfFallback: allowSelfFallback || undefined,
      }),
    }),
  authVerify: (nationId: number, code: string, personalApiKey?: string) =>
    request<AuthVerifyResponse>('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ nationId, code, personalApiKey: personalApiKey || undefined }),
    }),
  authSession: () =>
    request<{ authenticated: boolean; adminEmailConfirmed?: boolean; hasAdminEmail?: boolean; user: User | null }>('/api/auth/session'),
  authMe: () => request<{ adminEmailConfirmed?: boolean; hasAdminEmail?: boolean; user: User }>('/api/auth/me'),
  authLogout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  savePersonalKey: (apiKey: string) =>
    request<{ ok: boolean; hasPersonalApiKey: boolean }>('/api/auth/personal-key', {
      method: 'POST',
      body: JSON.stringify({ apiKey }),
    }),
  revokePersonalKey: () =>
    request<{ ok: boolean; hasPersonalApiKey: boolean }>('/api/auth/personal-key', {
      method: 'DELETE',
    }),
  saveAdminEmail: (email: string) =>
    request<{
      ok: boolean;
      mode?: 'registered' | 'verified' | 'updated';
      updated?: boolean;
      token?: string;
      adminEmailConfirmed?: boolean;
      user: User;
    }>('/api/auth/admin-email', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  // Role-scoped bootstrap
  bootstrap: () => request<BootstrapResponse>('/api/bootstrap'),
  resetDemo: () => request<{ ok: boolean }>('/api/demo/reset', { method: 'POST' }),

  // Main Alliance connection (Main Admin / manage_integrations)
  configureMainAlliance: (body: {
    allianceId?: number | null;
    apiKey?: string;
    botKey?: string;
    senderApiKey?: string;
  }) =>
    request<{
      job: { status: string; note: string; importedCount: number; skippedDuplicates: number };
      mainAllianceIdOverride: number | null;
      mainApiKeyOverrideConfigured: boolean;
      mainBotKeyOverrideConfigured: boolean;
      senderApiKeyConfigured: boolean;
    }>('/api/main-alliance/configure', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  clearMainKeys: () =>
    request<{
      ok: boolean;
      mainApiKeyOverrideConfigured: boolean;
      mainBotKeyOverrideConfigured: boolean;
    }>('/api/main-alliance/keys', { method: 'DELETE' }),
  clearSenderKey: () =>
    request<{
      ok: boolean;
      senderApiKeyConfigured: boolean;
    }>('/api/main-alliance/sender-key', { method: 'DELETE' }),

  // Offshore Bank
  configureOffshore: (body: {
    allianceId: number;
    holderNationId?: number | null;
    apiKey?: string;
    botKey?: string;
  }) =>
    request<{ offshore: OffshoreBankState }>('/api/offshore/configure', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  syncOffshore: () =>
    request<{ offshore: OffshoreBankState }>('/api/offshore/sync', { method: 'POST' }),
  clearOffshoreKeys: () =>
    request<{ offshore: OffshoreBankState }>('/api/offshore/keys', { method: 'DELETE' }),
  executeOffshorePayout: (id: string) =>
    request<{ request: TransferRequest }>(`/api/transfers/${id}/offshore-execute`, {
      method: 'POST',
    }),
  executeTransfer: (id: string) =>
    request<{ request: TransferRequest }>(`/api/transfers/${id}/execute`, {
      method: 'POST',
    }),

  // Support tickets
  createSupportTicket: (body: {
    category: SupportTicket['category'];
    subject: string;
    message: string;
  }) =>
    request<{ ticket: SupportTicket }>('/api/support', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  replySupportTicket: (id: string, message: string) =>
    request<{ ticket: SupportTicket }>(`/api/support/${id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  updateSupportStatus: (id: string, status: SupportTicket['status']) =>
    request<{ ticket: SupportTicket }>(`/api/support/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  // Transfers (server derives actor from verified Bearer token)
  createTransfer: (_actorId: string, body: Record<string, unknown>) =>
    request<{ request: TransferRequest }>('/api/transfers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  approveTransfer: (_actorId: string, id: string, reason?: string) =>
    request<{ request: TransferRequest }>(`/api/transfers/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  rejectTransfer: (_actorId: string, id: string, reason: string) =>
    request<{ request: TransferRequest }>(`/api/transfers/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  cancelTransfer: (_actorId: string, id: string) =>
    request<{ request: TransferRequest }>(`/api/transfers/${id}/cancel`, {
      method: 'POST',
    }),
  confirmTransfer: (_actorId: string, id: string, gameRecordRef: string) =>
    request<{ request: TransferRequest }>(`/api/transfers/${id}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ gameRecordRef }),
    }),
  markNeedsReview: (_actorId: string, id: string, note: string) =>
    request<{ request: TransferRequest }>(`/api/transfers/${id}/needs-review`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),

  runSync: (_actorId: string, jobType: string = 'all') =>
    request('/api/sync', { method: 'POST', body: JSON.stringify({ jobType }) }),

  resolveRecon: (_actorId: string, id: string, body: Record<string, unknown>) =>
    request(`/api/reconciliation/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createAdjustment: (_actorId: string, body: Record<string, unknown>) =>
    request('/api/adjustments', { method: 'POST', body: JSON.stringify(body) }),

  updateTaxPolicy: (_actorId: string, body: Record<string, unknown>) =>
    request('/api/tax-policy', { method: 'POST', body: JSON.stringify(body) }),

  updateBranding: (_actorId: string, body: object) =>
    request('/api/settings/branding', { method: 'PATCH', body: JSON.stringify(body) }),
  updatePolicies: (_actorId: string, body: object) =>
    request('/api/settings/policies', { method: 'PATCH', body: JSON.stringify(body) }),
  updateDiscordConfig: (_actorId: string, body: object) =>
    request('/api/settings/discord', { method: 'PATCH', body: JSON.stringify(body) }),

  upsertTag: (_actorId: string, body: Record<string, unknown>) =>
    request('/api/tags', { method: 'POST', body: JSON.stringify(body) }),

  updateMemberRole: (_actorId: string, userId: string, role: string) =>
    request(`/api/members/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  linkNation: (_actorId: string, nationInput: string) =>
    request('/api/members/link', {
      method: 'POST',
      body: JSON.stringify({ nationInput }),
    }),
  approveNationLink: (_actorId: string, userId: string) =>
    request(`/api/members/${userId}/approve-link`, { method: 'POST' }),

  createLoan: (_actorId: string, body: Record<string, unknown>) =>
    request('/api/loans', { method: 'POST', body: JSON.stringify(body) }),

  markNotificationsRead: (_actorId: string, notificationId?: string) =>
    request('/api/notifications/read', {
      method: 'POST',
      body: JSON.stringify({ notificationId }),
    }),

  runDiscordCommand: (_actorId: string, command: string) =>
    request<{ response: DiscordResponse }>('/api/discord/command', {
      method: 'POST',
      body: JSON.stringify({ command }),
    }),
  clickDiscordButton: (_actorId: string, customId: string, payload?: Record<string, unknown>) =>
    request<{ response: DiscordResponse }>('/api/discord/button', {
      method: 'POST',
      body: JSON.stringify({ customId, payload }),
    }),
};
