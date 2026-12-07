'use client';

export default function Error({ reset }) {
  return (
    <main id="main" className="wrap">
      <section className="row row-first message" data-testid="error-page">
        <div className="row-label">
          <div className="memphis" aria-hidden="true">
            <span className="m-square" />
            <span className="m-circle" />
          </div>
        </div>
        <div className="row-body">
          <h1>This page could not load just now</h1>
          <p>The fund data did not come back in time. Try again in a moment.</p>
          <button type="button" className="solid-btn" onClick={() => reset()}>
            Try again
          </button>
        </div>
      </section>
    </main>
  );
}
