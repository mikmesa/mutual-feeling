// Fixed checklist of things the numbers cannot show. Not a computed signal: a prompt for Meera to look
// at the fund's own factsheet and notices. The list never changes with the data.

export interface BlindSpot {
  id: string;
  label: string;
  why: string;
}

export function blindSpots(
  fund: { shortName?: string | null; name?: string | null } | null | undefined,
  { asOf }: { asOf?: string | null } = {},
): BlindSpot[] {
  const name = fund?.shortName || fund?.name || 'this fund';
  const since = asOf
    ? `since the portfolio was disclosed on ${asOf}`
    : 'since the last disclosure (no disclosure date is loaded)';
  return [
    {
      id: 'manager_change',
      label: 'Fund manager change',
      why: `A new manager can change how ${name} invests, and returns before the change say little about after it.`,
    },
    {
      id: 'aum_flow',
      label: 'Large inflow or outflow in fund size',
      why: `Big changes in assets can make ${name} harder to run, especially in small and mid cap funds.`,
    },
    {
      id: 'credit_event',
      label: 'Rating or credit event in holdings',
      why: `A downgrade or default in a holding of ${name} shows up in the NAV before it shows in any disclosure.`,
    },
    {
      id: 'scheme_notice',
      label: 'Regulatory or scheme notice',
      why: `Changes in category rules, limits on new money or scheme mergers are announced by the fund house, not in NAV data.`,
    },
    {
      id: 'sector_event',
      label: 'Sector event since the disclosure date',
      why: `Holdings are disclosed with a lag; events in its main sectors ${since} are not reflected in the weights shown.`,
    },
    {
      id: 'benchmark_change',
      label: 'Benchmark change',
      why: `If the benchmark of ${name} was replaced, comparisons across the change are not like for like.`,
    },
  ];
}

/** Items the blind-spot watcher (lib/sentinel.ts) checks every day; the rest stay for Meera to check. */
export const AUTO_CHECKED: ReadonlySet<string> = new Set([
  'manager_change',
  'scheme_notice',
  'credit_event',
  'benchmark_change',
]);

export interface CheckedBlindSpot extends BlindSpot {
  status: 'found' | 'clear' | 'not_checked';
  statusText: string;
  found: { date: string; url: string | null }[];
}

/**
 * Adds what the automatic checks found to each checklist item. signals: this fund's signals (any author);
 * only author 'system' ones whose note starts with the item's label count. checkedOn: the day the watcher
 * last ran, or null when it has not run (then nothing is claimed as clear).
 */
export function withChecks(
  spots: readonly BlindSpot[],
  {
    signals,
    checkedOn,
  }: {
    signals: readonly { author?: string; note?: string; signal_date?: string; source_url?: string | null }[];
    checkedOn: string | null;
  },
): CheckedBlindSpot[] {
  return spots.map((b) => {
    const found = signals
      .filter((s) => s.author === 'system' && (s.note ?? '').startsWith(`${b.label}:`))
      .map((s) => ({ date: s.signal_date ?? '', url: s.source_url ?? null }))
      .sort((x, y) => (x.date < y.date ? 1 : -1));
    if (found.length > 0)
      return {
        ...b,
        status: 'found',
        found,
        statusText: `Found ${found.length} item${found.length === 1 ? '' : 's'}, latest dated ${found[0]?.date ?? ''}; see Signals above.`,
      };
    if (AUTO_CHECKED.has(b.id) && checkedOn)
      return {
        ...b,
        status: 'clear',
        found,
        statusText: `Nothing found by the automatic checks (AMFI scheme list, news search) up to ${checkedOn}.`,
      };
    return {
      ...b,
      status: 'not_checked',
      found,
      statusText: AUTO_CHECKED.has(b.id)
        ? 'Not checked automatically yet.'
        : "Not checked automatically: look at the fund house's own factsheet and notices.",
    };
  });
}

/** Namespace default export for the JavaScript app, which imports this module as a default. */
const blindspotsModule = { blindSpots, withChecks };
export default blindspotsModule;
