# Future work

What the tracker does not do yet, in the order it would be built, and what it deliberately will not do.
Each item keeps the same rules as the rest of the system: information only, every number computed in code,
Gemini Flash only for language, free infrastructure.

## Recently added

- **What changed since last Saturday** (`lib/weekDiff.ts`): the note opens with the label and a short list of
  changes, so a quiet week reads in seconds. The three sentences per fund are unchanged.
- **Blind-spot watcher** (`lib/sentinel.ts`): a daily check of AMFI's scheme list and a per-fund news search.
  On its first run it found the Franklin Templeton notices of 17 and 19 May 2026 (limits on new money into
  two overseas schemes) and 13 July 2026 (fresh SIP and STP registrations suspended).
- **Label replay** (`lib/replay.ts`, [REPLAY.md](REPLAY.md)): 64 past Saturdays rebuilt from price history.

## Next

1. **A fairer comparison group for the overseas fund of funds.** The replay shows the Franklin U.S.
   Opportunities fund on the watch list in 36 of 52 weeks, because AMFI's overseas category mixes US, China
   and gold funds. Narrowing its peers to US equity funds would make its flag meaningful.
2. **Correct benchmark labels.** Use the index the fund house states for each fund, and show the rupee's
   part of the overseas fund's move separately from the US market's part.
3. **Holdings matched by ISIN.** Cross-fund overlap is matched by name today, so the same company spelled
   differently by two fund houses is not counted as shared. The ISIN is already in every holdings file.
4. **Check-back reminders.** When a decision's check-back date arrives, send Meera her own reason and what the
   fund has done since.
5. **One-year and three-year rank against similar funds.** Weekly gaps are mostly within the noise band, so a
   longer view answers "is my fund bad?" better.
6. **Which part of the fund.** Sector-level attribution against the benchmark, from the stored holdings.
7. **Personal returns.** An estimated SIP ledger and personal return from her instalment schedule.
8. **Proof with readers.** A cold-read test with non-finance SIP investors and a timed manual check, to
   replace the two assumed numbers in [TEN_X.md](TEN_X.md).

## Before wider use

- Accept the "send to Telegram" option only from the scheduled job, cap request sizes, and rate-limit the open
  write routes.
- Keep Meera's notes, journal and SIP amounts out of public pages.
- A missed-run alarm for the two scheduled jobs, and a nightly encrypted database backup.

## Deliberately not planned

- **Buy, sell or switch suggestions, goal tracking or tax-timing prompts:** these cross from information into
  investment advice.
- **Reassurance during falls** ("stay invested"): a one-sided nudge is also advice.
- **AI-written explanations of why the market moved:** headlines conflict, so the note only says what
  headlines point to.
- **Getting around a website's bot protection** to read a disclosure: if a fund house blocks automated reads,
  its file is loaded by hand.
