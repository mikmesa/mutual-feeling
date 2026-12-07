// The five seed funds, one per type in Meera's portfolio. Codes verified live on mfapi.in on 2026-10-15
// (latest NAV 14-10-2026 for all five). scripts/seed.ts re-verifies them before writing.

export interface SeedFund {
  readonly scheme_code: number;
  readonly type: string;
  readonly name: string;
}

const SEED_FUNDS: readonly SeedFund[] = [
  { scheme_code: 120716, type: 'Large-cap index', name: 'UTI Nifty 50 Index Fund - Direct Plan - Growth' },
  { scheme_code: 118989, type: 'Mid-cap growth', name: 'HDFC Mid Cap Fund - Direct Plan - Growth Option' },
  {
    scheme_code: 118778,
    type: 'Small-cap',
    name: 'Nippon India Small Cap Fund - Direct Plan - Growth Option',
  },
  {
    scheme_code: 119016,
    type: 'Short-duration debt',
    name: 'HDFC Short Term Fund - Direct Plan - Growth Option',
  },
  {
    scheme_code: 118551,
    type: 'International fund of funds',
    name: 'Franklin U. S. Opportunities Equity Active Fund of Funds - Direct Plan - Growth',
  },
];

export default SEED_FUNDS;
