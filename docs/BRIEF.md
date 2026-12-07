# Automation brief: Meera's Mutual Fund Tracker

Evidence below is quoted or paraphrased from the problem statement as captured in `docs/SPEC.md` section 0 (the booklet requirements) and from the live data spike in section 1. Where something is our design choice rather than the booklet, it says so.

## Why

**Pain.** Meera holds five mutual funds of five different types (large-cap index, mid-cap, small-cap, short-duration debt, an international fund of funds). Each week she sees numbers move but cannot tell whether a fall is the whole market, her part of the market, or one fund going wrong. To answer that by hand she would have to look up five NAVs, work out week, month and year-to-date returns, find each fund's benchmark and category average, and read the week's market news. She does not do it, so she either worries about every red week or ignores a fund that is genuinely slipping.

**User.** Meera, a non-finance reader who invests through monthly SIPs. She wants a plain answer, not a dashboard of ratios.

**Outcome.** Every Saturday morning she gets one short report: three plain sentences per fund (how it did, how that compares with its benchmark and similar funds, and whether the gap looks market-wide or fund-specific), then one overall call from exactly three options: "No action needed", "One fund worth watching" or "Consider reviewing your allocation", with a specific reason. Weekly snapshots are kept so a trend over several weeks is visible, and she can add or remove a fund by scheme code on the website.

**Journey today.**
1. Opens an app or AMFI site and looks up each fund's NAV.
2. Tries to remember last week's NAV; usually cannot, so has no week-on-week number.
3. Does not know which index each fund should be compared with, or what "category average" means in practice.
4. Reads a few headlines that may contradict each other ("ends eight-week losing streak" and "falls for sixth straight week" were both live in the spike).
5. Decides on gut feel, or does nothing.

## The nine checks

| Check | Answer | Evidence |
| --- | --- | --- |
| 1. Problem is real | Yes | The booklet asks for exactly this comparison: returns per fund "compared with its stated benchmark index and its category average" and a judgement of whether the move is market-wide. Without it Meera cannot separate a market fall from a weak fund. |
| 2. Workflow repeats | Yes | NAVs change every business day and the booklet requires a daily fetch and a report "every Saturday". Same five funds, same steps, every week. |
| 3. Input available | Yes | mfapi.in returns full NAV history for each scheme (3,392 points for UTI Nifty 50 Index Direct); AMFI NAVAll.txt lists about 1,600 direct-growth schemes for peer groups; Google News RSS works without a key. Yahoo index levels are best-effort (it answered 429 during our build), so index fund NAVs from mfapi are the fallback. |
| 4. Output available | Yes | A fixed output shape: three sentences per fund plus one of three labels and a reason, delivered on the web page and by Telegram, stored in the database (Neon Postgres). |
| 5. Impact measurable | Yes | Time Meera spends checking funds (target: reading one report, under two minutes); whether a "watch" fund keeps lagging in later weeks (stored snapshots let us check the call); report delivered every Saturday (run log). |
| 6. ROI worth it | Yes | All data sources are free; Gemini Flash is the only model and costs cents per week; Vercel Hobby and Neon free tiers cover two crons and a few hundred rows a month. The alternative is Meera doing an analyst's work by hand or not at all. |
| 7. Failure risk okay | Yes, with guards | Worst case is a wrong number or an invented reason making her act. Guards: every number is computed in code, not by the model; a code validator rejects any number in the text that is not in the input (within 0.01), any jargon, and any buy, sell or redeem wording; one retry, then a deterministic template. Proxies and stale data are named in the report. |
| 8. Judgment protected | Yes | The system never recommends buying or selling. The label is set by fixed rules (spec 3.6), not by AI. Meera decides what to do; the footer says "This is a plain-language summary of public data, not investment advice." |
| 9. Owner clear | Yes | Meera owns the decision and the fund list (she adds and removes funds). The builder owns the data pipeline, thresholds in `lib/config.ts` and the run log. |

**Gut check.** I would deploy it. In the first month I would watch: whether Gemini needs the template fallback often (validator failures in the `runs` log), whether Yahoo stays down (market strip on index fund NAVs), and whether a fund flagged "watch" keeps trailing its peers in the following weeks.

## The Cut (what the brief asks for that a check stops us building)

- **No buy, sell or switch advice.** The problem asks whether a fund is "worth watching" or the allocation needs a review. Check 8 (judgment protected) stops the system from telling Meera what to trade; the validator rejects buy, sell and redeem.
- **No AI-chosen label.** Gemini rephrases the reason but cannot change the label or any number (check 7). The label comes from rules on four weeks of snapshots.
- **No invented market causes.** News is used only as "headlines point to ..." with at most one headline per fund, because headlines conflict (check 7). We do not ask the model why the market moved.
- **No Nifty Smallcap 100 or Short Duration Debt index we cannot get.** Yahoo's Smallcap 100 series returns one point and no public Short Duration Debt index series exists (check 3). We use Nifty Smallcap 250 and the category median, and say so in the report rather than pretend.
- **No dividend (IDCW) options.** Their NAV drops on each payout and would look like a loss. The add form rejects them.

## Failure risks

| Risk | What happens | Guard |
| --- | --- | --- |
| mfapi or AMFI down | No new NAVs or peers | Use the last stored value, mark it stale with its date; category average reported as "limited peer data" and not attributed on. |
| Yahoo blocked | No index level | Fall back to an index fund NAV for the same index and say so. |
| Gemini wrong or down | Bad or no text | Validator, one retry, then template. `generator` records which one wrote the report. |
| Peer group too small or mixed | Misleading "category average" | Median not mean; at least 5 peers or no attribution; index funds narrowed to the same index. Overseas FoFs are a mixed group (US equity, China, gold miners), which is stated as a limitation. |
| Wrong benchmark | Unfair comparison | Benchmark label, kind and note stored per fund per week; Meera can set an override on the funds page. |
| Survivorship in backfill | Old weeks use today's peer list | Stated in the backfill run note. |
| Telegram key or database URL leaks | Data exposure | Keys only on the server; RLS on every table with no policies; the browser never sees the database connection string. |

## Human boundary and owner

- **Machine does:** fetch NAVs, compute returns, benchmark and category comparisons, attribution, the four-week watch rule and the label; Gemini turns those facts into plain sentences.
- **Human does:** Meera reads the report and decides whether to do anything; she alone adds or removes funds and sets a benchmark override or SIP amount.
- **Owner:** Meera for decisions; the builder for data quality, thresholds and the weekly run log.
