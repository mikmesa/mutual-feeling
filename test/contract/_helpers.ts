// Shared helpers for contract tests: load a recorded real response, build a fetch stub.
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { parseJson } from '../../lib/schemas';
import type { FetchLike, HttpRequestInit, HttpResponse } from '../../lib/types';

export { clone } from '../helpers';

const DIR = path.join(__dirname, 'fixtures');

const fixtureSchema = z.object({
  _meta: z.looseObject({
    source: z.string().optional(),
    url: z.string().optional(),
    recorded: z.string().optional(),
  }),
  body: z.unknown(),
});

export interface Fixture<B> {
  _meta: { source?: string; url?: string; recorded?: string };
  body: B;
}

/** Returns { _meta, body } or null when the fixture was not recorded (e.g. Yahoo answered 429). */
export function loadFixture<B>(name: string, bodySchema: z.ZodType<B>): Fixture<B> | null {
  const f = path.join(DIR, `${name}.json`);
  if (!fs.existsSync(f)) return null;
  const doc = fixtureSchema.parse(parseJson(fs.readFileSync(f, 'utf8')));
  return { _meta: doc._meta, body: bodySchema.parse(doc.body) };
}

export interface Call {
  url: string;
  init: HttpRequestInit;
}

export type FakeFetch = FetchLike & { calls: Call[] };

/** fetch stub: routes by URL substring, answers JSON or text with status 200. Unmatched URLs answer 404. */
export function fakeFetch(routes: readonly (readonly [string, unknown])[]): FakeFetch {
  const calls: Call[] = [];
  const impl = (url: string, init: HttpRequestInit = {}): Promise<HttpResponse> => {
    calls.push({ url, init });
    const hit = routes.find(([needle]) => url.includes(needle));
    if (!hit)
      return Promise.resolve({
        ok: false,
        status: 404,
        json: () => Promise.resolve({}),
        text: () => Promise.resolve(''),
      });
    const v = hit[1];
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(typeof v === 'string' ? parseJson(v) : v),
      text: () => Promise.resolve(typeof v === 'string' ? v : JSON.stringify(v)),
    });
  };
  return Object.assign(impl, { calls });
}
