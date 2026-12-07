// Same grid as the pages so nothing shifts when the data arrives.
function Lines({ n, widths = [] }) {
  return Array.from({ length: n }, (_, i) => (
    <span key={i} className="sk-line" style={{ width: widths[i] || '100%' }} />
  ));
}

function Row({ children, first = false }) {
  return (
    <section className={first ? 'row row-first' : 'row'}>
      <div className="row-label">
        <Lines n={2} widths={['60%', '90%']} />
      </div>
      <div className="row-body">{children}</div>
    </section>
  );
}

export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" data-testid="skeleton">
      <header className="page-header">
        <div className="title-block">
          <div className="memphis" aria-hidden="true" />
          <span className="sk-line" style={{ width: '30%' }} />
          <span className="sk" style={{ height: 48, width: '60%' }} />
          <span className="sk-line" style={{ width: '80%' }} />
        </div>
      </header>
      <hr className="header-rule" aria-hidden="true" />
      <main id="main" className="wrap">
        <Row first>
          <span className="sk" style={{ height: 40, width: '50%' }} />
          <Lines n={2} widths={['90%', '70%']} />
        </Row>
        <Row>
          <div className="market-strip">
            {[0, 1, 2].map((i) => (
              <div key={i} className="market-index">
                <span className="sk-line" style={{ width: '70%' }} />
                <span className="kpi-skel" />
              </div>
            ))}
          </div>
        </Row>
        <div className="dot-strip" aria-hidden="true" />
        <Row>
          <div className="fund-grid">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="fund-card">
                <Lines n={6} widths={['50%', '100%', '95%', '90%', '100%', '80%']} />
              </div>
            ))}
          </div>
        </Row>
      </main>
    </div>
  );
}
