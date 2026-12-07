# Mutual Feeling: five-minute walkthrough

Open https://mutual-feeling.vercel.app before recording. Times are targets.

## 0:00 – 0:30 · The problem
- "Meera has five mutual funds. Every Saturday she wants one answer: is my fund bad, or is the market bad?"
- Show the opening page: the label at the top is the whole answer in one line.

## 0:30 – 1:30 · The Saturday report (`/`)
- Point at the overall label and its one-line reason.
- Open one fund card. Read the three sentences: this week, month and year so far; benchmark vs similar funds; whether the move was market-wide or fund-specific.
- Point at the numbers beside the sentences: "every number here is computed by code. The writer can't change one, and every number in the text is checked against these."
- Note the data date and any caveat (for example a stand-in benchmark is named).

## 1:30 – 2:15 · History (`/history`)
- Twelve weeks per fund: fund vs benchmark vs category median.
- "This is how the 'behind peers 3 of 4 weeks' watch rule is decided: by rules, not by the AI."

## 2:15 – 3:15 · Fund management (`/funds`)
- Type a scheme code, e.g. `118989`. Show the live preview: name, category, latest NAV and benchmark, read from mfapi.in before saving.
- Try `120717` (an IDCW plan): refused with a plain explanation. Try `abc`: refused.
- Mention: removing a fund keeps its history; adding one is included in the next report.
- *(If you add a fund in the demo, remove it afterwards.)*

## 3:15 – 3:45 · Trust: edit log (`/edits`)
- "The site is open, so every change is recorded: when, what, the result and roughly where from." Show the entries.

## 3:45 – 4:30 · Under the hood
- Show `docs/COMPONENTS_MAP.png`: data providers → analytics engine → assessment rules → Gemini (language only) → Supabase.
- `/api/health`: database is Supabase, last runs, freshness flags, which keys are present (values never shown).
- Mention the tests: returns, benchmarks and peers checked against an independent recalculation (`docs/QA_AUDIT_REPORT.md`).

## 4:30 – 5:00 · Honest close
- "AI writes the words; rules make the call. In production the template writes the report until a Gemini key is added, so nothing is invented."
- "Not investment advice: the decision always stays with Meera."

## Before recording
- Check `/api/health` shows `ok: true` and a recent run.
- If a Gemini key has been added, press "Write this week's report" on `/funds` first so the report is in Gemini's words.
