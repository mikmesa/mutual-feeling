import { compactName } from '../lib/names';
import { ATTRIBUTION, BENCHMARK_KIND, isNum, pct, pp } from './format';

const WINDOWS = [
  { key: 'wow', label: 'This week' },
  { key: 'mom', label: 'This month' },
  { key: 'ytd', label: 'This year' },
];

// The short name from the data (compacted again for reports saved before names were shortened).
function shortName(fund) {
  return compactName(fund.shortName || fund.name);
}

export default function FundCard({ fund }) {
  // A clear gap to both the benchmark and similar funds wins over the class, so the tag never says
  // "Market-wide" next to a sentence saying the fund did worse than both.
  const rel = fund.attribution && fund.attribution.relation;
  const attr =
    rel === 'lagged'
      ? { word: 'Behind both', tone: 'fund', help: 'Below its benchmark and similar funds this week.' }
      : rel === 'beat'
        ? { word: 'Ahead of both', tone: 'fund', help: 'Above its benchmark and similar funds this week.' }
        : (fund.attribution && ATTRIBUTION[fund.attribution.class]) || null;
  const bm = fund.benchmark || {};
  const cat = (fund.category && fund.category.median) || {};
  const avg = (fund.category && fund.category.mean) || {};
  const hasAvg = Object.values(avg).some(isNum);
  const peers = fund.category && fund.category.peerCount;
  const ret = fund.returns || {};
  const sel = fund.attribution && fund.attribution.selection;
  const headingId = `fund-${fund.schemeCode}`;
  return (
    <article
      className="fund-card"
      data-testid="fund-card"
      data-code={fund.schemeCode}
      aria-labelledby={headingId}
    >
      <div className="fund-head">
        <h3 id={headingId} className="fund-name" data-testid="fund-name">
          {shortName(fund)}
        </h3>
        {attr ? (
          <span className={`tag tag-${attr.tone}`} data-testid="fund-attribution" title={attr.help}>
            {attr.word}
          </span>
        ) : null}
      </div>
      <p className="fund-code muted small">
        Scheme {fund.schemeCode}
        {fund.name && String(fund.name).split(' - ')[0] !== shortName(fund)
          ? ` · ${String(fund.name).split(' - ')[0]}`
          : ''}
        {attr && attr.tone === 'fund' && isNum(sel)
          ? ` · ${sel < 0 ? 'behind' : 'ahead of'} similar funds by ${pp(Math.abs(sel)).replace('+', '')} this week`
          : ''}
      </p>
      <ol className="fund-sentences">
        {(fund.sentences || []).map((s, i) => (
          <li key={i} data-testid="fund-sentence">
            {s}
          </li>
        ))}
      </ol>
      <table className="returns" data-testid="fund-returns">
        <caption className="sr-only">
          Returns for {shortName(fund)} compared with its benchmark and similar funds
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Period</span>
            </th>
            <th scope="col">Fund</th>
            <th scope="col">Benchmark</th>
            <th scope="col">Similar funds</th>
            {hasAvg ? <th scope="col">Category average</th> : null}
          </tr>
        </thead>
        <tbody>
          {WINDOWS.map((w) => (
            <tr key={w.key}>
              <th scope="row">{w.label}</th>
              <td className="num num-lead" data-testid={`fund-return-${w.key}`}>
                {pct(ret[w.key])}
              </td>
              <td className="num" data-testid={`fund-benchmark-${w.key}`}>
                {pct(bm[w.key])}
              </td>
              <td className="num" data-testid={`fund-category-${w.key}`}>
                {pct(cat[w.key])}
              </td>
              {hasAvg ? (
                <td className="num" data-testid={`fund-category-avg-${w.key}`}>
                  {pct(avg[w.key])}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fund-foot">
        Benchmark: {bm.label || 'not set'}
        {bm.kind && BENCHMARK_KIND[bm.kind] ? `, measured with ${BENCHMARK_KIND[bm.kind]}` : ''}. Similar
        funds:{' '}
        {isNum(peers) ? `middle return of ${peers} ${peers === 1 ? 'fund' : 'funds'}` : 'not available'}
        {hasAvg
          ? '; category average: the plain average of the same funds (one unusual fund can pull it)'
          : ''}
        .{bm.note ? ` ${bm.note}` : ''}
      </p>
    </article>
  );
}
