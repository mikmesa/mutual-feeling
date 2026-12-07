import Link from 'next/link';
import { getStore, isDemo } from '../_server/engine';
import { listFundsView } from '../_server/funds';
import SiteHeader from '../../components/SiteHeader';
import Section from '../../components/Section';
import Notices, { storeNotices } from '../../components/Notices';
import Sparkline from '../../components/Sparkline';
import { ATTRIBUTION, date, pct, pp, shortDate } from '../../components/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'History · Mutual Feeling' };

const WEEKS = 12;

function FundHistory({ fund, rows }) {
  const name = fund.name.split(' - ')[0] || fund.code;
  const id = `hist-${fund.code}`;
  return (
    <div className="history-fund" data-testid="history-fund" data-code={fund.code}>
      <h3 id={id}>{name}</h3>
      {rows.length ? (
        <>
          <ul className="history-legend" aria-hidden="true">
            <li>
              <span aria-hidden="true" />
              Fund
            </li>
            <li className="lg-bm">
              <span aria-hidden="true" />
              Benchmark
              {fund.benchmarkLabel || fund.lastBenchmark
                ? ` (${fund.benchmarkLabel || fund.lastBenchmark})`
                : ''}
            </li>
            <li className="lg-cat">
              <span aria-hidden="true" />
              Similar funds
            </li>
          </ul>
          <Sparkline rows={rows} label={name} />
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={id}>
            <table className="data-table" data-testid="history-table">
              <caption className="sr-only">Weekly returns for {name}, oldest first</caption>
              <thead>
                <tr>
                  <th scope="col">Week ending</th>
                  <th scope="col">Fund</th>
                  <th scope="col">Benchmark</th>
                  <th scope="col">Similar funds</th>
                  <th scope="col">Fund vs similar</th>
                  <th scope="col" className="left">
                    What moved it
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.week_ending} data-testid="history-row">
                    <th scope="row" className="left" style={{ fontWeight: 400 }}>
                      {shortDate(r.week_ending)}
                    </th>
                    <td className="num" data-testid="history-fund-wow">
                      {pct(r.wow)}
                    </td>
                    <td className="num">{pct(r.bm_wow)}</td>
                    <td className="num">{pct(r.cat_wow)}</td>
                    <td className="num">{pp(r.selection)}</td>
                    <td className="left">{(ATTRIBUTION[r.attribution] || {}).word || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="muted" data-testid="history-empty">
          No weekly snapshots yet. They are added every Saturday, or all at once with &ldquo;Fill 12 weeks of
          history&rdquo; on the <Link href="/funds">Funds page</Link>.
        </p>
      )}
    </div>
  );
}

export default async function HistoryPage() {
  const store = getStore();
  const funds = await listFundsView();
  const [snaps, reports] = await Promise.all([
    Promise.all(funds.map((f) => store.listSnapshots(f.code, WEEKS))),
    store.listReports(WEEKS),
  ]);
  const rowsFor = (i) =>
    (snaps[i] || []).slice().sort((a, b) => String(a.week_ending).localeCompare(String(b.week_ending)));

  return (
    <>
      <SiteHeader
        current="history"
        title="The last 12 weeks"
        purpose="Each fund's weekly return next to its benchmark and similar funds, so one bad week is not mistaken for a trend."
      />
      <main id="main" className="wrap">
        <Notices items={storeNotices(store.backend(), isDemo())} />
        <Section
          id="trend"
          className="row row-first"
          title="Week by week"
          note="The line shows 100 rupees grown by each week's return. The table has the exact numbers, oldest first."
        >
          {funds.length ? (
            funds.map((f, i) => <FundHistory key={f.code} fund={f} rows={rowsFor(i)} />)
          ) : (
            <p className="muted" data-testid="history-no-funds">
              No funds yet. Add them on the <Link href="/funds">Funds page</Link>.
            </p>
          )}
        </Section>
        <Section id="past" title="Past answers" note="The overall answer from each Saturday report.">
          {reports.length ? (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Past Saturday answers">
              <table className="data-table" data-testid="history-reports">
                <thead>
                  <tr>
                    <th scope="col">Week ending</th>
                    <th scope="col" className="left">
                      Answer
                    </th>
                    <th scope="col" className="left">
                      Why
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={r.week_ending} data-testid="history-report-row">
                      <td>{date(r.week_ending)}</td>
                      <td className="left">
                        <strong>{r.label}</strong>
                      </td>
                      <td className="left" style={{ whiteSpace: 'normal', minWidth: 240 }}>
                        {r.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">No reports yet.</p>
          )}
        </Section>
      </main>
    </>
  );
}
