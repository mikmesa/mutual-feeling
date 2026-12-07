import Link from 'next/link';
import { pct, date, shortDate } from './format';
import { HEADLINES_LABEL, POINTER_LINKS, POINTER_TEXT, pickHeadlines } from '../lib/reportExtras';

export function MarketStrip({ indices }) {
  const list = indices || [];
  if (!list.length) return <p className="muted">Index moves were not available this week.</p>;
  return (
    <ul className="market-strip" data-testid="market-strip">
      {list.map((ix) => (
        <li key={ix.label} className="market-index" data-testid="market-index">
          <span className="kpi-label">{ix.label}</span>
          <span className="kpi-value">{pct(ix.wow)}</span>
          <span className="small muted">this week{ix.note ? ` · ${ix.note}` : ''}</span>
        </li>
      ))}
    </ul>
  );
}

// Up to two sourced headlines under the market line. Context only: never presented as a cause.
export function MarketHeadlines({ items }) {
  const list = pickHeadlines(items);
  if (!list.length) return null;
  return (
    <div className="market-headlines" data-testid="market-headlines">
      <h3 className="market-headlines-label">{HEADLINES_LABEL}</h3>
      <ul className="headlines">
        {list.map((h) => (
          <li key={h.title} data-testid="market-headline-item">
            {h.title}
            <span className="small muted">
              {' '}
              · {h.source}
              {h.date && shortDate(h.date) !== '–' ? `, ${shortDate(h.date)}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// One line, then three links: what the weekly data cannot see lives on the other pages.
export function PointerBlock() {
  return (
    <div className="pointer-block" data-testid="report-pointer">
      <p className="prose" data-testid="report-pointer-text">
        {POINTER_TEXT}
      </p>
      <ul className="pointer-links">
        {POINTER_LINKS.map((l) => (
          <li key={l.key}>
            <Link href={l.href} data-testid={`pointer-link-${l.key}`}>
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Headlines({ items }) {
  const list = items || [];
  if (!list.length)
    return (
      <p className="muted" data-testid="headlines-empty">
        No headlines were used this week.
      </p>
    );
  return (
    <ul className="headlines" data-testid="headlines">
      {list.map((h, i) => (
        <li key={i} data-testid="headline-item">
          {h.url && /^https?:\/\//.test(h.url) ? (
            <a href={h.url} rel="noopener noreferrer nofollow" target="_blank">
              {h.title}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            h.title
          )}
          <span className="small muted">
            {' '}
            · {h.source || 'Unknown source'}
            {h.date ? `, ${shortDate(h.date)}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

// Every reason a number should be read with care, in plain words, without repeats.
export function caveatsFor(report) {
  const body = report.body || {};
  const out = [];
  const add = (t) => {
    if (t && !out.includes(t)) out.push(t);
  };
  for (const f of body.funds || []) {
    const short = f.shortName || String(f.name || f.schemeCode).split(' - ')[0];
    if (typeof f.lagDays === 'number' && f.lagDays > 3)
      add(
        `${short}: its latest price is ${f.lagDays} days older than the others, so this week's figure is behind.`,
      );
    const peers = f.category && f.category.peerCount;
    const saysLimited = (f.notes || []).some((n) => /limited peer/i.test(n));
    if (typeof peers === 'number' && peers < 5 && !saysLimited)
      add(
        `${short}: limited peer data (${peers} similar funds), so the comparison with similar funds is not used to judge it.`,
      );
    for (const n of f.notes || []) add(`${short}: ${n}`);
  }
  for (const ix of (body.market && body.market.indices) || []) {
    if (ix.note) add(`${ix.label}: ${ix.note}`);
    else if (ix.stale) add(`${ix.label}: this week's figure was not available.`);
  }
  return out;
}

export function Caveats({ items }) {
  if (!items.length)
    return (
      <p className="muted" data-testid="caveats-empty">
        No data caveats this week.
      </p>
    );
  return (
    <ul className="caveats" data-testid="caveats-list">
      {items.map((c) => (
        <li key={c} data-testid="caveat-item">
          {c}
        </li>
      ))}
    </ul>
  );
}

export function Weights({ weights, funds }) {
  const list = weights || [];
  if (!list.length) return null;
  const nameOf = (code) => {
    const f = (funds || []).find((x) => String(x.schemeCode) === String(code));
    return f ? f.shortName || String(f.name).split(' - ')[0] : code;
  };
  return (
    <ul className="weights" data-testid="weights-list">
      {list.map((w) => (
        <li key={w.schemeCode}>
          <span>{nameOf(w.schemeCode)}</span>
          <span className="num">{typeof w.weight === 'number' ? `${Math.round(w.weight * 100)}%` : '–'}</span>
        </li>
      ))}
    </ul>
  );
}

export function AsOf({ report }) {
  return (
    <span data-testid="report-as-of">
      Week ending {date(report.week_ending, { weekday: true })}
      {report.asOf ? `, fund prices as of ${date(report.asOf)}` : ''}
    </span>
  );
}

// "What changed since last Saturday": lines written by code from stored facts (lib/weekDiff.ts).
export function WhatChanged({ changes }) {
  if (!Array.isArray(changes)) return null;
  return (
    <div className="what-changed" data-testid="what-changed">
      <h3 className="market-headlines-label">What changed since last week</h3>
      {changes.length === 0 ? (
        <p data-testid="what-changed-none">No change since last week.</p>
      ) : (
        <ul className="headlines">
          {changes.map((c, i) => (
            <li key={`${c.kind}-${c.code ?? ''}-${i}`} data-testid="what-changed-item" data-kind={c.kind}>
              {c.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
