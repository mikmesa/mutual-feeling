// Telegram delivery for the Saturday report (plain text, assessment first). Skips cleanly when the bot
// token or chat id is not set. Long text is split on line boundaries into chunks below 4000 characters.

import { compactName } from './names';
import { headlineLines, pointerLines } from './reportExtras';
import { changeLines } from './weekDiff';
import type { Env, FetchLike, ReportRow } from './types';

const LIMIT = 3900;

export interface TelegramResult {
  sent: boolean;
  skipped?: string;
  chunks?: number;
  delivered?: number;
  error?: string;
}

export function splitMessage(text: string | null | undefined, limit: number = LIMIT): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const line of (text || '').split('\n')) {
    // A single line longer than the limit is hard-wrapped.
    const pieces = line.length > limit ? (line.match(new RegExp(`.{1,${limit}}`, 'g')) ?? [line]) : [line];
    for (const p of pieces) {
      if (cur && cur.length + 1 + p.length > limit) {
        chunks.push(cur);
        cur = p;
      } else cur = cur ? `${cur}\n${p}` : p;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

export async function sendTelegram(
  text: string,
  env: Env = process.env,
  { fetchImpl = globalThis.fetch }: { fetchImpl?: FetchLike } = {},
): Promise<TelegramResult> {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return { sent: false, skipped: 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set' };
  const chunks = splitMessage(text);
  let sent = 0;
  for (const chunk of chunks) {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: chunk, disable_web_page_preview: true }),
    });
    if (!res.ok)
      return { sent: sent > 0, chunks: chunks.length, delivered: sent, error: `Telegram HTTP ${res.status}` };
    sent++;
  }
  return { sent: true, chunks: chunks.length, delivered: sent };
}

/**
 * Plain-text rendering of a saved report row (assessment first). Order: funds, market line, up to two
 * headlines, the pointer line (with APP_URL when set), then the footer.
 */
export function formatReportText(report: ReportRow, env: Env = process.env): string {
  const body = report.body ?? {};
  const lines: string[] = [];
  lines.push(`Meera's funds, week ending ${report.week_ending}`);
  lines.push('');
  lines.push(String(report.label));
  lines.push(report.reason || '');
  lines.push('');
  // Reports written before the week-on-week comparison existed have no changes field.
  if (body.changes) lines.push('What changed since last week:', ...changeLines(body.changes), '');
  for (const f of body.funds ?? []) {
    lines.push(compactName(f.shortName || f.name));
    lines.push((f.sentences ?? []).join(' '));
    lines.push('');
  }
  const market = report.market ?? [];
  if (market.length > 0) {
    lines.push(
      'Market this week: ' +
        market
          .map((m) => `${m.label} ${m.wow == null ? 'n/a' : `${m.wow >= 0 ? '+' : ''}${m.wow.toFixed(2)}%`}`)
          .join(', '),
    );
    lines.push('');
  }
  const heads = headlineLines(report.headlines);
  if (heads.length > 0) lines.push(...heads, '');
  lines.push(...pointerLines(env), '');
  if (body.footer) lines.push(body.footer);
  return lines.join('\n').trim();
}
