# Mutual Feeling: product spec

## The user and the job
Meera, 28, has five active SIPs: a large-cap index fund, a mid-cap fund, a small-cap fund, a short-duration
debt fund and an international fund of funds. She checks NAVs often, especially on weekends, and sends
screenshots to a CA friend once a month. Her app shows absolute returns and NAVs but does not tell her what
the numbers mean.

**Main job:** "When I check my investments, help me understand what is happening, whether my funds are
doing their jobs, whether anything deserves my attention, and whether I need to act."

| Kind | Job | How Mutual Feeling serves it |
| --- | --- | --- |
| Functional | Compare each fund with the right benchmark and its peers | Weekly snapshot: fund vs benchmark vs category median, same windows, actual dates shown |
| Functional | Tell the market from the fund | Three-way split: market = B, segment = C − B, selection = F − C |
| Functional | Spot lasting underperformance | Persistence rule: behind peers in 3 of the last 4 weeks, or well behind them this year |
| Functional | Keep a record | Weekly reports and snapshots are stored and never rewritten |
| Emotional | Less anxiety, fewer impulsive moves | One calm answer per week; one week alone never triggers a review |
| Emotional | Trust | Every number is computed by code; the AI only writes sentences and is checked |
| Social | Explain to a CA | Report shows sources, dates, benchmark used, peer count and versions |

## What it is not
Not a distributor, a trading app, a prediction tool, a news feed or an advice chatbot. It never says buy,
sell or switch.

## Product philosophy
Explain first, contextualise second, recommend an attention level third, never manufacture certainty.

## Screens
- **Access:** public, no sign-in. An optional owner passcode (`APP_PASSCODE`) can switch sign-in on.
- **Saturday report** (`/`): overall answer (or "Inconclusive" when data is incomplete), what changed since
  last week, three sentences per fund, market strip, headlines with links, data caveats, sources.
- **History** (`/history`): 12 weeks per fund, fund vs benchmark vs category, small trend line.
- **Funds** (`/funds`): add by scheme code with a live preview (name, fund house, category, plan, option,
  latest NAV date, benchmark), remove with confirmation, add a removed fund back (history kept).
- **Decide / Signals / Exposure / Withdrawals**: supporting tools carried over from the original repository
  (decision journal, own notes, holdings disclosures, SWP planner). None of them gives advice.
- **How it works** (`/about`): every calculation in plain words.

## The weekly answer
One of: **No action needed**, **One fund worth watching**, **Consider reviewing your allocation**, decided by
fixed rules (see ANALYTICS_METHODOLOGY.md). When the rules would say "No action needed" but data is missing
or stale, the report shows **Inconclusive** and names the gap (rule DQ-1).

## Fund rules
- Growth option only. IDCW options are refused with a plain explanation (their NAV falls on each payout, which
  would look like a loss). This is a deliberate decision, not a missing feature.
- Direct or Regular is read from the scheme itself; peers and benchmark proxies use the same plan type.
- Duplicates are refused; removing keeps history; adding a removed fund back reactivates it and keeps its
  original added date.

## Fund performance vs Meera's returns
All figures are **scheme NAV returns**, not Meera's personal SIP return. Personal XIRR needs instalment dates,
amounts and units, which v1 does not collect. The optional monthly SIP amount is used only to weight the
portfolio view.
