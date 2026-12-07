# Data source research

Checked live on 7 December 2026 from a developer machine. Nothing here grants redistribution rights; the app
shows public data to one owner for personal use and links to sources.

| Need | Source | Status on 2026-12-07 | Use in Mutual Feeling |
| --- | --- | --- | --- |
| Latest NAV, scheme list, plan, option, category | AMFI `https://portal.amfiindia.com/spages/NAVAll.txt` | 200 OK (large file, slow to download) | Official source. Scheme validation, peer universe, blind-spot watcher (name/category changes, missing codes) |
| NAV history | mfapi.in `https://api.mfapi.in/mf/{code}` | 200 OK, UTI Nifty 50 Direct latest NAV dated 04-12-2026 | History for returns and backfill (AMFI's historical download is per-date-range and heavier). Unofficial, no SLA, so it is a provider behind an interface and cross-checked against AMFI's latest NAV |
| Benchmarks (TRI) | NSE Indices (niftyindices.com) | Site reachable; historical TRI is served through an interactive endpoint with no documented API or licence for automated use | **Not used automatically.** Instead, the benchmark is the NAV of a Direct Growth index fund on the same index: dividends reinvested, net of a small expense ratio, so it is a close, conservative stand-in for the TRI. Stated on every report |
| Market strip (Nifty 50, Midcap 150, Smallcap) | Yahoo Finance chart API | 200 OK | **Price index** levels, labelled as price movements. Nifty Smallcap 100 has too few points on Yahoo, so Smallcap 250 is used and labelled |
| News | Configurable: finlight.me, GNews or NewsAPI (keys), publisher RSS and Google News RSS (no key) | RSS works without a key | Headline, publisher, URL, date stored; never treated as proof of cause |
| Writing | Google Gemini API, `gemini-flash-latest` | Needs `GOOGLE_GEMINI_KEY` | Sentences only; every number checked against the input |

## Decisions
- **AMFI first for identity, mfapi for history.** A scheme is accepted only when mfapi returns it; AMFI's daily
  file is used for peers and to detect a scheme that has disappeared, been renamed or changed category.
- **TRI proxy instead of price index for comparisons.** Comparing a fund NAV (dividends reinvested) with a
  price index would make every fund look better than it is by roughly the dividend yield (about 1 to 1.5 points
  a year for the Nifty 50). The index-fund proxy understates the TRI slightly (by its expense ratio, about
  0.1 to 0.3 points a year), which errs on the side of not flattering the fund.
- **Short-duration debt** has no free public benchmark series; the category median is used and labelled
  "category median used as benchmark".
- **International FoF** is compared with an INR index fund on its stated index (S&P 500 or Nasdaq-100), which
  includes currency movement, the right comparison for an Indian investor.
- **Category average** is computed internally from constituent NAVs (see ANALYTICS_METHODOLOGY.md); no
  free official source of historical category averages was found.
