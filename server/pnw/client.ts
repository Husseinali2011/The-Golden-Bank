/**
 * Politics & War GraphQL API v3 & Messaging REST Integration Module
 * Official GraphQL: https://api.politicsandwar.com/graphql
 * Official Send Message REST: https://politicsandwar.com/api/send-message/
 *
 * Tracks all 12 official bank resource fields:
 * money, coal, oil, uranium, iron, bauxite, lead, gasoline, munitions, steel, aluminum, food
 *
 * Security: API keys stay strictly on the server, never returned to browsers,
 * and never logged (including URL query parameters).
 */

const PNW_GRAPHQL_URL = 'https://api.politicsandwar.com/graphql';
const PNW_SEND_MESSAGE_URL = 'https://politicsandwar.com/api/send-message/';

export interface PnwApiStatus {
  endpoint: string;
  apiKeyConfigured: boolean;
  botKeyConfigured: boolean;
  allianceIdConfigured: string | null;
  nationIdConfigured: string | null;
  offshoreAllianceIdConfigured: string | null;
  mainAllianceIdOverride?: number | null;
  mainApiKeyOverrideConfigured?: boolean;
  mainBotKeyOverrideConfigured?: boolean;
  senderApiKeyConfigured?: boolean;
  automatedTransfersAvailable: boolean;
  note: string;
}

export function getPnwIntegrationStatus(): PnwApiStatus {
  const hasApiKey = Boolean(process.env.PNW_API_KEY?.trim());
  const hasBotKey = Boolean(process.env.PNW_BOT_KEY?.trim());
  const allianceId = process.env.PNW_ALLIANCE_ID?.trim() || null;
  const nationId = process.env.PNW_NATION_ID?.trim() || null;
  const offshoreAllianceId = process.env.OFFSHORE_ALLIANCE_ID?.trim() || null;

  return {
    endpoint: PNW_GRAPHQL_URL,
    apiKeyConfigured: hasApiKey,
    botKeyConfigured: hasBotKey,
    allianceIdConfigured: allianceId,
    nationIdConfigured: nationId,
    offshoreAllianceIdConfigured: offshoreAllianceId,
    automatedTransfersAvailable: hasApiKey && hasBotKey,
    note: !hasApiKey
      ? 'Add PNW_API_KEY in server environment Secrets to connect live Politics & War bank data and send verification messages.'
      : !hasBotKey
      ? 'Live read-only API key configured. Automated bankWithdraw mutations require a Bot Key; manual bankrec confirmation remains active.'
      : 'Full Politics & War API key and Bot Key configured.',
  };
}

export const PNW_QUERIES = {
  me: `
    query Me {
      me {
        nation {
          id
          nation_name
          leader_name
          alliance_id
          alliance_position
          alliance {
            id
            name
            acronym
          }
          flag
          color
          num_cities
          score
          tax_id
          money coal oil uranium iron bauxite lead gasoline munitions steel aluminum food
        }
      }
    }
  `,
  allianceDetails: `
    query AllianceDetails($id: [Int!]) {
      alliances(id: $id, first: 1) {
        data {
          id
          name
          acronym
          flag
          color
          money coal oil uranium iron bauxite lead gasoline munitions steel aluminum food
          tax_brackets {
            id
            bracket_name
            tax_rate
            resource_tax_rate
          }
          bankrecs(limit: 100) {
            id
            date
            sid
            stype
            rid
            rtype
            note
            money coal oil uranium iron bauxite lead gasoline munitions steel aluminum food
          }
          taxrecs(limit: 100) {
            id
            date
            sender_id
            receiver_id
            tax_id
            money coal oil uranium iron bauxite lead gasoline munitions steel aluminum food
          }
          nations {
            id
            nation_name
            leader_name
            alliance_id
            alliance_position
            flag
            color
            num_cities
            score
            tax_id
          }
        }
      }
    }
  `,
  alliancePublic: `
    query AlliancePublic($id: [Int!]) {
      alliances(id: $id, first: 1) {
        data {
          id
          name
          acronym
          flag
          color
          tax_brackets {
            id
            bracket_name
            tax_rate
            resource_tax_rate
          }
          nations {
            id
            nation_name
            leader_name
            alliance_id
            alliance_position
            flag
            color
            num_cities
            score
            tax_id
          }
        }
      }
    }
  `,
  nationById: `
    query NationById($id: [Int!]) {
      nations(id: $id, first: 1) {
        data {
          id
          nation_name
          leader_name
          alliance_id
          alliance_position
          alliance {
            id
            name
            acronym
          }
          flag
          color
          num_cities
          score
          tax_id
          money coal oil uranium iron bauxite lead gasoline munitions steel aluminum food
        }
      }
    }
  `,
  tradePrices: `
    query TradePrices {
      tradeprices(first: 7) {
        data {
          date
          coal oil uranium iron bauxite lead gasoline munitions steel aluminum food
        }
      }
    }
  `,
  bankWithdrawMutation: `
    mutation BankWithdraw(
      $receiver: ID!
      $receiver_type: Int!
      $money: Float
      $coal: Float
      $oil: Float
      $uranium: Float
      $iron: Float
      $bauxite: Float
      $lead: Float
      $gasoline: Float
      $munitions: Float
      $steel: Float
      $aluminum: Float
      $food: Float
      $note: String
    ) {
      bankWithdraw(
        receiver: $receiver
        receiver_type: $receiver_type
        money: $money
        coal: $coal
        oil: $oil
        uranium: $uranium
        iron: $iron
        bauxite: $bauxite
        lead: $lead
        gasoline: $gasoline
        munitions: $munitions
        steel: $steel
        aluminum: $aluminum
        food: $food
        note: $note
      ) {
        id
        date
        note
      }
    }
  `,
};

function sanitizeApiError(err: unknown): string {
  const rawMsg = err instanceof Error ? err.message : 'Network error connecting to Politics & War API';
  return rawMsg
    .replace(/api_key=[^&\s]+/gi, 'api_key=[REDACTED]')
    .replace(/key=[^&\s]+/gi, 'key=[REDACTED]');
}

export async function executePnwQuery<T = unknown>(
  query: string,
  variables: Record<string, unknown> = {},
  options?: {
    requiresBotKey?: boolean;
    overrideApiKey?: string;
    overrideBotKey?: string;
  }
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const apiKey = options?.overrideApiKey?.trim() || process.env.PNW_API_KEY?.trim();
  const botKey = options?.overrideBotKey?.trim() || process.env.PNW_BOT_KEY?.trim();

  if (!apiKey) {
    return {
      ok: false,
      error: 'Politics & War API key is not configured.',
    };
  }
  if (options?.requiresBotKey && !botKey) {
    return {
      ok: false,
      error: 'Bot Key is required for automated bankWithdraw mutations.',
    };
  }

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Api-Key': apiKey,
    };
    if (options?.requiresBotKey && botKey) {
      headers['X-Bot-Key'] = botKey;
    }

    const res = await fetch(`${PNW_GRAPHQL_URL}?api_key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 429) {
      return {
        ok: false,
        error: 'Politics & War API rate limit reached. Please wait a moment and try again.',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        error: `Politics & War API rejected credentials (HTTP ${res.status}).`,
      };
    }
    if (!res.ok) {
      return { ok: false, error: `Politics & War API returned HTTP ${res.status}` };
    }

    const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
    if (json.errors?.length) {
      return {
        ok: false,
        error: json.errors.map((e) => e.message).join('; '),
      };
    }
    return { ok: true, data: json.data };
  } catch (err) {
    return { ok: false, error: sanitizeApiError(err) };
  }
}

/**
 * Send an in-game Politics & War message using the official REST endpoint:
 * POST https://politicsandwar.com/api/send-message/
 */
export async function sendPnwMessage(params: {
  toNationId: number;
  subject: string;
  message: string;
  overrideApiKey?: string;
}): Promise<{ ok: boolean; selfMessageBlocked?: boolean; error?: string }> {
  const apiKey = params.overrideApiKey?.trim() || process.env.PNW_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: 'Server PNW_API_KEY is not configured, so in-game verification messages cannot be sent.',
    };
  }
  if (!Number.isInteger(params.toNationId) || params.toNationId <= 0) {
    return { ok: false, error: 'Recipient Nation ID must be a positive integer.' };
  }

  const body = new URLSearchParams({
    key: apiKey,
    to: String(params.toNationId),
    subject: params.subject.slice(0, 50),
    message: params.message,
  });

  try {
    const res = await fetch(PNW_SEND_MESSAGE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 429) {
      return {
        ok: false,
        error: 'Politics & War rate limit reached while sending message. Please try again in a minute.',
      };
    }
    if (!res.ok) {
      return { ok: false, error: `Politics & War messaging returned HTTP ${res.status}.` };
    }

    const json = (await res.json()) as {
      success?: boolean;
      general_message?: string | string[];
    };

    if (json.success === true) {
      return { ok: true };
    }

    const msgText = Array.isArray(json.general_message)
      ? json.general_message.join(' ')
      : String(json.general_message ?? 'Unable to send in-game verification message.');

    const selfMessageBlocked = /cannot send a message to yourself/i.test(msgText);
    return {
      ok: false,
      selfMessageBlocked,
      error: msgText,
    };
  } catch (err) {
    return { ok: false, error: sanitizeApiError(err) };
  }
}
