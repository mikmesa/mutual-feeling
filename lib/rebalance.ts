// Rebalance worksheet: actual look-through sector weight against Meera's own min and max per sector.
// Reports where each sector sits; it never says what to buy or sell.

import { orZero } from './guards';

const round2 = (x: number): number => Math.round(x * 100) / 100;

export interface SectorTarget {
  sector: string;
  min: number | string;
  max: number | string;
}

export type Targets =
  readonly SectorTarget[] | Readonly<Record<string, { min: number | string; max: number | string }>>;

export interface RebalanceRow {
  sector: string;
  actual: number;
  min: number;
  max: number;
  status: 'over' | 'under' | 'within';
  gap: number;
}

function isTargetList(t: Targets | null | undefined): t is readonly SectorTarget[] {
  return Array.isArray(t);
}

function normTargets(targets: Targets | null | undefined): { sector: string; min: number; max: number }[] {
  const list: SectorTarget[] = isTargetList(targets)
    ? [...targets]
    : Object.entries(targets ?? {}).map(([sector, t]) => ({ sector, ...t }));
  return list.map((t) => {
    const min = Number(t.min);
    const max = Number(t.max);
    if (!t.sector || !Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min)
      throw new Error(`target for "${t.sector}" needs numbers with 0 <= min <= max`);
    return { sector: t.sector, min, max };
  });
}

/**
 * rebalance({ lookThrough, targets }) -> [{ sector, actual, min, max, status, gap }]
 * targets: [{ sector, min, max }] or { [sector]: { min, max } }, in percent.
 * gap: points outside the range (positive over max, negative under min, 0 within).
 */
export function rebalance({
  lookThrough,
  targets,
}: {
  lookThrough?: { sectors?: readonly { sector: string; weight: number }[] } | null;
  targets?: Targets | null;
} = {}): RebalanceRow[] {
  const actualBy = new Map(
    (lookThrough?.sectors ?? []).map((s) => [s.sector.trim().toLowerCase(), s.weight]),
  );
  return normTargets(targets).map((t) => {
    const actual = round2(orZero(actualBy.get(t.sector.trim().toLowerCase()) ?? 0));
    const status = actual > t.max ? 'over' : actual < t.min ? 'under' : 'within';
    const gap = status === 'over' ? round2(actual - t.max) : status === 'under' ? round2(actual - t.min) : 0;
    return { sector: t.sector, actual, min: t.min, max: t.max, status, gap };
  });
}
