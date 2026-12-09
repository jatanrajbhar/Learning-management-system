import { Toaster } from '@codeforge/ui';
import { MotionProvider } from '@codeforge/ui/motion';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Analytics } from '@/components/analytics';
import { CookieConsent } from '@/components/cookie-consent';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { SITE_URL } from '@/lib/site';
import { fontVariables } from './fonts';
import './globals.css';

const DESCRIPTION =
  'Full-stack web development courses — JavaScript, React, Node.js, SQL and deployment — for aspiring developers, career switchers, CS students and bootcamp graduates.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Webwright Academy — Full-stack web development courses',
    template: '%s · Webwright Academy',
  },
  description: DESCRIPTION,
  applicationName: 'Webwright Academy',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    siteName: 'Webwright Academy',
    title: 'Webwright Academy — Full-stack web development courses',
    description: DESCRIPTION,
    url: '/',
  },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: '#0E0D0B',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={fontVariables}>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only z-50 rounded-sm bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
        >
          Skip to content
        </a>
        <MotionProvider>
          <SiteHeader />
          <main id="main" className="flex-1">
            {children}
          </main>
          <SiteFooter />
          <CookieConsent />
          <Analytics />
          <Toaster />
        </MotionProvider>
      </body>
    </html>
  );
}
