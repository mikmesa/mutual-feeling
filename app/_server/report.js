// Brings a stored report into the one shape the pages render. The engine saves market and headlines as
// top-level columns (reports.market, reports.headlines) and per-fund `category_median`, `peerCount` and
// `caveats`; the web contract nests them as body.market, category.{median,peerCount} and notes. Both work.

import { compactName } from '../../lib/names';

const arr = (v) => (Array.isArray(v) ? v : []);

function sentenceCase(s) {
  const t = String(s || '').trim();
  if (!t) return '';
  const first = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(first) ? first : first + '.';
}

function normFundEntry(f) {
  const catObj = f.category && typeof f.category === 'object' ? f.category : null;
  return {
    schemeCode: String(f.schemeCode),
    name: f.name || String(f.schemeCode),
    shortName: compactName(f.shortName || String(f.name || f.schemeCode).split(' - ')[0]),
    categoryName: typeof f.category === 'string' ? f.category : f.categoryName || null,
    asOf: f.asOf || null,
    sentences: arr(f.sentences),
    returns: f.returns || {},
    benchmark: f.benchmark || {},
    category: {
      median: (catObj && catObj.median) || f.category_median || {},
      mean: (catObj && catObj.mean) || f.category_mean || {},
      peerCount:
        catObj && catObj.peerCount != null ? catObj.peerCount : f.peerCount != null ? f.peerCount : null,
    },
    attribution: f.attribution || {},
    lagDays: typeof f.lagDays === 'number' ? f.lagDays : null,
    notes: [...arr(f.notes), ...arr(f.caveats)].map(sentenceCase).filter(Boolean),
    watch: Boolean(f.watch),
  };
}

export function normReport(r) {
  if (!r) return null;
  const body = r.body || {};
  const m =
    body.market && typeof body.market === 'object' && !Array.isArray(body.market) ? body.market : null;
  const indices =
    m && Array.isArray(m.indices)
      ? m.indices
      : Array.isArray(r.market)
        ? r.market
        : arr(r.market && r.market.indices);
  const headlines = m && Array.isArray(m.headlines) ? m.headlines : arr(r.headlines);
  const weights = Array.isArray(body.weights)
    ? body.weights
    : arr(body.assessment && body.assessment.weights).map((w) => ({
        schemeCode: String(w.schemeCode != null ? w.schemeCode : w.code),
        weight: w.weight,
        basis: w.basis || null,
      }));
  const funds = arr(body.funds).map(normFundEntry);
  const asOf =
    funds
      .map((f) => f.asOf)
      .filter(Boolean)
      .sort()
      .pop() || null;
  return {
    ...r,
    asOf,
    body: {
      ...body,
      funds,
      market: {
        indices: indices.map((i) => ({
          label: i.label || i.key,
          wow: i.wow,
          note: i.note || null,
          stale: Boolean(i.stale),
        })),
        headlines: headlines.map((h) => ({
          title: h.title,
          source: h.source || null,
          date: h.date || null,
          url: h.url || h.link || null,
        })),
      },
      weights: weights.map((w) => ({ ...w, schemeCode: String(w.schemeCode) })),
      sources: Array.isArray(body.sources) ? body.sources : null,
    },
  };
}
