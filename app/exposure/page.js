import { getStore, isDemo } from '../_server/engine';
import { exposureView, todayIso } from '../_server/decision';
import { listFundsView } from '../_server/funds';
import SiteHeader from '../../components/SiteHeader';
import Section from '../../components/Section';
import Notices, { storeNotices } from '../../components/Notices';
import ExposureImport from '../../components/ExposureImport';
import { AdviceBanner, StalenessBadge, fundShortName } from '../../components/DecisionParts';
import { date } from '../../components/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Exposure · Mutual Feeling' };

const w = (v) => `${Number(v).toFixed(1)}%`;

export default async function ExposurePage() {
  const store = getStore();
  const today = todayIso();
  const [funds, rows] = await Promise.all([listFundsView(), store.listExposure()]);
  const names = new Map(funds.map((f) => [String(f.code), fundShortName(f)]));
  const nameOf = (c) => names.get(String(c)) || `Scheme ${c}`;
  const view = exposureView(rows, today);
  const badge = (code) => {
    const d = view.disclosure.find((x) => String(x.scheme_code) === String(code));
    return d ? <StalenessBadge level={d.level} ageDays={d.age_days} asOf={d.as_of} /> : null;
  };

  return (
    <>
      <SiteHeader
        current="exposure"
        title="What the funds hold"
        purpose="Sectors and overlap across your funds, from the latest portfolio each fund house disclosed. These figures lag, so every one carries its date."
      />
      <main id="main" className="wrap" data-testid="exposure-page">
        <AdviceBanner />
        <Notices items={storeNotices(store.backend(), isDemo())} />
        {!view ? (
          <Section
            id="empty"
            className="row row-first"
            title="No exposure loaded"
            note="Nothing is shown until real disclosed figures are imported."
          >
            <p className="prose" data-testid="exposure-empty">
              No exposure loaded. Exposure comes from the monthly portfolio each fund house publishes. Import
              it below as CSV, with the disclosure date on every line.
            </p>
          </Section>
        ) : (
          <>
            <Section
              id="disclosure"
              className="row row-first"
              title="Disclosure dates"
              note="When each fund house published the figures used here."
            >
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Disclosure dates">
                <table className="data-table" data-testid="exposure-disclosure">
                  <thead>
                    <tr>
                      <th scope="col">Fund</th>
                      <th scope="col">Disclosed on</th>
                      <th scope="col" className="left">
                        Age
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.disclosure.map((d) => (
                      <tr key={d.scheme_code} data-testid="exposure-disclosure-row">
                        <td className="left">{nameOf(d.scheme_code)}</td>
                        <td className="num">{date(d.as_of)}</td>
                        <td className="left">
                          <StalenessBadge level={d.level} ageDays={d.age_days} asOf={d.as_of} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
            <Section
              id="sectors"
              title="Sectors, looked through"
              note="Funds are weighted equally because no amounts are stored. Each figure shows how old its disclosure is."
            >
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Sector exposure">
                <table className="data-table" data-testid="exposure-sectors">
                  <thead>
                    <tr>
                      <th scope="col">Sector</th>
                      <th scope="col">Weight</th>
                      <th scope="col" className="left">
                        Age of figure
                      </th>
                      <th scope="col" className="left">
                        By fund
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.sectors.map((s) => (
                      <tr key={s.sector} data-testid="exposure-sector-row">
                        <td className="left">{s.sector}</td>
                        <td className="num">{w(s.weight)}</td>
                        <td className="left">
                          <StalenessBadge
                            level={s.level}
                            ageDays={Math.max(
                              ...s.byFund.map(
                                (b) =>
                                  (
                                    view.disclosure.find(
                                      (d) => String(d.scheme_code) === String(b.scheme_code),
                                    ) || {}
                                  ).age_days || 0,
                              ),
                            )}
                          />
                        </td>
                        <td className="left" style={{ whiteSpace: 'normal' }}>
                          {s.byFund.map((b) => (
                            <span key={b.scheme_code} className="by-fund">
                              {nameOf(b.scheme_code)} {w(b.weight)} {badge(b.scheme_code)}
                            </span>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
            <Section
              id="overlap"
              title="Same holding in more than one fund"
              note="Where two or more of your funds hold the same company."
            >
              {view.overlap.length ? (
                <div className="table-scroll" tabIndex={0} role="region" aria-label="Overlapping holdings">
                  <table className="data-table" data-testid="exposure-overlap">
                    <thead>
                      <tr>
                        <th scope="col">Holding</th>
                        <th scope="col" className="left">
                          Weight in each fund
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.overlap.map((o) => (
                        <tr key={o.name} data-testid="exposure-overlap-row">
                          <td className="left">{o.name}</td>
                          <td className="left" style={{ whiteSpace: 'normal' }}>
                            {o.funds.map((b) => (
                              <span key={b.scheme_code} className="by-fund">
                                {nameOf(b.scheme_code)} {w(b.weight)} {badge(b.scheme_code)}
                              </span>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted" data-testid="exposure-no-overlap">
                  No holding appears in more than one fund in the imported data.
                </p>
              )}
            </Section>
          </>
        )}
        <Section
          id="import"
          title="Import exposure"
          note="CSV from a fund factsheet or the fund house's monthly portfolio file."
        >
          <ExposureImport />
        </Section>
      </main>
    </>
  );
}
