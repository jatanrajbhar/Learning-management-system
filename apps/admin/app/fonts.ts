import { IBM_Plex_Mono, IBM_Plex_Sans, Libre_Baskerville } from 'next/font/google';

// Self-hosted at build time by next/font; no request to Google from the visitor's browser.
// Headings: Libre Baskerville, a firm, classic book face. Body and UI: IBM Plex Sans, engineered
// and sturdy. Figures and code: IBM Plex Mono, its companion. All three are variable fonts.
export const serif = Libre_Baskerville({
  subsets: ['latin', 'latin-ext'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

export const sans = IBM_Plex_Sans({
  subsets: ['latin', 'latin-ext'],
  style: ['normal', 'italic'],
  variable: '--font-body',
  display: 'swap',
});

export const mono = IBM_Plex_Mono({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const fontVariables = `${serif.variable} ${sans.variable} ${mono.variable}`;
