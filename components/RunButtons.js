'use client';
import { useState } from 'react';
import { Button } from 'antd';
import { call } from './api';

const JOBS = [
  { kind: 'daily', label: "Fetch today's prices", done: "Today's prices are in." },
  { kind: 'backfill', label: 'Fill 12 weeks of history', done: 'The last 12 weeks are filled in.' },
  {
    kind: 'weekly',
    label: "Write this week's report",
    done: 'The report is written. Open the Report page to read it.',
  },
];

export default function RunButtons() {
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);

  async function run(job) {
    setBusy(job.kind);
    setMsg(null);
    const r = await call('POST', '/api/run', { kind: job.kind });
    setBusy(null);
    const result = (r.data && r.data.result) || {};
    if (r.ok && !result.failed) {
      const partial =
        result.status === 'partial'
          ? ` Some funds could not be updated: ${(result.errors || []).length} problem(s).`
          : '';
      const warn =
        Array.isArray(result.warnings) && result.warnings.length > 0
          ? ` Note: ${result.warnings.join(' ')}`
          : '';
      setMsg({ good: !warn, text: (result.demo ? result.note : job.done) + partial + warn });
    } else {
      setMsg({
        good: false,
        text: result.error || r.data.error || 'The job did not finish. Try again later.',
      });
    }
  }

  return (
    <>
      <div className="run-buttons">
        {JOBS.map((j) => (
          <Button
            key={j.kind}
            onClick={() => run(j)}
            loading={busy === j.kind}
            disabled={Boolean(busy) && busy !== j.kind}
            data-testid={`run-${j.kind}`}
          >
            {j.label}
          </Button>
        ))}
      </div>
      {msg ? (
        <p
          className={`form-msg ${msg.good ? 'form-msg-good' : 'form-msg-bad'}`}
          role="status"
          data-testid="run-msg"
        >
          {msg.text}
        </p>
      ) : null}
    </>
  );
}
