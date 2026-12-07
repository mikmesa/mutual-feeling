/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Next 16 builds with Turbopack. The app imports the TypeScript engine in lib/ without file
  // extensions, so no resolver aliases are needed. Linting runs through `npm run lint`.
  experimental: {
    optimizePackageImports: ['antd'],
  },
};
