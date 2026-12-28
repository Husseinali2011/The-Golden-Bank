import type { ResourceAmounts, ResourceDefinition, ResourceKey } from './types';

export const RESOURCE_REGISTRY: ResourceDefinition[] = [
  {
    id: 'money',
    gameField: 'money',
    displayName: 'Cash',
    shortName: 'Cash',
    unitLabel: 'USD',
    precision: 2,
    transferSupported: true,
    displayOrder: 1,
    color: '#087F5B',
    isCash: true,
  },
  {
    id: 'coal',
    gameField: 'coal',
    displayName: 'Coal',
    shortName: 'Coal',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 2,
    color: '#475569',
  },
  {
    id: 'oil',
    gameField: 'oil',
    displayName: 'Oil',
    shortName: 'Oil',
    unitLabel: 'bbl',
    precision: 2,
    transferSupported: true,
    displayOrder: 3,
    color: '#334155',
  },
  {
    id: 'uranium',
    gameField: 'uranium',
    displayName: 'Uranium',
    shortName: 'Ura',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 4,
    color: '#16805D',
  },
  {
    id: 'iron',
    gameField: 'iron',
    displayName: 'Iron',
    shortName: 'Iron',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 5,
    color: '#64748B',
  },
  {
    id: 'bauxite',
    gameField: 'bauxite',
    displayName: 'Bauxite',
    shortName: 'Baux',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 6,
    color: '#B45309',
  },
  {
    id: 'lead',
    gameField: 'lead',
    displayName: 'Lead',
    shortName: 'Lead',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 7,
    color: '#52525B',
  },
  {
    id: 'gasoline',
    gameField: 'gasoline',
    displayName: 'Gasoline',
    shortName: 'Gas',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 8,
    color: '#C5A46D',
  },
  {
    id: 'munitions',
    gameField: 'munitions',
    displayName: 'Munitions',
    shortName: 'Muni',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 9,
    color: '#C43E4B',
  },
  {
    id: 'steel',
    gameField: 'steel',
    displayName: 'Steel',
    shortName: 'Steel',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 10,
    color: '#3B82F6',
  },
  {
    id: 'aluminum',
    gameField: 'aluminum',
    displayName: 'Aluminum',
    shortName: 'Alum',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 11,
    color: '#0D9488',
  },
  {
    id: 'food',
    gameField: 'food',
    displayName: 'Food',
    shortName: 'Food',
    unitLabel: 'tons',
    precision: 2,
    transferSupported: true,
    displayOrder: 12,
    color: '#18A77A',
  },
];

export const RESOURCE_MAP: Record<ResourceKey, ResourceDefinition> = Object.fromEntries(
  RESOURCE_REGISTRY.map((def) => [def.id, def])
) as Record<ResourceKey, ResourceDefinition>;

export const NON_CASH_RESOURCES: ResourceDefinition[] = RESOURCE_REGISTRY.filter((r) => !r.isCash);

export const ALL_RESOURCE_KEYS: ResourceKey[] = RESOURCE_REGISTRY.map((r) => r.id);

export const RESOURCE_ALIASES: Record<string, ResourceKey> = {
  cash: 'money',
  money: 'money',
  dollars: 'money',
  usd: 'money',
  coal: 'coal',
  oil: 'oil',
  uranium: 'uranium',
  ura: 'uranium',
  iron: 'iron',
  bauxite: 'bauxite',
  baux: 'bauxite',
  lead: 'lead',
  gas: 'gasoline',
  gasoline: 'gasoline',
  munitions: 'munitions',
  muni: 'munitions',
  steel: 'steel',
  aluminum: 'aluminum',
  aluminium: 'aluminum',
  alum: 'aluminum',
  food: 'food',
};

export function resolveResourceAlias(input: string): ResourceKey | null {
  const normalized = input.trim().toLowerCase();
  return RESOURCE_ALIASES[normalized] ?? null;
}

/** Exact scaled-integer rounding to 2 decimal places (avoids float drift). */
export function roundDecimal(value: number, precision = 2): number {
  const factor = Math.pow(10, precision);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function addExact(a: number, b: number, precision = 2): number {
  const factor = Math.pow(10, precision);
  return (Math.round(a * factor) + Math.round(b * factor)) / factor;
}

export function subtractExact(a: number, b: number, precision = 2): number {
  const factor = Math.pow(10, precision);
  return (Math.round(a * factor) - Math.round(b * factor)) / factor;
}

export function formatMoney(amount: number, showDecimals = true): string {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  });
  return amount < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function formatMoneyCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function formatResourceQty(amount: number, precision = 0): string {
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: Math.max(precision, amount % 1 !== 0 ? 2 : 0),
  });
}

export function summarizeResources(amounts: ResourceAmounts, maxItems = 3): string {
  const entries = ALL_RESOURCE_KEYS.filter(
    (k) => k !== 'money' && Math.abs(amounts[k] ?? 0) > 0
  );
  if (entries.length === 0) return '—';
  const shown = entries.slice(0, maxItems).map((k) => {
    const def = RESOURCE_MAP[k];
    return `${formatResourceQty(Math.abs(amounts[k] ?? 0))} ${def.shortName}`;
  });
  const remainder = entries.length - maxItems;
  return remainder > 0 ? `${shown.join(', ')} +${remainder}` : shown.join(', ');
}

export function createZeroBalances(): Record<ResourceKey, number> {
  return {
    money: 0,
    coal: 0,
    oil: 0,
    uranium: 0,
    iron: 0,
    bauxite: 0,
    lead: 0,
    gasoline: 0,
    munitions: 0,
    steel: 0,
    aluminum: 0,
    food: 0,
  };
}
