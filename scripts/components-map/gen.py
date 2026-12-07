# Components Map generator (docs/COMPONENTS_MAP.svg), in the course format ("AI and its Application",
# Mesa): actors, the six components as a numbered workflow (Trigger, Input, Context, Processing, AI,
# Output), tools chosen last, the System / AI / Human split with the human boundary (the Cut), the
# human-in-the-loop level and maker-checker, and a "why each choice" box.
# Edit the content here when the build changes, then:
#   python3 scripts/components-map/gen.py docs/COMPONENTS_MAP.svg
#   node scripts/components-map/render.mjs docs/COMPONENTS_MAP.svg docs/COMPONENTS_MAP.png
# test/unit/components-map.test.ts checks the sections and that every file named on the map exists.
import html
import sys
import textwrap

W = 2000
out = []
INK, MUTED, LINE, BG, PAPER = '#111111', '#4d4d48', '#8a8a82', '#fafaf7', '#ffffff'
BLUE, RED, GREEN = '#1d4ed8', '#d7261e', '#1f7a3a'
FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "'SFMono-Regular', Menlo, Consolas, monospace"


def esc(s):
    return html.escape(s, quote=True)


def text(x, y, s, size=13, weight='normal', fill=INK, anchor='start', italic=False, mono=False):
    st = ' font-style="italic"' if italic else ''
    fam = f' font-family="{MONO}"' if mono else ''
    out.append(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}"{st}{fam}>{esc(s)}</text>')


def wrap(s, px, size=13):
    return textwrap.wrap(s, max(8, int(px / (size * 0.52))))


def rect(x, y, w, h, fill=PAPER, stroke=LINE, sw=1.0, rx=4, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ''
    out.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')


def arrow(x1, y1, x2, y2, color=MUTED, dash=None, sw=1.8):
    d = f' stroke-dasharray="{dash}"' if dash else ''
    mk = 'ahr' if color == RED else 'ah'
    out.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{color}" stroke-width="{sw}" marker-end="url(#{mk})"{d}/>')


def bullets(x, y, w, items, size=12.5, gap=16.5, fill='#33332f'):
    """Wrapped bullet list; returns the y after the last line."""
    for it in items:
        lines = wrap(it, w - 14, size)
        for i, l in enumerate(lines):
            if i == 0:
                text(x, y, '•', size=size, fill=fill)
            text(x + 12, y, l, size=size, fill=fill)
            y += gap
    return y


out.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="__H__" viewBox="0 0 {W} __H__" font-family="{FONT}">')
out.append("<title>Components Map: Mutual Feeling</title>")
out.append('<defs>'
           f'<marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{MUTED}"/></marker>'
           f'<marker id="ahr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{RED}"/></marker>'
           '</defs>')
out.append(f'<rect x="0" y="0" width="{W}" height="__H__" fill="{BG}"/>')

# ---------------------------------------------------------------- header
text(32, 44, "Components Map: Mutual Feeling", size=26, weight='bold')
text(32, 70, "The job: every Saturday, in under two minutes, Meera knows whether each of her five funds is doing its job and whether she needs to act.", size=14, fill=MUTED)
text(32, 90, 'Her real question: "Is my fund bad, or is the market bad?"  Every number is computed by rules; the AI only turns those numbers into plain sentences.', size=14, fill=MUTED)

# ---------------------------------------------------------------- actors
AY = 108
rect(24, AY, W - 48, 112, fill='#f1f1ec', stroke='#cfcfc8')
text(40, AY + 24, 'ACTORS', size=13, weight='bold', fill=MUTED)
actors = [
    ('Meera', 'Investor, owns every decision', 'Reads the Saturday note, adds or removes a fund, writes notes, rules and decisions, confirms what was found.'),
    ('Vercel Cron', 'Scheduler', 'Starts the daily job at 01:00 and the Saturday job at 08:00 IST, with a secret key.'),
    ('Builder', 'Owns the pipeline', 'Sets thresholds and benchmarks, loads fund holdings files, runs the replay and the AI eval.'),
    ('Publishers', 'Outside data, read only', 'AMFI, mfapi.in, Yahoo, news sites and the fund houses publish what the system reads.'),
]
aw = (W - 48 - 32 - 3 * 16) / 4
for i, (name, role, desc) in enumerate(actors):
    x = 40 + i * (aw + 16)
    rect(x, AY + 34, aw, 68, fill=PAPER, stroke=INK)
    text(x + 12, AY + 53, name, size=14, weight='bold')
    text(x + 12 + len(name) * 8.4 + 8, AY + 53, role, size=12.5, fill=MUTED, italic=True)
    for j, l in enumerate(wrap(desc, aw - 24, 12.5)[:3]):
        text(x + 12, AY + 72 + j * 15, l, size=12.5, fill='#33332f')

# ---------------------------------------------------------------- six components, three flows
STEPS = ['1 · TRIGGER', '2 · INPUT', '3 · CONTEXT', '4 · PROCESSING', '5 · AI', '6 · OUTPUT']
SUB = ['What starts it', 'What comes in', 'What it needs to judge', 'Rules, no AI', 'Language only', 'What Meera gets']
LX = 24 + 150  # flows start after the row label
GAP = 34
BW = (W - 24 - LX - 5 * GAP) / 6
xs = [LX + i * (BW + GAP) for i in range(6)]
HY = 244
for i, s in enumerate(STEPS):
    fill = '#e8eefc' if i == 4 else '#ececE6'
    rect(xs[i], HY, BW, 46, fill=fill, stroke=BLUE if i == 4 else INK, sw=1.5)
    text(xs[i] + BW / 2, HY + 21, s, size=15, weight='bold', anchor='middle', fill=BLUE if i == 4 else INK)
    text(xs[i] + BW / 2, HY + 38, SUB[i], size=12, anchor='middle', fill=MUTED, italic=True)

flows = [
    ('A', 'Saturday report', 'Main flow, weekly', [
        ['Vercel Cron, Saturday 08:00 IST', 'Or Meera presses "Write this week\'s report"'],
        ['Price (NAV) history of her 5 funds', 'Up to 40 similar funds per category (AMFI)', 'Index moves: Nifty 50, Midcap 150, Smallcap', 'This week\'s market headlines'],
        ['Benchmark for each fund, with any stand-in named', 'Noise band and the watch rule (behind peers 3 of 4 weeks)', 'Last 4 to 12 weeks and last Saturday\'s report', 'Her SIP amounts, rules and check-back dates'],
        ['Week, month, year-to-date returns', 'Split each move: market, segment, this fund', 'Watch list and one of three labels', 'What changed since last Saturday', 'Check every AI number; else a fixed template'],
        ['Gemini Flash rewrites the computed facts as 3 plain sentences per fund and the reason in plain words', 'Cannot change a number or the label; hedges headlines', 'Without a Gemini key the checked template writes the report'],
        ['Report and history pages: label first, what changed, 3 sentences per fund, not-advice line', 'Saved in Supabase for next week\'s comparison', 'Optional Telegram note (needs a bot token)'],
    ]),
    ('B', 'Daily check', 'Prices and blind spots', [
        ['Vercel Cron, daily 01:00 IST, after AMFI publishes'],
        ['Latest price of each fund', 'AMFI\'s full scheme list', 'News search per fund for event words'],
        ['Six blind spots the numbers cannot see', 'Fixed keyword topics: manager change, merger, suspension, limits, downgrade, benchmark change'],
        ['Save the day\'s price', 'Compare her schemes with AMFI\'s list', 'Match headlines that name the fund and a topic'],
        ['No AI in this flow: matches are literal, so each one can be checked'],
        ['Items marked "Found automatically, not confirmed"', 'Blind-spot status on each fund page: found, nothing found, or not checked'],
    ]),
    ('C', 'Meera changes her funds', 'Booklet requirement 10', [
        ['Meera types a scheme code on the Funds page', 'Or writes a note, rule or decision'],
        ['The scheme code, SIP amount, or her note with a reason'],
        ['Growth options only; IDCW refused', 'Benchmark map and category rules'],
        ['Check the code live on mfapi.in', 'Show name, category, price and benchmark before saving'],
        ['No AI: the check is exact'],
        ['Fund saved or removed; history kept', 'Next Saturday\'s report includes it', 'Every change listed in the public edit log'],
    ]),
]
y = HY + 62
for fi, (tag, title, sub, cells) in enumerate(flows):
    # heights per row
    hs = []
    for i, items in enumerate(cells):
        n = sum(len(wrap(it, BW - 30, 12.5)) for it in items)
        hs.append(22 + n * 16.5 + 6)
    label_h = 50 + len(wrap(title, 110, 14)) * 17 + 4 + len(wrap(sub, 110, 12)) * 15 + 6
    rh = max(max(hs) + 4, label_h)
    # row label
    rect(24, y, 136, rh, fill=INK if fi == 0 else '#33332f', stroke=INK)
    text(38, y + 30, f'Flow {tag}', size=13, weight='bold', fill='#ffffff')
    for j, l in enumerate(wrap(title, 110, 14)):
        text(38, y + 50 + j * 17, l, size=14, weight='bold', fill='#ffffff')
    for j, l in enumerate(wrap(sub, 110, 12)):
        text(38, y + 50 + len(wrap(title, 110, 14)) * 17 + 4 + j * 15, l, size=12, fill='#e0e0da', italic=True)
    for i, items in enumerate(cells):
        is_ai = i == 4
        no_ai = is_ai and items[0].startswith('No AI')
        rect(xs[i], y, BW, rh, fill='#eef3ff' if is_ai and not no_ai else PAPER, stroke=BLUE if is_ai and not no_ai else LINE, sw=1.4 if is_ai else 1)
        bullets(xs[i] + 12, y + 24, BW - 16, items, fill=MUTED if no_ai else '#33332f')
        if i < 5:
            arrow(xs[i] + BW + 3, y + rh / 2, xs[i + 1] - 4, y + rh / 2)
    if fi == 0:
        # the AI's text goes back to the number checker
        arrow(xs[4] - 4, y + rh / 2 + 26, xs[3] + BW + 3, y + rh / 2 + 26, color=RED)
        text(xs[3] + BW + GAP / 2, y + rh / 2 + 44, 'check', size=11, fill=RED, anchor='middle', italic=True)
    y += rh + 14
FLOW_END = y

# ---------------------------------------------------------------- tools, chosen last
TY = FLOW_END + 4
rect(24, TY, W - 48, 64, fill=PAPER, stroke=INK)
text(40, TY + 22, 'TOOLS', size=13, weight='bold')
text(92, TY + 22, 'chosen last, once the six components were settled', size=12.5, fill=MUTED, italic=True)
tools = [
    ('Vercel Cron + Next.js 16 on Vercel', 'vercel.json'),
    ('Supabase Postgres', 'db/schema.sql'),
    ('mfapi.in', 'lib/sources/mfapi.ts'),
    ('AMFI NAVAll', 'lib/sources/amfi.ts'),
    ('Yahoo chart API', 'lib/sources/indices.ts'),
    ('finlight, GNews, Google News RSS', 'lib/sources/news.ts'),
    ('Gemini Flash', 'lib/gemini.ts'),
    ('Telegram (optional)', 'lib/telegram.ts'),
]
tw = (W - 48 - 32) / len(tools)
for i, (t, f) in enumerate(tools):
    x = 40 + i * tw
    text(x, TY + 42, t, size=12.5, weight='bold')
    text(x, TY + 57, f, size=11, fill=BLUE, mono=True)

# ---------------------------------------------------------------- system / AI / human split, with the boundary
SY = TY + 64 + 18
SH = 22 + 30 + 6 * 18 + 14
cw = (W - 48 - 2 * 16) / 3
split = [
    ('WHAT THE SYSTEM DOES', INK, PAPER, [
        'Fetches prices, peers, index moves and headlines on a schedule',
        'Computes every return, comparison and split by fixed rules',
        'Sets the label by rules: the same facts always give the same answer',
        'Writes "what changed" and checks every number the AI writes (to 0.01)',
        'Sends the note; files what the watcher finds, unconfirmed',
    ]),
    ('WHERE AI ADDS VALUE', BLUE, '#eef3ff', [
        'Turns the computed facts into three plain sentences per fund',
        'Rewords the label\'s reason without changing a number',
        'Writes a one-line headline for the week',
        'Maker-checker: Gemini is the maker of the words; code is the checker of the numbers, with one retry and then a fixed template',
    ]),
    ('WHAT STAYS HUMAN', RED, '#fff6f5', [
        'Meera decides whether to do anything; the system never says buy, sell, switch or redeem',
        'She confirms or ignores each item found automatically',
        'She adds or removes funds and writes her own rules',
        'Every decision in her journal needs her own reason',
        'The builder owns the thresholds and the run log',
    ]),
]
for i, (h, col, fill, items) in enumerate(split):
    x = 24 + i * (cw + 16)
    rect(x, SY, cw, SH, fill=fill, stroke=col, sw=1.6)
    text(x + 16, SY + 26, h, size=14, weight='bold', fill=col)
    bullets(x + 16, SY + 52, cw - 28, items, size=13, gap=18)

# The Cut: the human boundary between the AI column and the human column
cx = 24 + 2 * (cw + 16) - 8
out.append(f'<line x1="{cx:.1f}" y1="{SY - 10}" x2="{cx:.1f}" y2="{SY + SH + 10}" stroke="{RED}" stroke-width="3" stroke-dasharray="10 6"/>')
BY = SY + SH + 26
text(32, BY, 'HUMAN BOUNDARY (THE CUT)', size=14, weight='bold', fill=RED)
cut = ('The automation stops at information. The highest risk (checks 7 and 8 in BRIEF) is Meera acting on a wrong number or an invented reason, '
       'so numbers never come from the AI, the label never comes from the AI, and nothing is bought or sold for her. '
       'Human-in-the-loop level: L2 Prepare for the report text (AI drafts, code checks), L3 Approve for anything found automatically '
       '(stays "not confirmed" until she confirms), and the action itself stays with Meera. The site has no login; its write routes are open by design.')
for i, l in enumerate(wrap(cut, W - 300, 13.5)):
    text(270, BY + i * 18, l, size=13.5)

# ---------------------------------------------------------------- why each choice
WY = BY + 3 * 18 + 16
why_rect_at = len(out)
text(40, WY + 26, 'WHY EACH CHOICE', size=14, weight='bold')
why = [
    'Rules before AI: the label and every number come from code, so the same week always gets the same answer and every answer can be traced to a rule.',
    'Three-way split (market, segment, this fund): answers "fund or market?" directly, which a single return number cannot.',
    'Median of up to 40 similar funds from AMFI: the real category, and one odd fund cannot move it.',
    'Index fund price as the benchmark: net of costs with dividends reinvested, fairer than a price index; any stand-in is named in the note.',
    'Gemini Flash only rephrases (exam rule); the number checker and the template mean a report always ships and nothing is invented.',
    '"What changed" first: most Saturdays nothing changes, so a quiet week reads in seconds instead of 15 sentences.',
    'Keyword watcher instead of AI: literal, checkable matches on public sources; low confidence and unconfirmed by design.',
    'Supabase Postgres: one managed database, row-level security on every table, no public keys in the browser. Telegram is optional.',
    'Label replay over 64 past Saturdays: measures whether the watch flag carried information before anyone relies on it.',
    'Three flows, one map: the report, the daily check and her own edits are separate triggers, so each can fail without stopping the others.',
]
colw = (W - 48 - 48) / 2
yy = [WY + 52, WY + 52]
for i, w in enumerate(why):
    c = i % 2
    yy[c] = bullets(40 + c * (colw + 16), yy[c], colw, [w], size=13, gap=18) + 4

why_end = max(yy) + 6
out.insert(why_rect_at, f'<rect x="24" y="{WY:.1f}" width="{W - 48}" height="{why_end - WY:.1f}" rx="4" fill="{PAPER}" stroke="{INK}" stroke-width="1"/>')
H = int(why_end + 24)
out.append('</svg>')
open(sys.argv[1], 'w').write('\n'.join(out).replace('__H__', str(H)) + '\n')
print('ok', 'flows end', round(FLOW_END), 'canvas', W, H)
