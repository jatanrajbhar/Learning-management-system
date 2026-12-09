import { Toaster } from '@codeforge/ui';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { fontVariables } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Webwright Academy — Student platform',
    template: '%s · Webwright Academy',
  },
  // Signed-in application: keep out of search indexes.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#F5F0E6',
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
