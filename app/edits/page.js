import { getStore, isDemo, normFund } from '../_server/engine';
import SiteHeader from '../../components/SiteHeader';
import Section from '../../components/Section';
import Notices, { storeNotices } from '../../components/Notices';
import { fundShortName } from '../../components/DecisionParts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Edit log · Mutual Feeling' };

const IST = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function when(at) {
  const t = Date.parse(at || '');
  return Number.isFinite(t) ? `${IST.format(new Date(t))} IST` : 'unknown time';
}

function target(e, names) {
  const d = e.detail && typeof e.detail === 'object' ? e.detail : {};
  const code = d.code ?? d.scheme_code;
  const bits = [];
  if (code != null) bits.push(names.get(String(code)) || `Scheme ${code}`);
  if (d.id != null && code == null) bits.push(`item ${d.id}`);
  if (d.monthlySip != null || d.monthly_sip != null) bits.push(`SIP ₹${d.monthlySip ?? d.monthly_sip}`);
  if (d.benchmarkLabel) bits.push(`benchmark “${d.benchmarkLabel}”`);
  if (d.kind && /job/.test(e.action || '') === false) bits.push(String(d.kind));
  return bits.join(' · ');
}

export default async function EditsPage() {
  const store = getStore();
  const [edits, funds] = await Promise.all([store.listEdits(200), store.listFunds({ activeOnly: false })]);
  const names = new Map(funds.map((f) => [String(f.scheme_code ?? f.code), fundShortName(normFund(f))]));
  return (
    <>
      <SiteHeader
        current="edits"
        title="Edit log"
        purpose="Every change made through this site, newest first. The site can be edited by anyone with the link, so this is how you can tell what changed, when, and roughly from where."
      />
      <main id="main" className="wrap" data-testid="edits-page">
        <Notices items={storeNotices(store.backend(), isDemo())} />
        <Section
          id="log"
          className="row row-first"
          title="Changes"
          note="Places come from the network and are approximate. Failed attempts are listed too."
        >
          {edits.length === 0 ? (
            <p className="empty" data-testid="edits-empty">
              No changes have been made through the site yet.
            </p>
          ) : (
            <div className="table-scroll">
              <table className="data-table" data-testid="edits-table">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">What</th>
                    <th scope="col">Result</th>
                    <th scope="col">From</th>
                  </tr>
                </thead>
                <tbody>
                  {edits.map((e) => (
                    <tr key={e.id} data-testid="edit-row">
                      <td>{when(e.at)}</td>
                      <td>
                        {e.action}
                        {target(e, names) ? <span className="small muted"> · {target(e, names)}</span> : null}
                      </td>
                      <td>
                        {e.ok ? 'Done' : `Refused (${e.status})`}
                        {!e.ok && e.detail && e.detail.error ? (
                          <span className="small muted"> · {e.detail.error}</span>
                        ) : null}
                      </td>
                      <td>{[e.place, e.device].filter(Boolean).join(' · ') || 'Unknown'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </main>
    </>
  );
}
