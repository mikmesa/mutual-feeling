// Fixture-backed fetch for unit tests. Routes mfapi, AMFI, Yahoo, Google News, Gemini and Telegram URLs
// to synthetic data so no test touches the network.

import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { businessDays } from './build-fixtures';
import type { Synthetic } from './build-fixtures';
import { createStore } from '../../lib/store';
import * as pipeline from '../../lib/pipeline';
import { parseJson } from '../../lib/schemas';
import type { FetchLike, HttpRequestInit, HttpResponse, SnapshotRow } from '../../lib/types';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const syntheticSchema = z.object({
  start: z.string(),
  end: z.string(),
  holidays: z.array(z.string()),
  schemes: z.record(
    z.string(),
    z.object({
      name: z.string(),
      header: z.string(),
      plan: z.string(),
      option: z.string(),
      fundHouse: z.string(),
      navs: z.array(z.number()),
    }),
  ),
});

export function loadSynthetic(): Synthetic {
  const data = syntheticSchema.parse(parseJson(fs.readFileSync(path.join(__dirname, 'synthetic.json'), 'utf8')));
  return { ...data, days: businessDays() };
}

export interface MockResponse extends HttpResponse {
  headers: { get: () => string };
}

export function response(status: number, body: unknown, contentType = 'application/json'): MockResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => contentType },
    json: () => Promise.resolve(parseJson(text)),
    text: () => Promise.resolve(text),
  };
}

const ddmmyyyy = (iso: string): string => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const ddMonyyyy = (iso: string): string =>
  `${iso.slice(8, 10)}-${MON[Number(iso.slice(5, 7)) - 1] ?? ''}-${iso.slice(0, 4)}`;

interface MfapiJson {
  meta: {
    fund_house: string;
    scheme_type: string;
    scheme_category: string;
    scheme_code: number;
    scheme_name: string;
  };
  data: { date: string; nav: string }[];
  status: string;
}

// The Nifty Smallcap 100 ETF (153837) is served from the synthetic small-cap index series.
const ALIASES: Readonly<Record<string, string>> = { '153837': '147623' };

export function mfapiJson(data: Synthetic, code: string, { upTo }: { upTo?: string } = {}): MfapiJson | null {
  const s = data.schemes[code] ?? data.schemes[ALIASES[code] ?? ''];
  if (!s) return null;
  const pts = data.days
    .map((d, i) => ({ d, nav: s.navs[i] ?? 0 }))
    .filter((p) => upTo === undefined || p.d <= upTo);
  return {
    meta: {
      fund_house: s.fundHouse,
      scheme_type: 'Open Ended Schemes',
      scheme_category: s.header,
      scheme_code: Number(code),
      scheme_name: s.name,
    },
    data: pts.reverse().map((p) => ({ date: ddmmyyyy(p.d), nav: p.nav.toFixed(4) })),
    status: 'SUCCESS',
  };
}

export function navAllText(data: Synthetic): string {
  const groups = new Map<string, [string, Synthetic['schemes'][string]][]>();
  for (const [code, s] of Object.entries(data.schemes)) {
    const list = groups.get(s.header) ?? [];
    list.push([code, s]);
    groups.set(s.header, list);
  }
  const last = data.days[data.days.length - 1] ?? '';
  const lines = [
    'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date',
    '',
  ];
  for (const [header, rows] of groups) {
    lines.push(`Open Ended Schemes(${header})`, '', 'Synthetic Mutual Fund', '');
    for (const [code, s] of rows) {
      const base = s.name.replace(/\s*-\s*(Direct|Regular) Plan.*$/i, '');
      lines.push(
        `${code};INF000000000;-;${base};${s.plan};${s.option};${s.navs[s.navs.length - 1] ?? ''};${ddMonyyyy(last)}`,
      );
    }
    lines.push('');
  }
  return lines.join('\r\n');
}

const RSS = (now: number): string => `<?xml version="1.0"?><rss><channel>
<item><title>Nifty ends week higher as banks gain - Example Times</title><link>https://example.com/a</link><pubDate>${new Date(now - 86400000).toUTCString()}</pubDate><source url="https://example.com">Example Times</source></item>
<item><title>Nifty ends the week higher as banks gain - Example Wire</title><link>https://example.com/b</link><pubDate>${new Date(now - 2 * 86400000).toUTCString()}</pubDate><source url="https://example.com">Example Wire</source></item>
<item><title>RBI keeps repo rate unchanged - Daily Ledger</title><link>https://example.com/c</link><pubDate>${new Date(now - 3 * 86400000).toUTCString()}</pubDate><source url="https://example.com">Daily Ledger</source></item>
<item><title>Old story from last month - Archive</title><link>https://example.com/d</link><pubDate>${new Date(now - 30 * 86400000).toUTCString()}</pubDate><source url="https://example.com">Archive</source></item>
</channel></rss>`;

export type GeminiHandler = (body: unknown, key: string, url: string) => HttpResponse;

export type RecordingFetch = FetchLike & { calls: string[] };

/**
 * makeFetch({ data, yahoo: 'fail' | fn, gemini: (body, key) => response, telegram: [] recorder, now })
 * Returns a fetch function with a `.calls` array of URLs.
 */
export function makeFetch({
  data = loadSynthetic(),
  yahoo = 'fail',
  gemini,
  telegram,
  now = Date.parse('2026-10-10T03:00:00Z'),
  upTo,
}: {
  data?: Synthetic;
  yahoo?: 'fail' | ((url: string) => unknown);
  gemini?: GeminiHandler;
  telegram?: unknown[];
  now?: number;
  upTo?: string;
} = {}): RecordingFetch {
  const calls: string[] = [];
  const f = (url: string, init: HttpRequestInit = {}): Promise<HttpResponse> => {
    calls.push(url);
    const m = /api\.mfapi\.in\/mf\/(\d+)(\/latest)?$/.exec(url);
    if (m) {
      const j = mfapiJson(data, m[1] ?? '', upTo === undefined ? {} : { upTo });
      if (!j) return Promise.resolve(response(404, { status: 'ERROR' }));
      if (m[2]) j.data = j.data.slice(0, 1);
      return Promise.resolve(response(200, j));
    }
    if (url.includes('amfiindia.com')) return Promise.resolve(response(200, navAllText(data), 'text/plain'));
    if (url.includes('finance.yahoo.com')) {
      if (yahoo === 'fail') return Promise.resolve(response(429, 'Too Many Requests', 'text/plain'));
      return Promise.resolve(response(200, yahoo(url)));
    }
    if (url.includes('news.google.com')) return Promise.resolve(response(200, RSS(now), 'application/xml'));
    if (url.includes('generativelanguage.googleapis.com')) {
      if (!gemini) return Promise.resolve(response(500, { error: 'no gemini in this test' }));
      return Promise.resolve(gemini(parseJson(init.body ?? ''), init.headers?.['x-goog-api-key'] ?? '', url));
    }
    if (url.includes('api.telegram.org')) {
      if (telegram) telegram.push(parseJson(init.body ?? ''));
      return Promise.resolve(response(200, { ok: true }));
    }
    return Promise.resolve(response(404, 'not mocked', 'text/plain'));
  };
  return Object.assign(f, { calls });
}

export const FIVE: readonly number[] = [120716, 118989, 118778, 119016, 118551];

export interface GoldenWeekly {
  snapshots: (Omit<SnapshotRow, 'notes'> & {
    notes: { benchmarkLabel: unknown; benchmarkKind: unknown; peers: unknown; caveats: unknown };
  })[];
  assessment: { label: string; reason: string; watch: number[] };
  market: { label: string; wow: number | null; ytd: number | null; kind: string | null }[];
  report: { generator: string | null | undefined; funds: { code: number | string | undefined; sentences: string[] | undefined }[] };
}

/** The regression run behind golden-weekly.json: seed five funds, backfill 4 weeks, weekly report via template. */
export async function goldenRun(): Promise<GoldenWeekly> {
  pipeline._resetUniverseCache();
  const data = loadSynthetic();
  const fetchImpl = makeFetch({ data });
  const store = createStore({ backend: 'memory', fresh: true });
  for (const [i, code] of FIVE.entries()) {
    const s = data.schemes[String(code)];
    await store.upsertFund({
      scheme_code: code,
      name: s?.name,
      category: s?.header,
      added_at: `2026-10-01T00:00:0${i}Z`,
    });
  }
  const now = new Date('2026-10-10T03:00:00Z'); // Saturday 08:30 IST
  await pipeline.backfill({ store, weeks: 4, fetchImpl, now });
  const r = await pipeline.runWeekly({ store, fetchImpl, now, env: {}, notify: false });
  const pick = (s: SnapshotRow): GoldenWeekly['snapshots'][number] => {
    const { notes, ...rest } = s;
    return {
      ...rest,
      notes: {
        benchmarkLabel: notes?.benchmarkLabel,
        benchmarkKind: notes?.benchmarkKind,
        peers: notes?.peers,
        caveats: notes?.caveats,
      },
    };
  };
  const snaps = await store.listAllSnapshots();
  return {
    snapshots: snaps.map(pick),
    assessment: { label: r.assessment.label, reason: r.assessment.reason, watch: r.assessment.watch },
    market: r.market.map((m) => ({ label: m.label, wow: m.wow, ytd: m.ytd, kind: m.kind })),
    report: {
      generator: r.report.generator,
      funds: (r.report.body?.funds ?? []).map((f) => ({ code: f.schemeCode, sentences: f.sentences })),
    },
  };
}
