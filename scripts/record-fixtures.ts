// Records one small real response per external source into test/contract/fixtures/*.json, trimmed.
// Run: npm run fixtures:record. Keys come from .env and are never printed or written: every output is
// scanned for the key values and refused if one appears. A failing source is reported and skipped.
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { loadEnv } from './_env';
import { BROWSER_UA } from '../lib/http';
import { arr, errorMessage, field, isRecord } from '../lib/guards';

loadEnv();

const OUT = path.join(__dirname, '..', 'test', 'contract', 'fixtures');
const SCHEME = 120716;
const SECRETS = ['NEWS_API_KEY', 'FINLIGHT_API_KEY']
  .map((k) => process.env[k])
  .filter((v): v is string => v !== undefined && v.length >= 8);

interface GetInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

async function get(url: string, init: GetInit = {}): Promise<Response> {
  // Yahoo answers 429 often; a few spaced retries are polite and usually enough.
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, headers: { 'User-Agent': BROWSER_UA, ...(init.headers ?? {}) } });
    if (res.ok) return res;
    if (res.status !== 429 || attempt >= 3) throw new Error(`HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
  }
}

async function json(res: Response): Promise<unknown> {
  const value: unknown = await res.json();
  return value;
}

const rssItems = (xml: string, n: number): string => {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  if (items.length === 0) throw new Error('no items in feed');
  return items.slice(0, n).join('\n');
};

/** Keep the response, with its article list cut to the first three. */
function firstArticles(j: unknown): Record<string, unknown> {
  if (!isRecord(j)) throw new Error('response is not an object');
  return { ...j, articles: arr(j.articles).slice(0, 3) };
}

const yahooSchema = z.object({
  chart: z.object({
    result: z
      .array(
        z.object({
          meta: z.looseObject({ symbol: z.unknown().optional(), gmtoffset: z.unknown().optional() }),
          timestamp: z.array(z.number()),
          indicators: z.object({ quote: z.array(z.object({ close: z.array(z.unknown()) })).min(1) }),
        }),
      )
      .min(1),
  }),
});

interface Source {
  url: string;
  needs?: string;
  run: (url: string) => Promise<unknown>;
}

const SOURCES: Record<string, Source> = {
  mfapi: {
    url: `https://api.mfapi.in/mf/${SCHEME}`,
    run: async (url) => {
      const j = await json(await get(url));
      const data = field(j, 'data');
      if (!Array.isArray(data)) throw new Error('no data array');
      return { meta: field(j, 'meta'), status: field(j, 'status'), data: arr(data).slice(0, 30) };
    },
  },
  amfi: {
    url: 'https://portal.amfiindia.com/spages/NAVAll.txt',
    run: async (url) => {
      const lines = (await (await get(url)).text()).split(/\r?\n/);
      const head = lines.slice(0, 40);
      const idx = lines.findIndex((l) => l.startsWith(`${SCHEME};`));
      // A few rows from the middle so the sample has a category header, fund house and scheme rows.
      return head.join('\n') + (idx > 40 ? '\n' + lines.slice(idx, idx + 1).join('\n') : '');
    },
  },
  yahoo: {
    url: 'https://query2.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=1mo&interval=1d',
    run: async (url) => {
      const j = yahooSchema.parse(await json(await get(url)));
      const r = j.chart.result[0];
      const q = r?.indicators.quote[0];
      if (!r || !q) throw new Error('no chart result');
      const n = 10;
      return {
        chart: {
          result: [
            {
              meta: { symbol: r.meta.symbol, gmtoffset: r.meta.gmtoffset },
              timestamp: r.timestamp.slice(-n),
              indicators: { quote: [{ close: q.close.slice(-n) }] },
            },
          ],
          error: null,
        },
      };
    },
  },
  finlight: {
    url: 'https://api.finlight.me/v2/articles',
    needs: 'FINLIGHT_API_KEY',
    run: async (url) => {
      const body = {
        query: 'India markets Nifty Sensex',
        orderBy: 'publishDate',
        order: 'DESC',
        pageSize: 3,
        page: 1,
      };
      const res = await get(url, {
        method: 'POST',
        headers: { 'X-API-KEY': process.env.FINLIGHT_API_KEY ?? '', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return firstArticles(await json(res));
    },
  },
  newsapi: {
    url: 'https://newsapi.org/v2/everything?q=Nifty&language=en&sortBy=publishedAt&pageSize=3',
    needs: 'NEWS_API_KEY',
    run: async (url) => {
      const res = await get(url, { headers: { 'X-Api-Key': process.env.NEWS_API_KEY ?? '' } });
      return firstArticles(await json(res));
    },
  },
  'google-rss': {
    url: 'https://news.google.com/rss/search?q=Nifty%20when%3A7d&hl=en-IN&gl=IN&ceid=IN:en',
    run: async (url) => rssItems(await (await get(url)).text(), 3),
  },
  'publisher-rss': {
    url: 'https://www.livemint.com/rss/markets',
    run: async (url) => rssItems(await (await get(url)).text(), 3),
  },
};

async function main(): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  const report: string[] = [];
  for (const [name, s] of Object.entries(SOURCES)) {
    try {
      if (s.needs && !process.env[s.needs]) throw new Error(`${s.needs} not set`);
      const body = await s.run(s.url);
      const doc = {
        _meta: { source: name, url: s.url, recorded: new Date().toISOString().slice(0, 10) },
        body,
      };
      const text = JSON.stringify(doc, null, 2);
      if (SECRETS.some((k) => text.includes(k)))
        throw new Error('response contained a key value, not written');
      fs.writeFileSync(path.join(OUT, `${name}.json`), text + '\n');
      report.push(`ok    ${name}`);
    } catch (e) {
      report.push(`FAIL  ${name}: ${errorMessage(e).replace(/https?:\/\/\S+/g, '<url>')}`);
    }
  }
  console.log(report.join('\n'));
}

void main();
