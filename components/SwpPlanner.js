'use client';
import { useState } from 'react';
import { call } from './api';
import { rupees } from './format';

function lasted(months) {
  if (months == null) return 'Money outlives 100 years in this case';
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `Money lasts ${y} years${m ? ` ${m} months` : ''}`;
}

export default function SwpPlanner() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [result, setResult] = useState(null);

  async function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(
      [...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v).trim()]),
    );
    setBusy(true);
    setMsg('');
    const r = await call('POST', '/api/swp', {
      corpus: f.corpus,
      monthly: f.monthly,
      years: f.years,
      returns: [f.r1, f.r2, f.r3],
    });
    setBusy(false);
    if (r.ok) setResult(r.data);
    else {
      setResult(null);
      setMsg(r.data.error || 'The numbers could not be worked out.');
    }
  }

  return (
    <>
      <form className="stack-form" onSubmit={submit} data-testid="swp-form">
        <div className="form-grid">
          <label className="field">
            Starting corpus (₹)
            <input
              name="corpus"
              className="native"
              inputMode="numeric"
              autoComplete="off"
              data-testid="swp-corpus"
            />
          </label>
          <label className="field">
            Monthly withdrawal (₹)
            <input
              name="monthly"
              className="native"
              inputMode="numeric"
              autoComplete="off"
              data-testid="swp-monthly"
            />
          </label>
          <label className="field">
            Years it should last
            <input
              name="years"
              className="native"
              inputMode="numeric"
              autoComplete="off"
              data-testid="swp-years"
            />
          </label>
        </div>
        <div className="form-grid">
          <label className="field">
            Case 1: yearly return (%)
            <input
              name="r1"
              className="native"
              inputMode="decimal"
              autoComplete="off"
              placeholder="e.g. 4"
              data-testid="swp-r1"
            />
          </label>
          <label className="field">
            Case 2: yearly return (%)
            <input
              name="r2"
              className="native"
              inputMode="decimal"
              autoComplete="off"
              placeholder="e.g. 8"
              data-testid="swp-r2"
            />
          </label>
          <label className="field">
            Case 3: yearly return (%)
            <input
              name="r3"
              className="native"
              inputMode="decimal"
              autoComplete="off"
              placeholder="e.g. 12"
              data-testid="swp-r3"
            />
          </label>
        </div>
        <div>
          <button type="submit" className="solid-btn" disabled={busy} data-testid="swp-submit">
            Work out three cases
          </button>
        </div>
        {msg ? (
          <p className="form-msg form-msg-bad" role="alert" data-testid="swp-error">
            {msg}
          </p>
        ) : null}
      </form>
      {result ? (
        <div data-testid="swp-result">
          <p className="illustration-label" data-testid="swp-illustration">
            Illustration only. These cases come from the numbers you typed. They are not a forecast, and no
            return is guaranteed.
          </p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Three illustrated cases">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Yearly return you typed</th>
                  <th scope="col" className="left">
                    How long the money lasts
                  </th>
                  <th scope="col">Balance after {result.input.years} years</th>
                </tr>
              </thead>
              <tbody>
                {result.cases.map((c, i) => (
                  <tr key={i} data-testid="swp-case">
                    <td className="num">{c.annualReturnPct}%</td>
                    <td className="left" style={{ whiteSpace: 'normal' }}>
                      {lasted(c.months_lasted)}
                    </td>
                    <td className="num">{c.end_balance > 0 ? rupees(c.end_balance) : '₹0'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Each month the balance grows by one twelfth of the yearly return, then the withdrawal is taken at
            month end. Tax, fees and changing returns are not included.
          </p>
        </div>
      ) : null}
    </>
  );
}
