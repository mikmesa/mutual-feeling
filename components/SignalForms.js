'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { call } from './api';

export function SignalForm({ funds, sectors, today }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const body = Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)]));
    setBusy(true);
    setMsg(null);
    const r = await call('POST', '/api/signals', body);
    setBusy(false);
    if (r.ok) {
      setMsg({ good: true, text: 'Saved as your own note.' });
      form.reset();
      router.refresh();
    } else {
      setMsg({ good: false, text: r.data.error || 'The signal could not be saved.' });
    }
  }

  return (
    <form className="stack-form" onSubmit={submit} data-testid="signal-form">
      <div className="form-grid">
        <label className="field">
          Fund
          <select name="scheme_code" className="native" defaultValue="" data-testid="signal-fund">
            <option value="">No fund (use a sector)</option>
            {funds.map((f) => (
              <option key={f.code} value={f.code}>
                {f.short}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Sector (if not a fund)
          <input
            name="sector"
            className="native"
            list="sector-list"
            maxLength={80}
            autoComplete="off"
            data-testid="signal-sector"
          />
          <datalist id="sector-list">
            {sectors.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <label className="field">
          Direction
          <select name="direction" className="native" defaultValue="watch" data-testid="signal-direction">
            <option value="up">Up</option>
            <option value="down">Down</option>
            <option value="watch">Watch</option>
          </select>
        </label>
        <label className="field">
          Date of the signal
          <input
            name="signal_date"
            type="date"
            className="native"
            defaultValue={today}
            required
            data-testid="signal-date"
          />
        </label>
        <label className="field">
          Confidence
          <select name="confidence" className="native" defaultValue="medium" data-testid="signal-confidence">
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
        <label className="field">
          Source link (optional)
          <input
            name="source_url"
            type="url"
            className="native"
            maxLength={500}
            placeholder="https://"
            data-testid="signal-source"
          />
        </label>
      </div>
      <label className="field">
        Note (required)
        <textarea
          name="note"
          className="native"
          rows={3}
          maxLength={1000}
          placeholder="What you saw or heard, in your own words."
          data-testid="signal-note"
        />
      </label>
      <div>
        <button type="submit" className="solid-btn" disabled={busy} data-testid="signal-submit">
          Save signal
        </button>
      </div>
      {msg ? (
        <p
          className={`form-msg ${msg.good ? 'form-msg-good' : 'form-msg-bad'}`}
          role="status"
          data-testid="signal-msg"
        >
          {msg.text}
        </p>
      ) : null}
    </form>
  );
}

export function ConfirmButton({ id }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function confirm() {
    setBusy(true);
    setErr('');
    const r = await call('PATCH', `/api/signals/${encodeURIComponent(id)}`, { confirmed: true });
    setBusy(false);
    if (r.ok) router.refresh();
    else setErr(r.data.error || 'Could not confirm.');
  }
  return (
    <span>
      <button
        type="button"
        className="outline-btn"
        onClick={confirm}
        disabled={busy}
        data-testid="signal-confirm"
      >
        I have checked this: confirm
      </button>
      {err ? (
        <span className="form-msg form-msg-bad" role="alert">
          {err}
        </span>
      ) : null}
    </span>
  );
}
