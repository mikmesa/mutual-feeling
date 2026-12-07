import SiteHeader from '../../components/SiteHeader';
import Section from '../../components/Section';
import SwpPlanner from '../../components/SwpPlanner';
import { AdviceBanner } from '../../components/DecisionParts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Withdrawals · Mutual Feeling' };

export default function SwpPage() {
  return (
    <>
      <SiteHeader
        current="swp"
        title="How long could a monthly withdrawal last"
        purpose="Type your own numbers. You see three illustrated cases, one for each yearly return you choose."
      />
      <main id="main" className="wrap" data-testid="swp-page">
        <AdviceBanner />
        <Section
          id="swp"
          className="row row-first"
          title="Your assumptions"
          note="Nothing is filled in for you. Every number is yours."
        >
          <SwpPlanner />
        </Section>
      </main>
    </>
  );
}
