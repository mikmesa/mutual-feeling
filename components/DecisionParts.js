// Small server-safe pieces shared by the decision-support pages.

export const NOT_ADVICE =
  'Information, not personal advice. This page shows facts, dates and which of your own rules fired. It does not tell you what to do with any fund.';

export function AdviceBanner() {
  return (
    <p className="advice-banner" role="note" data-testid="advice-banner">
      <strong>Not advice.</strong> {NOT_ADVICE}
    </p>
  );
}

const LEVEL_WORD = { fresh: 'Fresh', aging: 'Aging', stale: 'Stale' };

// The word is always there; the colour only repeats it.
export function StalenessBadge({ level, ageDays, asOf }) {
  const word = LEVEL_WORD[level] || 'Stale';
  const days = typeof ageDays === 'number' ? `${ageDays} days old` : 'age unknown';
  return (
    <span
      className={`stale-badge stale-${level || 'stale'}`}
      data-testid="staleness-badge"
      data-level={level || 'stale'}
      title={asOf ? `Disclosed ${asOf}` : undefined}
    >
      {word}, {days}
    </span>
  );
}

export function fundShortName(fund) {
  return String(fund.name || fund.code || '').split(' - ')[0] || String(fund.code);
}

export const ACTION_WORD = {
  continue: 'Continue as is',
  watch: 'Keep watching',
  reduce: 'Reduce the holding',
  exit: 'Exit the fund',
};

export const DIRECTION_WORD = { up: 'Up', down: 'Down', watch: 'Watch' };
