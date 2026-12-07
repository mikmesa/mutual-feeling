# 10x scorecard: Meera's Mutual Fund Performance Tracker

Method: ten-x-anything. Every number below is either measured in the live run (marked LIVE) or an assumption (marked ASSUMED). Nothing assumed is claimed as fact.

## 1. User, job, situation
For Meera, a retail investor holding five mutual funds, on a Saturday morning, the tracker delivers a short plain-language report that says whether each fund is doing its job and whether she needs to act, versus checking five fund pages by hand.

## 2. Current alternative
Open AMC sites, Value Research or a broker app for each of five funds, read raw NAV or a return table, guess whether it is the fund or the market. Or do nothing and look at it when worried.
Baseline evidence quality: LOW. The booklet describes the persona but gives no measured time. Weekly active time, error rate and anxiety are ASSUMED until measured (plan in section 8).

## 3. Core friction
A fund return alone does not answer her real question: "Is my fund bad, or is the market bad?" The raw number is available everywhere. The attribution is not.

## 4. 10x hypothesis
We believe a Saturday report that splits each fund's move into market, segment and fund-specific parts, against the stated benchmark and the category median, moves "time to a confident hold or review decision" from a long, uncertain weekly check to under two minutes of reading, because the market-versus-fund question is answered for her.

One breakthrough dimension: **decision confidence per minute of attention.** Supporting: active time, number of places visited, correctness. Guardrails below.

## 5. Dimension profile (against the alternative, ASSUMED scores, never averaged)
| Dimension | Score | Why |
|---|---|---|
| Outcome (answers "fund or market?") | 5x | Three-way attribution, persistence rule (3 of last 4 weeks or YTD gap) |
| Time to value | 5x | Report arrives unprompted, one screen, three sentences a fund |
| Effort | 10x | Zero collection; add or remove a fund by scheme code |
| Quality of data | 2x | Date-aligned NAV (on or before), Growth plans only, peers from AMFI NAVAll |
| Reliability | 2x | Fallbacks exist; Yahoo 429 seen in the live run (LIVE) |
| Confidence | 2x | Number-checker validator; deterministic label; AI only rewrites |
| Recovery | 2x | Template fallback if the model fails |
| Economics | 5x | Free public APIs, one flash-class model call per report |
| Accessibility | 1x | Plain language, no screen-reader testing beyond Lighthouse 98 to 100 (LIVE) |

Profile: 10x effort; 5x outcome, time and cost; 2x data, reliability, confidence; 1x accessibility. Weakest: reliability of market-context data.

## 6. Proof gates
| Gate | Status | Evidence |
|---|---|---|
| Desire | Partial | Persona and brief exist; no observed workaround time measured |
| Use | Partial | Live run on five funds, numbers matched independent mfapi check to two decimals (LIVE). Not tested with a cold reader |
| Pull | Not observed | No user has chosen it over the old way |
| Lasting value | Not observed | Needs 12-week backfill replay and several live weeks |

## 7. Guardrails and fail thresholds
| Floor | Threshold | How checked |
|---|---|---|
| Number accuracy | 100% of figures in the report traced to the data (no model-invented number) | reportValidator on every report |
| Data freshness | NAV date shown; stale beyond 3 business days flagged, never silent | pipeline check |
| Benchmark honesty | Proxy always named (e.g. Smallcap 250 for Smallcap 100) | benchmarks.js notes in the report |
| Not advice | Report states it is information, not personal advice; closing line is one of the three fixed labels with a specific reason | template and prompt |
| Plan mismatch | Growth only; IDCW rejected at add time | add-fund validation |
| Failure recovery | Model failure falls back to template, report still sent | pipeline test |
| Secrets | Service-role key and Gemini keys server-side only | env audit |
| Work moved elsewhere | Add/remove by scheme code takes under one minute; no manual weekly step | form test |

Reject the 10x claim if any floor fails, or if Meera must re-verify the numbers herself.

## 8. Cheapest next evidence (in order)
1. **Backfill replay. DONE 2026-10-17 (LIVE, reconstructed).** `npx tsx scripts/replay-labels.ts --weeks 52 --horizon 12` rebuilt 64 Saturdays (2025-08-01 to 2026-10-16) from NAV history in memory and ran the same label rules. Full tables: [REPLAY.md](REPLAY.md). Findings:
   - The label said "One fund worth watching" in 47 of 64 weeks, "Consider reviewing your allocation" in 11 and "No action needed" in 6. It is rarely quiet.
   - The Franklin overseas FoF was on watch in 36 of 52 scored weeks. Its peer group (overseas FoFs) mixes US, China and gold funds, the limitation already listed in BRIEF, so its flag is close to always on.
   - Does a flag carry information? Over the next 12 weeks, flagged fund-weeks kept trailing peers 65% of the time (31 of 48) against 48% for unflagged ones (102 of 212). Most of that gap is the FoF; for HDFC Mid Cap it was 42% flagged against 50% unflagged, no better than chance in this year.
   - Caveats: one year, five funds, today's peer list (survivorship), so this is evidence for Use, not proof of Lasting value. Thresholds were not changed to fit this history.
2. **Cold-read test.** Three people who did not build it read one report for two minutes, then answer "what would you do?" Compare with the same five funds on a factsheet site. Measure time and whether answers match the label. Evidence for Use.
3. **Baseline timing.** Time yourself doing the manual weekly check for the same five funds, once. Replace the ASSUMED baseline with a real number.
4. **Two live Saturdays.** Cron runs unattended; check no manual intervention. Evidence for Pull and reliability.

## 9. Verdict
**Promising, not proven.** Engine correctness is verified (LIVE). Desire, pull and lasting value are unobserved.

Evidence-grade statement (current):
For five-fund retail holders, report accuracy matched an independent mfapi check to two decimals on three funds and the live run completed for all five (LIVE); guardrails for number tracing, plan filter and fallback held in test; no behavioural proof yet, no period observed.
