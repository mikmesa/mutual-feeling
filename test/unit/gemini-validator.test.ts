import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { validateReport, extractNumbers, isOneSentence } from '../../lib/reportValidator';
import { generateReport, geminiKeys, _resetKeyIndex } from '../../lib/gemini';
import { buildTemplate } from '../../lib/template';
import { response } from '../fixtures/mockFetch';
import { LABELS, FOOTER } from '../../lib/config';
import { clone, geminiRequest, must, promptOf } from '../helpers';
import type { GeminiRequest } from '../helpers';
import type { ReportDraft, ReportFacts } from '../../lib/types';

const FACTS: ReportFacts = {
  weekEnding: '2026-10-09',
  funds: [
    {
      schemeCode: '118551',
      name: 'Franklin U. S. Opportunities Equity Active Fund of Funds - Direct Plan - Growth',
      shortName: 'Franklin U. S. Opportunities Equity Active Fund of Funds',
      returns: { wow: 1.9, mom: 6.56, ytd: 20.48 },
      benchmark: { label: 'S&P 500', kind: 'index_fund_nav', wow: 2.33, mom: 4.06, ytd: 23.07 },
      category: { median: { wow: 1.52, mom: 0.21, ytd: 19.74 }, peerCount: 40, limited: false },
      attribution: { class: 'broad_market', market: 2.33, segment: -0.81, selection: 0.38 },
      ytdVsPeers: 0.74,
      lagDays: 0,
      caveats: ['benchmark is a proxy'],
    },
    {
      schemeCode: '118989',
      name: 'HDFC Mid Cap Fund - Direct Plan - Growth Option',
      shortName: 'HDFC Mid Cap Fund',
      returns: { wow: -1.25, mom: -5.36, ytd: -2.19 },
      benchmark: { label: 'Nifty Midcap 150', kind: 'index_fund_nav', wow: -0.18, mom: -6.03, ytd: -2.64 },
      category: { median: { wow: -0.21, mom: -5.61, ytd: 1.48 }, peerCount: 32, limited: false },
      attribution: { class: 'fund_specific', market: -0.18, segment: -0.03, selection: -1.04 },
      ytdVsPeers: -3.67,
      lagDays: 0,
      caveats: [],
    },
  ],
  market: [{ label: 'Nifty 50', wow: 0.43, ytd: -13.13 }],
  headlines: [
    {
      title: 'Sensex surges 1,534 points to three-week high as crude prices ease',
      source: 'The New Indian Express',
      date: '2026-10-15',
    },
  ],
  assessment: { label: LABELS.one, reason: 'HDFC Mid Cap Fund is 3.67 points behind its peers this year.' },
};

const GOOD: ReportDraft = {
  funds: [
    {
      schemeCode: '118551',
      sentences: [
        'Franklin U. S. Opportunities Equity Active Fund of Funds was up 1.90% this week, up 6.56% over the month and up 20.48% this year.',
        'It trailed its benchmark, the S&P 500, which was up 2.33%, but beat similar funds at 1.52%.',
        'This looks like a market-wide move, and the benchmark is a proxy.',
      ],
    },
    {
      schemeCode: '118989',
      sentences: [
        'HDFC Mid Cap Fund was down 1.25% this week, down 5.36% over the month and down 2.19% this year.',
        'That was lower than the Nifty Midcap 150 at down 0.18% and similar funds at down 0.21%.',
        'This looks specific to the fund, which was 1.04 points behind similar funds, while headlines point to a Sensex rally of 1,534 points.',
      ],
    },
  ],
  assessment: {
    label: LABELS.one,
    reason: 'HDFC Mid Cap Fund is 3.67 points behind similar funds so far this year.',
  },
  headline: 'A mixed week, with one fund to keep an eye on.',
};

test('number extraction strips %, commas and pp', () => {
  assert.deepEqual(extractNumbers('down -1.25% and 1,534 points, 0.42 pp'), [1.25, 1534, 0.42]);
});

test('sentence counter ignores "U. S." in names and decimals', () => {
  assert.equal(isOneSentence('Franklin U. S. Opportunities was up 1.90% this week.', []), true);
  assert.equal(isOneSentence('It rose. It fell.', []), false);
  assert.equal(isOneSentence('No terminator', []), false);
});

test('validator accepts a correct report', () => {
  const r = validateReport(GOOD, FACTS);
  assert.deepEqual(r.violations, []);
  assert.equal(r.ok, true);
});

test('validator: wrong sentence count and two sentences in one item', () => {
  const a = clone(GOOD);
  must(a.funds[0]).sentences.pop();
  assert.match(validateReport(a, FACTS).violations.join('|'), /expected exactly 3 sentences, got 2/);
  const b = clone(GOOD);
  must(b.funds[1]).sentences[0] = 'HDFC Mid Cap Fund fell 1.25%. It was a weak week.';
  assert.match(validateReport(b, FACTS).violations.join('|'), /sentence 1 is not exactly one sentence/);
});

test('validator: missing fund and wrong fund count', () => {
  const a = clone(GOOD);
  a.funds = a.funds.slice(0, 1);
  const v = validateReport(a, FACTS).violations.join('|');
  assert.match(v, /Expected 2 fund entries, got 1/);
  assert.match(v, /Missing fund 118989/);
});

test('validator: label not allowed, and label different from the rules', () => {
  const a = clone(GOOD);
  a.assessment.label = 'Sell everything';
  assert.match(validateReport(a, FACTS).violations.join('|'), /not one of the three allowed labels/);
  const b = clone(GOOD);
  b.assessment.label = LABELS.none;
  assert.match(validateReport(b, FACTS).violations.join('|'), /decided by rules/);
});

test('validator: a number not in the input (beyond 0.01) is rejected; within 0.01 passes', () => {
  const a = clone(GOOD);
  must(a.funds[1]).sentences[0] =
    'HDFC Mid Cap Fund was down 1.3% this week, down 5.36% over the month and down 2.19% this year.';
  assert.match(validateReport(a, FACTS).violations.join('|'), /number\(s\) 1.3 not found/);
  const b = clone(GOOD);
  must(b.funds[1]).sentences[0] =
    'HDFC Mid Cap Fund was down 1.26% this week, down 5.36% over the month and down 2.19% this year.';
  assert.equal(validateReport(b, FACTS).ok, true);
  const c = clone(GOOD);
  c.headline = 'Markets rose 7% this week.';
  assert.match(validateReport(c, FACTS).violations.join('|'), /Headline: number\(s\) 7/);
});

test('validator: jargon and buy/sell/redeem are rejected; "sell-off" is allowed', () => {
  for (const [word, text] of [
    ['alpha', 'The fund generated alpha this week.'],
    ['expense ratio', 'Its expense ratio is low.'],
    ['CAGR', 'Its CAGR is fine.'],
    ['drawdown', 'The drawdown was small.'],
    ['TER', 'The TER is fine.'],
    ['buy', 'You may want to buy more.'],
    ['sell', 'Consider whether to sell it.'],
    ['redeem', 'Do not redeem now.'],
  ] as const) {
    const a = clone(GOOD);
    must(a.funds[0]).sentences[2] = text;
    assert.match(validateReport(a, FACTS).violations.join('|'), new RegExp(`forbidden word "${word}"`), word);
  }
  const ok = clone(GOOD);
  must(ok.funds[0]).sentences[2] = 'Headlines point to a global sell-off in technology shares.';
  assert.equal(validateReport(ok, FACTS).ok, true);
});

test('validator: sentence 3 must agree with the attribution class', () => {
  const a = clone(GOOD);
  must(a.funds[0]).sentences[2] = 'Good stock selection by the manager explains it.'; // class broad_market
  assert.match(
    validateReport(a, FACTS).violations.join('|'),
    /credits the fund itself, but the class is broad_market/,
  );
  const b = clone(GOOD);
  must(b.funds[1]).sentences[2] = 'This looks like a market-wide move.'; // class fund_specific
  assert.match(validateReport(b, FACTS).violations.join('|'), /calls it market-wide/);
  const c = clone(FACTS);
  must(c.funds[1]).attribution.class = null;
  const r = clone(GOOD);
  assert.match(validateReport(r, c).violations.join('|'), /too limited to attribute/);
});

test('template always passes the validator and carries the footer', () => {
  const t = buildTemplate(FACTS);
  assert.deepEqual(validateReport(t, FACTS).violations, []);
  assert.equal(t.footer, FOOTER);
  assert.equal(t.assessment.label, LABELS.one);
  const limited = clone(FACTS);
  must(limited.funds[1]).category.limited = true;
  must(limited.funds[1]).attribution = { class: null, market: -0.18, segment: null, selection: null };
  assert.deepEqual(validateReport(buildTemplate(limited), limited).violations, []);
});

function gem(json: unknown): ReturnType<typeof response> {
  return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(json) }] } }] });
}
const ENV = {
  GOOGLE_GEMINI_KEY: 'k1',
  GOOGLE_GEMINI_KEY_2: 'k2',
  GOOGLE_GEMINI_KEY_3: 'k1',
  GEMINI_MODEL: 'gemini-flash-latest',
};

test('gemini keys are de-duplicated', () => {
  assert.deepEqual(geminiKeys(ENV), ['k1', 'k2']);
  assert.deepEqual(geminiKeys({}), []);
});

test('gemini: valid first answer, structured output requested', async () => {
  _resetKeyIndex();
  const calls: { url: string; body: GeminiRequest }[] = [];
  const r = await generateReport(FACTS, {
    env: ENV,
    fetchImpl: async (url, init) => {
      calls.push({ url, body: geminiRequest(init?.body) });
      return gem(GOOD);
    },
  });
  assert.equal(r.generator, 'gemini');
  assert.equal(r.model, 'gemini-flash-latest');
  assert.equal(r.footer, FOOTER);
  assert.equal(calls.length, 1);
  assert.match(must(calls[0]).url, /models\/gemini-flash-latest:generateContent/);
  assert.equal(must(calls[0]).body.generationConfig.responseMimeType, 'application/json');
  assert.ok(must(calls[0]).body.generationConfig.responseSchema.properties.funds);
  assert.deepEqual(must(calls[0]).body.generationConfig.thinkingConfig, { thinkingBudget: 0 });
});

test('gemini: invalid then valid -> one retry listing the violations', async () => {
  _resetKeyIndex();
  const bad = clone(GOOD);
  must(bad.funds[0]).sentences.push('Extra sentence.');
  const prompts: string[] = [];
  let n = 0;
  const r = await generateReport(FACTS, {
    env: ENV,
    fetchImpl: async (_url, init) => {
      prompts.push(promptOf(geminiRequest(init?.body)));
      return gem(n++ === 0 ? bad : GOOD);
    },
  });
  assert.equal(r.generator, 'gemini');
  assert.equal(prompts.length, 2);
  assert.match(must(prompts[1]), /rejected by the checker/);
  assert.match(must(prompts[1]), /expected exactly 3 sentences/);
});

test('gemini: invalid twice -> template fallback', async () => {
  _resetKeyIndex();
  const bad = clone(GOOD);
  must(bad.funds[1]).sentences[2] = 'You should sell this fund.';
  let n = 0;
  const r = await generateReport(FACTS, {
    env: ENV,
    fetchImpl: async () => {
      n++;
      return gem(bad);
    },
  });
  assert.equal(n, 2);
  assert.equal(r.generator, 'template');
  assert.equal(r.model, null);
  assert.ok(r.violations.some((v) => v.includes('sell')));
  assert.equal(validateReport(r, FACTS).ok, true);
});

test('gemini: 429 on the first key rotates to the next key', async () => {
  _resetKeyIndex();
  const keys: string[] = [];
  const r = await generateReport(FACTS, {
    env: ENV,
    fetchImpl: async (_url, init) => {
      keys.push(init?.headers?.['x-goog-api-key'] ?? '');
      return keys.length === 1 ? response(429, { error: 'quota' }) : gem(GOOD);
    },
  });
  assert.deepEqual(keys, ['k1', 'k2']);
  assert.equal(r.generator, 'gemini');
});

test('gemini: a rejected key (401 or 403) rotates to the next key instead of giving up', async () => {
  for (const status of [401, 403]) {
    _resetKeyIndex();
    const keys: string[] = [];
    const r = await generateReport(FACTS, {
      env: ENV,
      fetchImpl: async (_url, init) => {
        keys.push(init?.headers?.['x-goog-api-key'] ?? '');
        return keys.length === 1 ? response(status, { error: 'API key not valid' }) : gem(GOOD);
      },
    });
    assert.deepEqual(keys, ['k1', 'k2'], `status ${status}`);
    assert.equal(r.generator, 'gemini', `status ${status}`);
  }
});

test('gemini: all keys failing, non-retryable 400, and no keys all fall back to the template', async () => {
  _resetKeyIndex();
  let n = 0;
  const allBusy = await generateReport(FACTS, {
    env: ENV,
    fetchImpl: async () => {
      n++;
      return response(503, {});
    },
  });
  assert.equal(n, 2);
  assert.equal(allBusy.generator, 'template');
  assert.match(must(allBusy.error), /503/);

  n = 0;
  const bad = await generateReport(FACTS, {
    env: ENV,
    fetchImpl: async () => {
      n++;
      return response(400, {});
    },
  });
  assert.equal(n, 1);
  assert.equal(bad.generator, 'template');

  const none = await generateReport(FACTS, {
    env: {},
    fetchImpl: async () => assert.fail('should not call'),
  });
  assert.equal(none.generator, 'template');
  assert.match(must(none.error), /no GOOGLE_GEMINI_KEY/);
});

test('every LLM eval case is a fact set the template turns into a valid report', () => {
  const dir = path.join(__dirname, '..', '..', 'eval', 'cases');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 3);
  for (const f of files) {
    const facts = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as ReportFacts;
    // Like the pipeline's facts, every case carries the computed relation, so the model is not guessing.
    for (const fund of facts.funds)
      assert.ok(fund.attribution.relation !== undefined, `${f}: relation missing`);
    const { ok, violations } = validateReport(buildTemplate(facts), facts);
    assert.ok(ok, `${f}: ${violations.join('; ')}`);
  }
});
