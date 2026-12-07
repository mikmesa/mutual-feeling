import Link from 'next/link';

export default function NotFound() {
  return (
    <main id="main" className="wrap">
      <section className="row row-first message" data-testid="not-found">
        <div className="row-label">
          <div className="memphis" aria-hidden="true">
            <span className="m-square" />
            <span className="m-circle" />
          </div>
        </div>
        <div className="row-body">
          <h1>Page not found</h1>
          <p>
            There is nothing at this address. <Link href="/">Back to the Saturday report</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
