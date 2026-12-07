// Small helpers shared by the TypeScript tests.

import assert from 'node:assert/strict';
import { z } from 'zod';
import { parseJson } from '../lib/schemas';
import { field } from '../lib/guards';
import type { BenchmarkRef, HttpRequestInit } from '../lib/types';

/** The value, after asserting it is present. Narrows `T | null | undefined` to `T` for the next line. */
export function must<T>(x: T | null | undefined, message = 'expected a value'): T {
  assert.ok(x != null, message);
  return x;
}

/** A deep copy through JSON, typed as its input (fixtures here are plain JSON data). */
export function clone<T>(x: T): T {
  return structuredClone(x);
}

/** The scheme code of a benchmark or index reference, when it points at a fund. */
export function schemeCodeOf(ref: BenchmarkRef | undefined): number | undefined {
  return ref && 'schemeCode' in ref ? ref.schemeCode : undefined;
}

/** The ticker of a benchmark or index reference, when it points at a price index. */
export function symbolOf(ref: BenchmarkRef | undefined): string | undefined {
  return ref && 'symbol' in ref ? ref.symbol : undefined;
}

const textParts = z.array(z.object({ text: z.string() }));

/** A generateContent request body as lib/gemini.ts sends it. */
export const geminiRequestSchema = z.object({
  systemInstruction: z.object({ parts: textParts }),
  contents: z.array(z.object({ role: z.string(), parts: textParts })),
  generationConfig: z.object({
    responseMimeType: z.string(),
    responseSchema: z.looseObject({ properties: z.record(z.string(), z.looseObject({ type: z.string() })) }),
    temperature: z.number(),
    thinkingConfig: z.object({ thinkingBudget: z.number() }).optional(),
  }),
});
export type GeminiRequest = z.infer<typeof geminiRequestSchema>;

/** Parse a request body (string or already parsed) into a typed Gemini request. */
export function geminiRequest(body: unknown): GeminiRequest {
  return geminiRequestSchema.parse(typeof body === 'string' ? parseJson(body) : body);
}

/** The user prompt of a Gemini request. */
export function promptOf(req: GeminiRequest): string {
  return must(must(req.contents[0]).parts[0]).text;
}

/** One request seen by a recording fetch stub. */
export interface RecordedCall {
  url: string;
  method: string | undefined;
  headers: Readonly<Record<string, string>> | undefined;
  body: unknown;
}

/** Record a request: the JSON body is parsed (or left undefined when there is none). */
export function record(url: string, init: HttpRequestInit | undefined): RecordedCall {
  return {
    url,
    method: init?.method,
    headers: init?.headers,
    body: init?.body ? parseJson(init.body) : undefined,
  };
}

/** A response body parsed as JSON into `unknown`. */
export async function json(r: Response): Promise<unknown> {
  return parseJson(await r.text());
}

/** Read a nested field of an unchecked value: dig(x, 'a', 'b') is x.a.b, or undefined. */
export function dig(x: unknown, ...keys: readonly string[]): unknown {
  let cur = x;
  for (const k of keys) cur = field(cur, k);
  return cur;
}
