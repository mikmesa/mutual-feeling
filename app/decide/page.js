import Link from 'next/link';
import { getStore, isDemo } from '../_server/engine';
import { evaluateRules } from '../_server/decision';
import { listFundsView } from '../_server/funds';
import SiteHeader from '../../components/SiteHeader';
import Section from '../../components/Section';
import Notices, { storeNotices } from '../../components/Notices';
import { ACTION_WORD, AdviceBanner, fundShortName } from '../../components/DecisionParts';
import { date } from '../../components/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Decide · Mutual Feeling' };

export default async function DecidePage() {
  const store = getStore();
  const [funds, rules, decisions] = await Promise.all([
    listFundsView(),
    store.listRules({ activeOnly: true }),
    store.listDecisions({ limit: 500 }),
  ]);
  const rows = await Promise.all(
    funds.map(async (f) => {
      const snaps = await store.listSnapshots(f.code, 12);
      const own = rules.filter((r) => r.scheme_code == null || String(r.scheme_code) === String(f.code));
      const evaluated = evaluateRules(own, snaps);
      return {
        fund: f,
        ruleCount: own.length,
        fired: evaluated.filter((e) => e.fired),
        last: decisions.find((d) => String(d.scheme_code) === String(f.code)) || null,
      };
    }),
  );

  return (
    <>
      <SiteHeader
        current="decide"
        title="Your funds and your own rules"
        purpose="Which of the rules you wrote have fired, and what you last decided. Open a fund to see the reasons."
      />
      <main id="main" className="wrap" data-testid="decide-page">
        <AdviceBanner />
        <Notices items={storeNotices(store.backend(), isDemo())} />
        <Section
          id="funds"
          className="row row-first"
          title="Funds"
          note="Rules are checked against the last 12 weekly snapshots."
        >
          {rows.length ? (
            <ul className="fund-list" data-testid="decide-list">
              {rows.map(({ fund, ruleCount, fired, last }) => (
                <li key={fund.code} className="decide-row" data-testid="decide-row" data-code={fund.code}>
                  <p className="fund-row-title">
                    <Link href={`/decide/${fund.code}`} data-testid="decide-link">
                      {fundShortName(fund)}
                    </Link>
                  </p>
                  <p className="fund-row-meta" data-testid="decide-rules">
                    {ruleCount
                      ? `${fired.length} of ${ruleCount} of your rules fired`
                      : 'No rules written yet'}
                    {fired.length ? `: ${fired.map((e) => e.rule.label).join('; ')}` : ''}
                  </p>
                  <p className="fund-row-meta" data-testid="decide-last">
                    {last
                      ? `Last decision: ${ACTION_WORD[last.action] || last.action} on ${date(
                          String(last.created_at || '').slice(0, 10),
                        )}. Reason: ${last.reason}`
                      : 'No decision recorded yet.'}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              No funds yet. Add them on the <Link href="/funds">Funds page</Link>.
            </p>
          )}
        </Section>
      </main>
    </>
  );
}
