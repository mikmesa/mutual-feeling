import Link from 'next/link';
import { getStore, isDemo } from './_server/engine';
import { normReport } from './_server/report';
import SiteHeader from '../components/SiteHeader';
import Section from '../components/Section';
import Notices, { storeNotices } from '../components/Notices';
import FundCard from '../components/FundCard';
import {
  AsOf,
  Caveats,
  Headlines,
  MarketHeadlines,
  MarketStrip,
  PointerBlock,
  Weights,
  WhatChanged,
  caveatsFor,
} from '../components/ReportParts';
import { date, dateTimeIst, labelTone } from '../components/format';

export const dynamic = 'force-dynamic';

const GENERATOR = {
  gemini: (model) =>
    `Written by Gemini (${model || 'gemini-flash-latest'}) from the computed numbers, then checked number by number.`,
  template: () =>
    'Written from a fixed template from the computed numbers (the AI writer was not used this week).',
};

export default async function ReportPage() {
  const store = getStore();
  const report = normReport(await store.getLatestReport());
  const notices = storeNotices(store.backend(), isDemo());

  if (!report) {
    return (
      <>
        <SiteHeader
          current="report"
          title="Saturday report"
          purpose="A plain-language look at Meera's five funds, every week."
        />
        <main id="main" className="wrap">
          <Notices items={notices} />
          <section className="row row-first message" data-testid="report-empty">
            <div className="row-label">
              <span className="m-half" aria-hidden="true" />
            </div>
            <div className="row-body">
              <h2>No report yet</h2>
              <p>
                The first report is written on Saturday morning. To build one now, add the funds on the{' '}
                <Link href="/funds">Funds page</Link> and press &ldquo;Fill 12 weeks of history&rdquo;, then
                &ldquo;Write this week&rsquo;s report&rdquo;.
              </p>
            </div>
          </section>
        </main>
      </>
    );
  }

  const body = report.body || {};
  const funds = body.funds || [];
  const market = body.market || {};
  const inconclusive = report.inconclusive === true || body.assessment?.inconclusive === true;
  const tone = inconclusive ? labelTone('One fund worth watching') : labelTone(report.label);
  const gen = GENERATOR[report.generator] ? GENERATOR[report.generator](report.model) : null;

  return (
    <>
      <SiteHeader
        current="report"
        title="Saturday report"
        purpose={
          <>
            <AsOf report={report} />. Written {dateTimeIst(report.created_at)}.
          </>
        }
      />
      <main id="main" className="wrap">
        <Notices items={notices} />
        <section
          className={`row row-first assessment assessment-${tone}`}
          aria-labelledby="assessment-heading"
        >
          <div className="row-label">
            <h2 id="assessment-heading">Overall</h2>
            <p>One of three answers, decided by fixed rules, never by the AI.</p>
            <span className="m-half" aria-hidden="true" />
          </div>
          <div className="row-body">
            {inconclusive ? (
              <div className="inconclusive-banner" role="status" data-testid="report-inconclusive">
                <strong>Inconclusive: some data is missing or stale.</strong> The rules will not call this
                week reassuring until the gaps below are filled.
              </div>
            ) : null}
            <p className="assessment-label" data-testid="report-label">
              {inconclusive ? 'Inconclusive' : report.label}
            </p>
            <p className="assessment-reason" data-testid="report-reason">
              {report.reason}
            </p>
            {report.headline ? (
              <p className="assessment-headline" data-testid="report-headline">
                {report.headline}
              </p>
            ) : null}
            <WhatChanged changes={body.changes} />
          </div>
        </section>

        <Section
          id="market"
          title="The market this week"
          note="How the three main Indian share indices moved over the week."
        >
          <MarketStrip indices={market.indices} />
          <MarketHeadlines items={market.headlines} />
        </Section>

        <div className="dot-strip" aria-hidden="true" />

        <Section
          id="funds"
          title="Your funds"
          note="Three sentences per fund: how it did, how that compares, and whether it was the market, its segment or the fund itself."
          extra={<Link href="/history">See the last 12 weeks</Link>}
        >
          <div className="fund-grid" data-testid="fund-cards">
            {funds.map((f) => (
              <FundCard key={f.schemeCode} fund={f} />
            ))}
          </div>
        </Section>

        <Section
          id="caveats"
          title="Data caveats"
          note="Where a number is late, borrowed or thin, it says so here."
        >
          <Caveats items={caveatsFor(report)} />
        </Section>

        <Section
          id="headlines"
          title="Headlines used"
          note="The only news the report was allowed to mention."
        >
          <Headlines items={market.headlines} />
        </Section>

        <Section
          id="weights"
          title="Weights used"
          note="Each fund's share of the monthly SIP, used for the overall answer. Equal when no SIP is set."
        >
          <Weights weights={body.weights} funds={funds} />
        </Section>

        <Section id="pointer" title="Look further" note="What the weekly numbers cannot show.">
          <PointerBlock />
        </Section>

        <Section id="sources" title="Sources" note="Where every number comes from.">
          <div data-testid="report-sources">
            {body.sources && body.sources.length ? (
              <ul className="about-list small-list">
                {body.sources.map((src) => (
                  <li key={src}>{src}</li>
                ))}
              </ul>
            ) : (
              <p className="prose">
                Fund prices (NAV) from mfapi.in and AMFI, up to {date(report.asOf || report.week_ending)}.
                Index levels from Yahoo Finance, or an index fund that tracks the same index when Yahoo has no
                series. Headlines from Google News.
              </p>
            )}
            <p className="prose">
              {gen} <Link href="/about">How the numbers are worked out</Link>.
            </p>
          </div>
        </Section>
      </main>
    </>
  );
}
