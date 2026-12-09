import { Toaster } from '@codeforge/ui';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { fontVariables } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Admin · Webwright Academy',
    template: '%s · Admin · Webwright Academy',
  },
  robots: { index: false, follow: false, nocache: true },
};

export const viewport: Viewport = {
  themeColor: '#F4F5F6',
};

/**
 * Rendered per request: proxy.ts issues a fresh CSP nonce for every response, and Next.js can only
 * put it on its scripts when the page is rendered for that request.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  await headers();
  return (
    <html lang="en-IN" className={fontVariables}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
