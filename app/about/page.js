import SiteHeader from '../../components/SiteHeader';
import Section from '../../components/Section';

export const metadata = { title: 'How it works · Mutual Feeling' };

export default function AboutPage() {
  return (
    <>
      <SiteHeader
        current="about"
        title="How the numbers are worked out"
        purpose="Every number is calculated by fixed rules from public data. The AI only puts those numbers into plain words."
      />
      <main id="main" className="wrap" data-testid="about">
        <Section id="returns" className="row row-first" title="Returns" note="Week, month and year so far.">
          <ul className="about-list">
            <li>
              Each fund&rsquo;s price per unit (its NAV) is fetched every night from mfapi.in, which
              republishes the figures every fund house reports to AMFI.
            </li>
            <li>
              <strong>This week</strong> compares the latest NAV with the NAV seven days earlier.{' '}
              <strong>This month</strong> compares it with the same day last month. <strong>This year</strong>{' '}
              compares it with the last NAV of December.
            </li>
            <li>When a day has no NAV (a weekend or a market holiday), the last NAV before it is used.</li>
            <li>
              A return is simply the change in price: (new NAV &divide; old NAV &minus; 1) &times; 100.
              Nothing is annualised.
            </li>
          </ul>
        </Section>
        <Section id="compare" title="What a fund is compared with" note="Two yardsticks for every fund.">
          <ul className="about-list">
            <li>
              <strong>Its benchmark</strong>: the index the fund says it tries to beat, such as the Nifty 50
              for a large-company fund. Where possible the site uses an index fund that tracks that index,
              because an index fund&rsquo;s price includes reinvested dividends, just like the fund&rsquo;s.
              When none exists it uses the index level, which leaves dividends out and so looks a little
              lower.
            </li>
            <li>
              <strong>Similar funds</strong>: up to 40 funds in the same category with the same plan (Direct
              or Regular). The middle return of the group is used, so one unusual fund cannot pull the
              comparison off. If fewer than five similar funds are found, the report says the peer data is
              limited and does not judge the fund on it.
            </li>
            <li>
              If the site has to use a stand-in (for example the S&P 500 for an overseas fund whose own index
              has no public series), the report says so under &ldquo;Data caveats&rdquo;.
            </li>
          </ul>
        </Section>
        <Section
          id="why"
          title="Market, segment or this fund?"
          note="The question behind every Saturday report."
        >
          <ul className="about-list">
            <li>
              <strong>Market-wide</strong>: the fund moved about as much as similar funds, and the whole
              market made the bigger move.
            </li>
            <li>
              <strong>Segment-wide</strong>: the fund moved with similar funds, but that whole group did
              noticeably better or worse than the main index (for example, small companies had a bad week).
            </li>
            <li>
              <strong>This fund</strong>: the fund did noticeably better or worse than similar funds. For
              share funds &ldquo;noticeably&rdquo; means more than 0.75 percentage points in a week; for debt
              funds 0.10; for overseas funds 1.0.
            </li>
          </ul>
        </Section>
        <Section id="answer" title="The overall answer" note="Decided by rules, never by the AI.">
          <ul className="about-list">
            <li>
              A fund is <strong>worth watching</strong> if it trailed similar funds in at least three of the
              last four weeks, or is more than 3 points behind them this year (0.5 points for a debt fund).
            </li>
            <li>
              <strong>Consider reviewing your allocation</strong> if two or more funds are worth watching, or
              a watched small-company fund makes up more than half of the monthly SIP, or the whole portfolio
              is more than 3 points behind its benchmarks this year.
            </li>
            <li>
              <strong>One fund worth watching</strong> if exactly one is. Otherwise{' '}
              <strong>No action needed</strong>.
            </li>
          </ul>
        </Section>
        <Section id="ai" title="Where the AI comes in" note="Gemini Flash, for wording only.">
          <ul className="about-list">
            <li>
              Google&rsquo;s Gemini Flash is given the computed numbers and up to eight news headlines, and
              writes three sentences per fund. It is told not to use jargon, not to guess causes, and never to
              suggest buying or selling.
            </li>
            <li>
              Every number it writes is checked against the computed numbers. If anything does not match, it
              is asked once more; if it still fails, a fixed template is used instead. The report says which
              was used.
            </li>
          </ul>
        </Section>
        <Section id="sources" title="Sources and limits" note="What this can and cannot tell you.">
          <ul className="about-list">
            <li>
              Sources: mfapi.in and AMFI for fund prices and categories; Yahoo Finance for index levels;
              Google News for headlines. Every Saturday report is kept so trends can be seen over time.
            </li>
            <li>
              Fund prices are published once a day, after the market closes. Overseas funds are often a few
              days behind; the report marks this.
            </li>
            <li>
              A week is a short time. One bad week means little; three out of four is a pattern worth a look.
            </li>
            <li>
              This site describes what happened. It does not predict anything and is not investment advice.
            </li>
          </ul>
        </Section>
      </main>
    </>
  );
}
