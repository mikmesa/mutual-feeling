# Analytics methodology

All arithmetic is in code (`lib/`), deterministic and unit tested. Gemini never calculates.
Versions: `calc-2026.12.2`, `rules-2026.12.2` (the audit changes; reports written before 7 Dec 2026 carry `.1`) (stamped on each stored report).

## Dates
- `asOf` = date of the fund's latest NAV. A NAV "on or before" date d is the last NAV dated ≤ d, so weekends
  and holidays use the previous business day. Both the requested date and the actual NAV date are stored
  (snapshot `notes.bases`) and shown.
- Windows: week = asOf − 7 days; month = same day last month (clamped to month end); YTD = last NAV on or
  before 31 Dec of the previous year; also 3 months, 6 months, 1 year, and 3-year CAGR where history allows.
- If the base date is before the first NAV, the window is **Insufficient historical data**, never zero.

## Returns
`Return (%) = (ending NAV / starting NAV − 1) × 100`. CAGR = `(end/start)^(365/days) − 1`.
Example: 100 → 105 is 5.00%.

## Benchmark
Explicit mapping by category (`lib/benchmarks.ts`), overridable per fund on the Funds page.

| Fund type | Benchmark | Series used | Kind |
| --- | --- | --- | --- |
| Large-cap index fund | Nifty 50 TRI | UTI / HDFC Nifty 50 Index Fund NAV (same plan) | index_fund_nav (TRI proxy) |
| Mid-cap | Nifty Midcap 150 TRI | Motilal Oswal / Nippon Midcap 150 index fund NAV | index_fund_nav |
| Small-cap | Nifty Smallcap 250 TRI | Motilal Oswal / Nippon Smallcap 250 index fund NAV | index_fund_nav |
| Short-duration debt | (no free index series) | Category median | category_median |
| International FoF | Stated index (S&P 500 / Nasdaq-100) | INR index fund NAV | index_fund_nav |

Excess return is **fund return − benchmark return, in percentage points**. Fund −3%, benchmark −2% → −1.00
percentage point (not "−1%").

## Category comparison
Peers: AMFI schemes in the same canonical SEBI category, same plan (Direct/Regular), Growth option only,
excluding the fund itself and duplicates; index funds are narrowed to the same index. Up to 40 peers, stable
alphabetical order. Each peer's return is computed over the same windows. The **median** is used as the
category figure (robust to one outlier) and labelled "similar funds (median)"; the mean is also stored.
Minimum 5 peers, otherwise "limited peer data" and no conclusion is drawn from it.
Limitation: peers are today's category members (survivorship bias: closed or merged funds are missing).

## Market vs fund (three-way split)
For a window with fund F, benchmark B, category median C: market = B; segment = C − B; selection = F − C.
Tolerance per asset type: equity 0.75 pp, debt 0.10 pp, overseas 1.0 pp.
- |selection| ≤ tol and |segment| ≤ tol → **broad market** move.
- |selection| ≤ tol and |segment| > tol → **segment-wide** move (that part of the market moved differently).
- |selection| > tol → **fund-specific** (positive or negative). This flags the fund for attention; it does not
  say why. The report may mention possible reasons only from data held (for example lagged NAV for an
  overseas FoF, or a proxy benchmark), and labels them as possible.

## Evidence classes for explanations
Every explanatory statement is one of: **confirmed market fact** (an index or category number we computed),
**plausible contributing factor** (a dated headline in the same segment and week), **possible explanation
needing more evidence**, or **insufficient evidence**. Headlines are never presented as the cause.

## Assessment rules (configurable in `lib/config.ts`)
A fund is **on watch** when selection < −tol in at least 3 of its last 4 weekly snapshots, or its YTD return
is more than 3 pp (equity/overseas) or 0.5 pp (debt) behind its category median (with ≥ 5 peers).
Portfolio label, first match wins:
1. Two or more funds on watch → **Consider reviewing your allocation**.
2. Small cap > 50% of SIP and on watch → **Consider reviewing your allocation**.
3. Portfolio YTD more than 3 pp behind its benchmark mix → **Consider reviewing your allocation**.
4. Exactly one fund on watch → **One fund worth watching**.
5. Otherwise → **No action needed**.
6. **DQ-1:** if step 5 applies but any fund has no snapshot, no returns, a NAV more than 3 days stale, or no
   benchmark comparison, the report is **Inconclusive** and names each gap. No active funds is also
   inconclusive.
A single week can never trigger rule 1 to 4 on its own except through the YTD gap, which is itself a long
window. These are attention levels, not instructions.
