/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  poweredByHeader: false,
  // QA-17: hardening headers. The CSP covers what is safe without nonces (antd injects inline styles and
  // Next inline scripts): no framing, no plugins, no <base> hijack, forms post only to this site.
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
          },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
  // Next 16 builds with Turbopack. The app imports the TypeScript engine in lib/ without file
  // extensions, so no resolver aliases are needed. Linting runs through `npm run lint`.
  experimental: {
    optimizePackageImports: ['antd'],
  },
};
