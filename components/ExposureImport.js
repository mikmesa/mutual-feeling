'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { call } from './api';

const HEADER = 'scheme_code,as_of,kind,name,sector,weight,source_url';

export default function ExposureImport() {
  const router = useRouter();
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await call('POST', '/api/exposure/import', { csv });
    setBusy(false);
    if (r.ok) {
      setMsg({ good: true, text: `Imported ${r.data.imported} lines.` });
      setCsv('');
      router.refresh();
    } else {
      setMsg({ good: false, text: r.data.error || 'The import failed.', errors: r.data.errors || [] });
    }
  }

  return (
    <form className="stack-form" onSubmit={submit} data-testid="exposure-import-form">
      <label className="field">
        CSV text
        <textarea
          className="native mono"
          rows={7}
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          placeholder={HEADER}
          spellCheck={false}
          data-testid="exposure-csv"
        />
      </label>
      <p className="muted small">
        First line: <code>{HEADER}</code>. <code>kind</code> is <code>sector</code> or <code>holding</code>.{' '}
        <code>as_of</code> is the date the fund house disclosed the figures (YYYY-MM-DD). <code>weight</code>{' '}
        is a percentage. A line without a date or weight rejects the whole file.
      </p>
      <div>
        <button type="submit" className="solid-btn" disabled={busy} data-testid="exposure-import-submit">
          Import exposure
        </button>
      </div>
      {msg ? (
        <div role="status" data-testid="exposure-import-msg">
          <p className={`form-msg ${msg.good ? 'form-msg-good' : 'form-msg-bad'}`}>{msg.text}</p>
          {msg.errors && msg.errors.length ? (
            <ul className="small-list">
              {msg.errors.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
