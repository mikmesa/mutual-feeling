import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getStore, isDemo, normFund } from '../../_server/engine';
import { exposureView, loadFundDecision, todayIso } from '../../_server/decision';
import SiteHeader from '../../../components/SiteHeader';
import Section from '../../../components/Section';
import Notices, { storeNotices } from '../../../components/Notices';
import { DecisionForm, RuleForm, RemoveRule } from '../../../components/DecideForms';
import {
  ACTION_WORD,
  AdviceBanner,
  DIRECTION_WORD,
  StalenessBadge,
  fundShortName,
} from '../../../components/DecisionParts';
import { date, pct } from '../../../components/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Fund decision · Mutual Feeling' };

function authorLabel(s) {
  if (s.author === 'meera') return 'Meera';
  const who = s.author === 'system' ? 'Found automatically' : 'AI-read';
  return s.confirmed ? `${who}, confirmed by Meera` : `${who}, not confirmed`;
}

export default async function FundDecisionPage(props) {
  const params = await props.params;
  const code = String(params.scheme_code || '');
  if (!/^\d{3,7}$/.test(code)) notFound();
  const data = await loadFundDecision(code);
  if (!data) notFound();
  const fund = normFund(data.fund);
  const today = todayIso();
  const exp = exposureView(data.exposure, today);
  const store = getStore();
  const last = data.lastDecision;
  const outcome = last ? (last.return_since ?? last.returnSince ?? null) : null;
  const fired = data.rulesEvaluated.filter((e) => e.fired);

  return (
    <>
      <SiteHeader
        current="decide"
        title={fundShortName(fund)}
        purpose="Your rules, what you noted, what the fund holds and what you last decided, in one place."
      />
      <main id="main" className="wrap" data-testid="fund-decision-page" data-code={code}>
        <AdviceBanner />
        <Notices items={storeNotices(store.backend(), isDemo())} />
        <p className="small">
          <Link href="/decide">All funds</Link>
        </p>

        <Section
          id="rules"
          className="row row-first"
          title="Rules that fired"
          note="Your own rules, checked against the last 12 weekly snapshots."
        >
          {data.rulesEvaluated.length ? (
            <>
              <p className="prose" data-testid="rules-summary">
                {fired.length} of {data.rulesEvaluated.length} rules fired.
              </p>
              <ul className="rule-list" data-testid="rules-evaluated">
                {data.rulesEvaluated.map((e, i) => (
                  <li key={e.rule.id ?? i} data-testid="rule-item" data-fired={e.fired ? 'yes' : 'no'}>
                    <p className="rule-title">
                      <span className={`fired-tag ${e.fired ? 'fired-yes' : 'fired-no'}`}>
                        {e.fired ? 'Fired' : 'Not fired'}
                      </span>{' '}
                      {e.rule.label}
                      {e.rule.scheme_code == null ? (
                        <span className="muted"> (applies to every fund)</span>
                      ) : null}
                    </p>
                    <p className="fund-row-meta" data-testid="rule-reason">
                      {e.reason}
                    </p>
                    {e.rule.id != null ? <RemoveRule id={e.rule.id} /> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted" data-testid="rules-none">
              You have not written any rules for this fund yet.
            </p>
          )}
          <h3 className="sub-h">Add a rule</h3>
          <RuleForm code={code} />
        </Section>

        <Section
          id="signals"
          title="Signals"
          note="Yours first, then items found automatically or read by AI."
        >
          {data.signals.length ? (
            <ul className="feed" data-testid="fund-signals">
              {data.signals.map((s) => (
                <li key={s.id} className="feed-item" data-testid="fund-signal" data-author={s.author}>
                  <p className="feed-meta">
                    <span className={`author-tag ${s.author === 'meera' ? 'author-meera' : 'author-ai'}`}>
                      {authorLabel(s)}
                    </span>{' '}
                    {DIRECTION_WORD[s.direction] || s.direction} · {date(s.signal_date)} · confidence{' '}
                    {s.confidence}
                  </p>
                  <p className="feed-note">{s.note}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted" data-testid="fund-signals-none">
              No signals for this fund yet. <Link href="/signals">Add one</Link>.
            </p>
          )}
        </Section>

        <Section
          id="exposure"
          title="What it holds"
          note="From the latest portfolio the fund house disclosed. Each figure shows its age."
        >
          {exp ? (
            <div
              className="table-scroll"
              tabIndex={0}
              role="region"
              aria-label="Sector exposure of this fund"
            >
              <table className="data-table" data-testid="fund-exposure">
                <thead>
                  <tr>
                    <th scope="col">Sector</th>
                    <th scope="col">Weight</th>
                    <th scope="col" className="left">
                      Age of figure
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {exp.sectors.map((s) => {
                    const d = exp.disclosure[0] || {};
                    return (
                      <tr key={s.sector}>
                        <td className="left">{s.sector}</td>
                        <td className="num">{Number(s.weight).toFixed(1)}%</td>
                        <td className="left">
                          <StalenessBadge level={s.level} ageDays={d.age_days} asOf={d.as_of} />
                          {d.as_of ? <span className="muted small"> disclosed {date(d.as_of)}</span> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted" data-testid="fund-exposure-none">
              No exposure loaded for this fund. <Link href="/exposure">Import it</Link>.
            </p>
          )}
        </Section>

        <Section
          id="blind"
          title="Not in the numbers"
          note="Things this page cannot see. Check them yourself before you decide."
        >
          <ul className="blind-list" data-testid="blind-spots">
            {data.blindSpots.map((b) => (
              <li key={b.id} data-testid="blind-spot">
                <label>
                  <input type="checkbox" /> <strong>{b.label}</strong>
                </label>
                <p className="fund-row-meta">{b.why}</p>
                {b.statusText ? (
                  <p
                    className={`small blind-status blind-${b.status}`}
                    data-testid="blind-status"
                    data-status={b.status}
                  >
                    {b.statusText}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="muted small">Ticks are for you while you read. They are not saved.</p>
        </Section>

        <Section id="decision" title="Your decision" note="A reason is always needed.">
          {last ? (
            <div className="last-decision" data-testid="last-decision">
              <p>
                <strong>{ACTION_WORD[last.action] || last.action}</strong> on{' '}
                {date(String(last.created_at || '').slice(0, 10))}. Reason: {last.reason}
                {last.check_back_date ? ` Check back on ${date(last.check_back_date)}.` : ''}
              </p>
              <p className="muted" data-testid="decision-outcome">
                {typeof outcome === 'number'
                  ? `Change in the fund's price since then: ${pct(outcome)}.`
                  : 'Change since then is not available yet.'}
              </p>
            </div>
          ) : (
            <p className="muted" data-testid="no-decision">
              No decision recorded for this fund yet.
            </p>
          )}
          <DecisionForm code={code} />
          {data.decisions.length > 1 ? (
            <>
              <h3 className="sub-h">Earlier decisions</h3>
              <ul className="small-list" data-testid="decision-history">
                {data.decisions.slice(1).map((d) => (
                  <li key={d.id}>
                    {date(String(d.created_at || '').slice(0, 10))}: {ACTION_WORD[d.action] || d.action}.{' '}
                    {d.reason}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Section>
      </main>
    </>
  );
}
