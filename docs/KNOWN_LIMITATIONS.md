# Known limitations

1. **Benchmarks are TRI proxies, not official TRI series.** Index fund NAVs (Direct Growth) stand in for the
   TRI; they trail it by the fund's expense ratio and tracking error. NSE's TRI history has no documented
   API or licence for automated use.
2. **Short-duration debt has no index benchmark**; the category median is used and labelled.
3. **Category figure is a median of today's category members**, so funds that closed or merged are missing
   (survivorship bias), and at most 40 peers are sampled.
4. **Market strip is price-return** (Yahoo), labelled as such; Smallcap 100 is measured with the Zerodha Nifty Smallcap 100 ETF's daily NAV (153837) because Yahoo's series is unusable. Small-cap funds are compared with their stated benchmark, Nifty Smallcap 250.
5. **mfapi.in is unofficial** (no SLA); AMFI is used for identity and the scheme list.
6. **Fund-level returns only.** Meera's personal SIP XIRR needs her transactions, which v1 does not store.
7. **IDCW options are refused** rather than supported (their NAV falls on payouts).
8. **Public site.** Anyone with the link can view and also edit the fund list or trigger runs. An optional
   single passcode can lock it; there are no per-user accounts.
9. **`market_news` table is created but not yet written**; headlines live inside each report.
10. **Merger detection is a watcher, not a certainty**: it flags name/category changes and missing codes from
    AMFI's daily list and news keywords, marked "found automatically, not confirmed".
11. **Gemini** needs a key from the owner; without it a deterministic template writes the sentences.
12. The brief's 18-table schema is covered by 12 tables plus code-level configuration (see DATA_DICTIONARY).

## Five most valuable next improvements
1. Personal SIP cash flows and XIRR (import a CAS statement).
2. Rolling 1-year and 3-year returns vs benchmark, and drawdown, on the fund page.
3. Official TRI data (licensed feed) to replace the index-fund proxy.
4. Tracking difference/error for the index fund; duration and credit view for the debt fund.
5. Email or WhatsApp delivery of the Saturday report with a one-tap link.
