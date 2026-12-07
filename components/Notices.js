// Plain notices above the content: memory store, sample data, stale data. The word carries the meaning;
// the coloured left rule only repeats it.
export default function Notices({ items }) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return null;
  return (
    <div className="notices" aria-live="polite" data-testid="notices">
      {list.map((n) => (
        <p key={n.key} className={`notice notice-${n.tone || 'info'}`} data-testid={`notice-${n.key}`}>
          {n.text}
        </p>
      ))}
    </div>
  );
}

export function storeNotices(backend, demo) {
  const out = [];
  if (demo)
    out.push({
      key: 'demo',
      tone: 'info',
      text: 'Showing sample data for testing. These are not real fund returns.',
    });
  else if (backend === 'memory')
    out.push({
      key: 'memory',
      tone: 'warning',
      text: 'Data is held in memory and will reset when the server restarts. Set DATABASE_URL (Neon) to keep it.',
    });
  else if (backend === 'file')
    out.push({
      key: 'file',
      tone: 'warning',
      text: 'Data is kept in a local file on this computer. Set DATABASE_URL (Neon) before deploying.',
    });
  return out;
}
