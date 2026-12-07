import Link from 'next/link';

const NAV = [
  { href: '/', key: 'report', label: 'Report' },
  { href: '/history', key: 'history', label: 'History' },
  { href: '/exposure', key: 'exposure', label: 'Exposure' },
  { href: '/signals', key: 'signals', label: 'Signals' },
  { href: '/decide', key: 'decide', label: 'Decide' },
  { href: '/swp', key: 'swp', label: 'Withdrawals' },
  { href: '/funds', key: 'funds', label: 'Funds' },
  { href: '/about', key: 'about', label: 'How it works' },
];

export default function SiteHeader({ current, title, purpose, children }) {
  return (
    <>
      <header className="page-header">
        <div className="title-block">
          <div className="memphis" aria-hidden="true">
            <span className="m-square" />
            <span className="m-circle" />
            <span className="m-dots" />
          </div>
          <p className="kicker">Mutual Feeling</p>
          <h1 data-testid="page-title">
            {title}
            {purpose ? <span className="purpose">{purpose}</span> : null}
          </h1>
        </div>
        <div className="header-side">
          <nav aria-label="Main" className="main-nav" data-testid="main-nav">
            {NAV.map((n) => (
              <Link
                key={n.key}
                href={n.href}
                aria-current={n.key === current ? 'page' : undefined}
                data-testid={`nav-${n.key}`}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          {children}
        </div>
      </header>
      <hr className="header-rule" aria-hidden="true" />
    </>
  );
}
