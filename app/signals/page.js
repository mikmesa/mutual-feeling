import { getStore, isDemo } from '../_server/engine';
import { todayIso } from '../_server/decision';
import { listFundsView } from '../_server/funds';
import SiteHeader from '../../components/SiteHeader';
import Section from '../../components/Section';
import Notices, { storeNotices } from '../../components/Notices';
import { SignalForm, ConfirmButton } from '../../components/SignalForms';
import { AdviceBanner, DIRECTION_WORD, fundShortName } from '../../components/DecisionParts';
import { date } from '../../components/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Signals · Mutual Feeling' };

function authorLabel(s) {
  // The site is open to anyone with the link, so nothing entered here can be attributed to Meera.
  if (s.author === 'meera') return 'Added on the site';
  const who = s.author === 'system' ? 'Found automatically' : 'AI-read';
  return s.confirmed ? `${who}, confirmed on the site` : `${who}, not confirmed`;
}

export default async function SignalsPage(props) {
  const store = getStore();
  const sp = (await props.searchParams) || {};
  const code = typeof sp.fund === 'string' && /^\d{3,7}$/.test(sp.fund) ? sp.fund : '';
  const sector = typeof sp.sector === 'string' ? sp.sector.trim().slice(0, 80) : '';
  const [funds, signals, exposure] = await Promise.all([
    listFundsView(),
    store.listSignals({ scheme_code: code || undefined, sector: sector || undefined, limit: 100 }),
    store.listExposure(),
  ]);
  const names = new Map(funds.map((f) => [String(f.code), fundShortName(f)]));
  const sectors = [
    ...new Set([
      ...exposure.filter((r) => r.kind === 'sector').map((r) => r.name),
      ...signals.map((s) => s.sector).filter(Boolean),
    ]),
  ].sort();
  const formFunds = funds.map((f) => ({ code: f.code, short: fundShortName(f) }));

  return (
    <>
      <SiteHeader
        current="signals"
        title="Signals"
        purpose="What you have noticed, and what the AI has read, kept apart. AI items count for nothing until you confirm them."
      />
      <main id="main" className="wrap" data-testid="signals-page">
        <AdviceBanner />
        <Notices items={storeNotices(store.backend(), isDemo())} />
        <Section
          id="add"
          className="row row-first"
          title="Add a signal"
          note="A note, a direction and a date are needed."
        >
          <SignalForm funds={formFunds} sectors={sectors} today={todayIso()} />
        </Section>
        <Section id="feed" title="Feed" note="Newest first. Filter by fund or sector.">
          <form method="get" className="filter-form" data-testid="signal-filter">
            <label className="field">
              Fund
              <select name="fund" className="native" defaultValue={code} data-testid="filter-fund">
                <option value="">All funds</option>
                {formFunds.map((f) => (
                  <option key={f.code} value={f.code}>
                    {f.short}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Sector
              <input
                name="sector"
                className="native"
                defaultValue={sector}
                list="filter-sectors"
                autoComplete="off"
                data-testid="filter-sector"
              />
              <datalist id="filter-sectors">
                {sectors.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <button type="submit" className="outline-btn" data-testid="filter-apply">
              Filter
            </button>
          </form>
          {signals.length ? (
            <ul className="feed" data-testid="signal-feed">
              {signals.map((s) => (
                <li key={s.id} className="feed-item" data-testid="signal-item" data-author={s.author}>
                  <p className="feed-meta">
                    <span
                      className={`author-tag ${s.author === 'meera' ? 'author-meera' : 'author-ai'}`}
                      data-testid="signal-label"
                    >
                      {authorLabel(s)}
                    </span>{' '}
                    <span data-testid="signal-direction-word">
                      {DIRECTION_WORD[s.direction] || s.direction}
                    </span>
                    {' · '}
                    {s.scheme_code != null
                      ? names.get(String(s.scheme_code)) || `Scheme ${s.scheme_code}`
                      : s.sector}
                    {' · '}
                    {date(s.signal_date)}
                    {' · '}confidence {s.confidence}
                  </p>
                  <p className="feed-note" data-testid="signal-note-text">
                    {s.note}
                  </p>
                  {s.source_url && /^https?:\/\//i.test(s.source_url) ? (
                    <p className="small">
                      <a href={s.source_url} rel="noopener noreferrer" target="_blank">
                        Source
                      </a>
                    </p>
                  ) : null}
                  {s.author !== 'meera' && !s.confirmed ? <ConfirmButton id={s.id} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted" data-testid="signal-empty">
              No signals yet{code || sector ? ' for this filter' : ''}.
            </p>
          )}
        </Section>
      </main>
    </>
  );
}
