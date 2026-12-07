/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  poweredByHeader: false,
  // QA-17: basic hardening headers. No CSP yet: antd injects inline styles, so a strict CSP needs nonces.
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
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
