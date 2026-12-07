import Link from 'next/link';
import Crest from './Crest';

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

// Masthead on every page: crest, wordmark and navigation on a navy band. With `hero` (the opening page)
// the band grows into a full crest-and-title banner and the small brand in the bar is hidden.
export default function SiteHeader({ current, title, purpose, children, hero = false }) {
  return (
    <>
      <header className={`masthead${hero ? ' masthead-hero' : ''}`}>
        <div className="masthead-bar">
          <Link href="/" className="brand" aria-label="Mutual Feeling, home">
            <Crest size={34} id="crest-bar" />
            <span className="wordmark wordmark-sm">Mutual Feeling</span>
          </Link>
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
        </div>
        {hero ? (
          <div className="hero">
            <Crest size={112} id="crest-hero" className="hero-crest" />
            <p className="wordmark wordmark-lg">Mutual Feeling</p>
            <div className="hero-rule" aria-hidden="true">
              <span />
              <i />
              <span />
            </div>
            <p className="hero-tagline">Your mutual funds, explained with clarity. Every Saturday.</p>
          </div>
        ) : null}
      </header>
      <div className="page-head">
        <div className="page-head-text">
          <h1 data-testid="page-title">{title}</h1>
          {purpose ? <p className="purpose">{purpose}</p> : null}
        </div>
        {children ? <div className="page-head-side">{children}</div> : null}
      </div>
    </>
  );
}
