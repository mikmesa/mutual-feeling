import Link from 'next/link';
import { getStore, isDemo } from '../_server/engine';
import { listFundsView } from '../_server/funds';
import SiteHeader from '../../components/SiteHeader';
import Section from '../../components/Section';
import Notices, { storeNotices } from '../../components/Notices';
import FundsManager from '../../components/FundsManager';
import RunButtons from '../../components/RunButtons';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Funds · Mutual Feeling' };

export default async function FundsPage() {
  const store = getStore();
  const notices = storeNotices(store.backend(), isDemo());
  const funds = await listFundsView();

  return (
    <>
      <SiteHeader
        current="funds"
        title="Your funds"
        purpose="Add a fund with its scheme code, set the monthly SIP, or remove it. Changes show in the next report."
      />
      <main id="main" className="wrap">
        <Notices items={notices} />
        <FundsManager initialFunds={funds} />
        <Section
          id="run"
          title="Run now"
          note="The site does these on its own every night and every Saturday morning. Use these to catch up straight away."
        >
          <RunButtons />
        </Section>
        <p className="small muted" data-testid="funds-edits-link">
          Anyone with the link can change these funds. Every change is recorded in the{' '}
          <Link href="/edits">edit log</Link>.
        </p>
      </main>
    </>
  );
}
