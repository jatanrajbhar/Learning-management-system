import path from 'node:path';
import { securityHeaders, siteCsp } from '@codeforge/config/security';
import type { NextConfig } from 'next';

const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // End-to-end runs build into their own folder (e2e/README), next to the normal build.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Docker images (infra/docker/next.Dockerfile) run the self-contained server; locally next start.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  // The monorepo root, so the standalone server includes the workspace packages it uses.
  outputFileTracingRoot: path.join(__dirname, '../../'),
  poweredByHeader: false,
  // packages/ui ships TypeScript source.
  transpilePackages: ['@codeforge/ui'],
  // Same-origin proxy for the browser's form posts (enquiries, coupon checks).
  // Pre-rendered pages: the CSP is fixed at build time (no per-request nonce; see @codeforge/config/security).
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [...securityHeaders(), { key: 'Content-Security-Policy', value: siteCsp() }],
      },
    ];
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiInternalUrl}/v1/:path*` }];
  },
};

export default nextConfig;
