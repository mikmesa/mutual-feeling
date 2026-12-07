'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { call } from './api';

export function DecisionForm({ code }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, String(v)]));
    setBusy(true);
    setMsg(null);
    const r = await call('POST', '/api/decisions', { ...body, scheme_code: code });
    setBusy(false);
    if (r.ok) {
      setMsg({ good: true, text: 'Decision saved with your reason.' });
      form.reset();
      router.refresh();
    } else {
      setMsg({ good: false, text: r.data.error || 'The decision could not be saved.' });
    }
  }

  return (
    <form className="stack-form" onSubmit={submit} data-testid="decision-form">
      <div className="form-grid">
        <label className="field">
          Decision
          <select name="action" className="native" defaultValue="continue" data-testid="decision-action">
            <option value="continue">Continue as is</option>
            <option value="watch">Keep watching</option>
            <option value="reduce">Reduce the holding</option>
            <option value="exit">Exit the fund</option>
          </select>
        </label>
        <label className="field">
          Check back on (optional)
          <input name="check_back_date" type="date" className="native" data-testid="decision-checkback" />
        </label>
      </div>
      <label className="field">
        Reason (required)
        <textarea
          name="reason"
          className="native"
          rows={3}
          maxLength={1000}
          placeholder="Why you chose this, in your own words."
          data-testid="decision-reason"
        />
      </label>
      <div>
        <button type="submit" className="solid-btn" disabled={busy} data-testid="decision-submit">
          Record decision
        </button>
      </div>
      {msg ? (
        <p
          className={`form-msg ${msg.good ? 'form-msg-good' : 'form-msg-bad'}`}
          role="status"
          data-testid="decision-msg"
        >
          {msg.text}
        </p>
      ) : null}
    </form>
  );
}

const KINDS = {
  behind_peers_weeks: 'Behind similar funds for several weeks',
  ytd_gap_below: 'Year to date gap against similar funds',
  fund_specific_weeks: 'Cause was the fund itself for several weeks',
};

export function RuleForm({ code }) {
  const router = useRouter();
  const [kind, setKind] = useState('behind_peers_weeks');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(
      [...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v)]),
    );
    const params =
      kind === 'ytd_gap_below' ? { points: f.points } : { weeks: f.weeks, threshold: f.threshold };
    setBusy(true);
    setMsg(null);
    const r = await call('POST', '/api/rules', {
      kind,
      params,
      scheme_code: f.scope === 'all' ? null : code,
    });
    setBusy(false);
    if (r.ok) {
      setMsg({ good: true, text: 'Rule added.' });
      router.refresh();
    } else setMsg({ good: false, text: r.data.error || 'The rule could not be added.' });
  }

  return (
    <form className="stack-form" onSubmit={submit} data-testid="rule-form">
      <div className="form-grid">
        <label className="field">
          Rule
          <select
            className="native"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            data-testid="rule-kind"
          >
            {Object.entries(KINDS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {kind === 'ytd_gap_below' ? (
          <label className="field">
            Points (zero or below, e.g. -3)
            <input
              name="points"
              className="native"
              defaultValue="-3"
              inputMode="decimal"
              data-testid="rule-points"
            />
          </label>
        ) : (
          <>
            <label className="field">
              Out of the last (weeks)
              <input
                name="weeks"
                className="native"
                defaultValue="4"
                inputMode="numeric"
                data-testid="rule-weeks"
              />
            </label>
            <label className="field">
              Fires at this many weeks
              <input
                name="threshold"
                className="native"
                defaultValue={kind === 'behind_peers_weeks' ? '3' : '2'}
                inputMode="numeric"
                data-testid="rule-threshold"
              />
            </label>
          </>
        )}
        <label className="field">
          Applies to
          <select name="scope" className="native" defaultValue="fund" data-testid="rule-scope">
            <option value="fund">This fund only</option>
            <option value="all">Every fund</option>
          </select>
        </label>
      </div>
      <div>
        <button type="submit" className="solid-btn" disabled={busy} data-testid="rule-submit">
          Add rule
        </button>
      </div>
      {msg ? (
        <p
          className={`form-msg ${msg.good ? 'form-msg-good' : 'form-msg-bad'}`}
          role="status"
          data-testid="rule-msg"
        >
          {msg.text}
        </p>
      ) : null}
    </form>
  );
}

export function RemoveRule({ id }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    const r = await call('DELETE', `/api/rules/${encodeURIComponent(id)}`);
    setBusy(false);
    if (r.ok) router.refresh();
  }
  return (
    <button type="button" className="link-btn" onClick={remove} disabled={busy} data-testid="rule-remove">
      Remove rule
    </button>
  );
}
