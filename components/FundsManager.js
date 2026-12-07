'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, Input } from 'antd';
import Section from './Section';
import { call } from './api';
import { BENCHMARK_KIND, date, nav, rupees } from './format';

const CODE_RE = /^\d{3,7}$/;

function Preview({ state }) {
  if (state.status === 'idle') return null;
  if (state.status === 'loading')
    return (
      <p className="form-msg" role="status" data-testid="funds-add-checking">
        Checking scheme {state.code}…
      </p>
    );
  const p = state.preview;
  return (
    <div
      className={`preview${state.status === 'ok' ? '' : ' preview-bad'}`}
      data-testid="funds-preview"
      aria-live="polite"
    >
      {p && p.name ? (
        <>
          <h3 data-testid="funds-preview-name">{p.name}</h3>
          <dl>
            <dt>Category</dt>
            <dd data-testid="funds-preview-category">{p.category || '–'}</dd>
            <dt>Plan and option</dt>
            <dd>{[p.plan, p.option].filter(Boolean).join(', ') || '–'}</dd>
            <dt>Latest NAV</dt>
            <dd data-testid="funds-preview-nav">
              {nav(p.latestNav)} on {date(p.latestDate)}
            </dd>
            <dt>Compared with</dt>
            <dd data-testid="funds-preview-benchmark">
              {p.benchmark && p.benchmark.label ? p.benchmark.label : '–'}
              {p.benchmark && BENCHMARK_KIND[p.benchmark.kind] ? (
                <span className="muted"> (using {BENCHMARK_KIND[p.benchmark.kind]})</span>
              ) : null}
              {p.benchmark && p.benchmark.note ? <span className="muted"> {p.benchmark.note}</span> : null}
            </dd>
            <dt>Similar funds</dt>
            <dd>{typeof p.peerCount === 'number' ? p.peerCount : '–'}</dd>
          </dl>
        </>
      ) : null}
      {state.status === 'ok' && state.warning ? (
        <p className="form-msg" data-testid="funds-add-warning">
          {state.warning}
        </p>
      ) : null}
      {state.message ? (
        <p className="form-msg form-msg-bad" role="alert" data-testid="funds-add-error">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}

function AddFund({ onChanged }) {
  const [code, setCode] = useState('');
  const [sip, setSip] = useState('');
  const [state, setState] = useState({ status: 'idle' });
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    const c = code.trim();
    if (!c) {
      setState({ status: 'idle' });
      return undefined;
    }
    if (!CODE_RE.test(c)) {
      setState({
        status: c.length >= 3 ? 'bad' : 'idle',
        message: 'A scheme code is a number of 3 to 7 digits, for example 120716.',
      });
      return undefined;
    }
    const id = ++seq.current;
    setState({ status: 'loading', code: c });
    const t = setTimeout(async () => {
      const r = await call('GET', `/api/preview?code=${encodeURIComponent(c)}`);
      if (id !== seq.current) return;
      const d = r.data || {};
      setState({
        status: r.ok && d.ok ? 'ok' : 'bad',
        preview: d.preview || null,
        message: d.message || d.error || null,
        warning: d.warning || null,
      });
    }, 350);
    return () => clearTimeout(t);
  }, [code]);

  async function save(e) {
    e.preventDefault();
    if (state.status !== 'ok' || saving) return;
    setSaving(true);
    setDone('');
    const r = await call('POST', '/api/funds', { code: code.trim(), monthlySip: sip.trim() || undefined });
    setSaving(false);
    if (r.ok) {
      setDone(`Added ${r.data.fund ? r.data.fund.name : code}. It will appear in the next report.`);
      setCode('');
      setSip('');
      onChanged();
    } else {
      setState((s) => ({ ...s, status: 'bad', message: r.data.error || 'The fund could not be added.' }));
    }
  }

  return (
    <Section
      id="add"
      className="row row-first"
      title="Add a fund"
      note="Type the scheme code from the fund's factsheet or mfapi.in. The fund is checked before it is saved. Only Growth options can be tracked."
    >
      <form className="add-form" onSubmit={save} data-testid="funds-add-form">
        <label className="field field-code" htmlFor="add-code">
          Scheme code
          <Input
            id="add-code"
            inputMode="numeric"
            autoComplete="off"
            placeholder="e.g. 120716"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 7))}
            data-testid="funds-add-code"
          />
        </label>
        <label className="field field-sip" htmlFor="add-sip">
          Monthly SIP (₹, optional)
          <Input
            id="add-sip"
            inputMode="numeric"
            autoComplete="off"
            placeholder="5000"
            value={sip}
            onChange={(e) => setSip(e.target.value.replace(/[^\d]/g, '').slice(0, 8))}
            data-testid="funds-add-sip"
          />
        </label>
        <Button
          htmlType="submit"
          className="solid-btn"
          disabled={state.status !== 'ok'}
          loading={saving}
          data-testid="funds-add-submit"
        >
          Save fund
        </Button>
      </form>
      <Preview state={state} />
      {done ? (
        <p className="form-msg form-msg-good" role="status" data-testid="funds-add-done">
          {done}
        </p>
      ) : null}
    </Section>
  );
}

function FundRow({ fund, onChanged }) {
  const [sip, setSip] = useState(fund.monthlySip ? String(fund.monthlySip) : '');
  const [bmLabel, setBmLabel] = useState(fund.benchmarkOverride ? fund.benchmarkLabel : '');
  const [bmRef, setBmRef] = useState(fund.benchmarkOverride ? fund.benchmarkRef : '');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const short = fund.name.split(' - ')[0] || fund.code;

  async function saveEdits(extra) {
    setBusy(true);
    setMsg(null);
    const body = { code: fund.code, update: true, monthlySip: sip.trim() || undefined, ...extra };
    if (!extra) Object.assign(body, { benchmarkLabel: bmLabel, benchmarkRef: bmRef });
    const r = await call('POST', '/api/funds', body);
    setBusy(false);
    setMsg(r.ok ? { good: true, text: 'Saved.' } : { good: false, text: r.data.error || 'Could not save.' });
    if (r.ok) onChanged();
  }

  async function remove() {
    setBusy(true);
    const r = await call('DELETE', `/api/funds?code=${encodeURIComponent(fund.code)}`);
    setBusy(false);
    if (r.ok) onChanged();
    else setMsg({ good: false, text: r.data.error || 'Could not remove.' });
  }

  return (
    <li className="fund-row" data-testid="funds-row" data-code={fund.code}>
      <div>
        <p className="fund-row-title" data-testid="funds-row-name">
          {short}
        </p>
        <p className="fund-row-meta">
          Scheme {fund.code} · {fund.category || 'category unknown'} · SIP {rupees(fund.monthlySip)}
          <br />
          Compared with{' '}
          {fund.benchmarkOverride
            ? `${fund.benchmarkLabel} (your choice, tracked by scheme ${fund.benchmarkRef})`
            : fund.lastBenchmark
              ? `${fund.lastBenchmark} (chosen from its category)`
              : 'the usual benchmark for its category'}
        </p>
      </div>
      <div>
        {confirming ? (
          <span className="controls-item">
            <Button className="solid-btn" onClick={remove} loading={busy} data-testid="funds-remove-confirm">
              Yes, remove {short}
            </Button>
            <Button className="text-btn" type="text" onClick={() => setConfirming(false)}>
              Keep it
            </Button>
          </span>
        ) : (
          <Button
            className="text-btn"
            type="text"
            onClick={() => setConfirming(true)}
            data-testid="funds-remove"
          >
            Remove<span className="sr-only"> {short}</span>
          </Button>
        )}
      </div>
      <form
        className="fund-row-edit"
        onSubmit={(e) => {
          e.preventDefault();
          saveEdits();
        }}
      >
        <label className="field field-sip">
          Monthly SIP (₹)
          <Input
            inputMode="numeric"
            value={sip}
            onChange={(e) => setSip(e.target.value.replace(/[^\d]/g, '').slice(0, 8))}
            data-testid="funds-sip"
          />
        </label>
        <label className="field field-bm">
          Benchmark name (optional)
          <Input
            value={bmLabel}
            maxLength={80}
            placeholder="Automatic"
            onChange={(e) => setBmLabel(e.target.value)}
            data-testid="funds-bm-label"
          />
        </label>
        <label className="field field-ref">
          Index fund that tracks it
          <Input
            inputMode="numeric"
            value={bmRef}
            placeholder="optional"
            onChange={(e) => setBmRef(e.target.value.replace(/[^\d]/g, '').slice(0, 7))}
            data-testid="funds-bm-ref"
          />
        </label>
        <Button htmlType="submit" loading={busy} data-testid="funds-save">
          Save changes
        </Button>
        {fund.benchmarkOverride ? (
          <Button
            className="text-btn"
            type="text"
            onClick={() => {
              setBmLabel('');
              setBmRef('');
              saveEdits({ clearBenchmark: true });
            }}
            data-testid="funds-bm-reset"
          >
            Use the automatic benchmark
          </Button>
        ) : null}
      </form>
      {msg ? (
        <p
          className={`form-msg ${msg.good ? 'form-msg-good' : 'form-msg-bad'}`}
          role="status"
          data-testid="funds-row-msg"
        >
          {msg.text}
        </p>
      ) : null}
    </li>
  );
}

export default function FundsManager({ initialFunds }) {
  // The list is re-read from the API after each change (no full page refresh, so form state survives).
  const [funds, setFunds] = useState(initialFunds || []);
  const [pending, setPending] = useState(false);
  async function refresh() {
    setPending(true);
    const r = await call('GET', '/api/funds');
    setPending(false);
    if (r.ok && Array.isArray(r.data.funds)) setFunds(r.data.funds);
  }

  return (
    <>
      <AddFund onChanged={refresh} />
      <Section
        id="list"
        title="On the list"
        note="Each fund is compared with its benchmark and similar funds every Saturday. Leave the benchmark blank to let the site choose it from the fund's category."
      >
        <p className="sr-only" aria-live="polite">
          {pending ? 'Updating the list' : `${funds.length} funds on the list`}
        </p>
        {funds.length ? (
          <ul className="fund-list" data-testid="funds-list" aria-busy={pending}>
            {funds.map((f) => (
              <FundRow key={`${f.code}-${f.monthlySip}-${f.benchmarkLabel}`} fund={f} onChanged={refresh} />
            ))}
          </ul>
        ) : (
          <p className="muted" data-testid="funds-empty">
            No funds yet. Add the first one above.
          </p>
        )}
      </Section>
    </>
  );
}
