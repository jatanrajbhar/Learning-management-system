'use client';

import { useEffect } from 'react';
import { readConsent } from './cookie-consent';

const SCRIPT_URL = process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL ?? '';
const WEBSITE_ID = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID ?? '';

/**
 * Privacy-friendly analytics (self-hosted Umami). Loaded only when it is configured AND the
 * visitor chose "Allow analytics". Nothing is loaded otherwise.
 */
export function Analytics() {
  useEffect(() => {
    if (!SCRIPT_URL || !WEBSITE_ID) return;
    const load = () => {
      if (readConsent() !== 'analytics' || document.getElementById('codeforge-analytics')) return;
      const script = document.createElement('script');
      script.id = 'codeforge-analytics';
      script.defer = true;
      script.src = SCRIPT_URL;
      script.dataset.websiteId = WEBSITE_ID;
      script.dataset.doNotTrack = 'true';
      document.head.appendChild(script);
    };
    load();
    window.addEventListener('codeforge:consent', load);
    return () => window.removeEventListener('codeforge:consent', load);
  }, []);
  return null;
}
