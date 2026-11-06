import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  redirects() {
    return Promise.resolve([{ source: '/', destination: '/de', permanent: false }]);
  },
};

export default config;
