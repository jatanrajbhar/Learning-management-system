import path from 'node:path';
import { securityHeaders } from '@codeforge/config/security';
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
  transpilePackages: ['@codeforge/ui'],
  // Same-origin API proxy: the admin session cookie stays host-only on admin.webwrightacademy.com.
  // The Content-Security-Policy, with a per-request nonce, is set in proxy.ts. Only the Go Live
  // studio may use the camera, microphone and screen sharing.
  async headers() {
    return [
      { source: '/((?!live/[^/]+/studio).*)', headers: securityHeaders() },
      { source: '/live/:id/studio', headers: securityHeaders({ liveStudio: true }) },
    ];
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiInternalUrl}/v1/:path*` }];
  },
};

export default nextConfig;
