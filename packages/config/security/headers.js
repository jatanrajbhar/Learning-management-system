/**
 * Security headers and Content-Security-Policy shared by SITE, LEARN and ADMIN (SPEC §4).
 * Plain ESM so next.config.ts and proxy.ts can both import it.
 */

const dev = process.env.NODE_ENV !== 'production';

/** Third parties the apps may load. Keep this list short: every entry widens the policy. */
export const THIRD_PARTY = {
  turnstile: 'https://challenges.cloudflare.com',
  razorpayScript: 'https://checkout.razorpay.com',
  razorpayApi: 'https://api.razorpay.com',
  razorpayLog: 'https://lumberjack.razorpay.com',
  vdocipher: 'https://player.vdocipher.com',
  vdocipherApi: 'https://*.vdocipher.com',
};

/**
 * Origins of our own hosts, with the WebSocket form as well (Socket.IO chat and LiveKit):
 * "https://api.example.com/v1" → https://api.example.com and wss://api.example.com.
 */
function ownOrigins(urls) {
  const out = new Set();
  for (const raw of urls) {
    if (!raw) continue;
    try {
      const u = new URL(raw);
      const secure = u.protocol === 'https:' || u.protocol === 'wss:';
      out.add(`${secure ? 'https' : 'http'}://${u.host}`);
      out.add(`${secure ? 'wss' : 'ws'}://${u.host}`);
    } catch {
      // Unset or malformed: ignored rather than widening the policy.
    }
  }
  return [...out];
}

/** The origin of a URL, or nothing. */
function originOf(raw) {
  try {
    return raw ? [new URL(raw).origin] : [];
  } catch {
    return [];
  }
}

/**
 * @param {{
 *   nonce?: string,
 *   scripts?: string[],
 *   connect?: (string | undefined)[],
 *   connectThirdParty?: string[],
 *   frames?: string[],
 *   images?: string[],
 * }} opts
 *   connect: our own hosts (API, LiveKit), allowed over WebSockets too.
 *   connectThirdParty: exact HTTPS origins.
 *   With a nonce, a script runs only if it carries the nonce or was loaded by one that does
 *   ('strict-dynamic'). Without one (pre-rendered SITE pages), inline scripts are allowed.
 */
export function contentSecurityPolicy(opts = {}) {
  const script = opts.nonce
    ? // Browsers that understand 'strict-dynamic' ignore the https: and 'unsafe-inline' fallbacks.
      [
        `'nonce-${opts.nonce}'`,
        "'strict-dynamic'",
        'https:',
        "'unsafe-inline'",
        ...(opts.scripts ?? []),
      ]
    : ["'self'", "'unsafe-inline'", ...(opts.scripts ?? [])];
  // React's development build needs eval for its error overlay and source maps.
  if (dev) script.push("'unsafe-eval'");
  const directives = {
    'default-src': ["'self'"],
    'script-src': script,
    // Inline style attributes (Radix positioning, progress bars) cannot carry a nonce.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...(opts.images ?? [])],
    'font-src': ["'self'"],
    'connect-src': [
      "'self'",
      ...ownOrigins(opts.connect ?? []),
      ...(opts.connectThirdParty ?? []),
      // Hot reload in development.
      ...(dev ? ['ws:', 'wss:'] : []),
    ],
    'media-src': ["'self'", 'blob:'],
    'frame-src': opts.frames?.length ? opts.frames : ["'none'"],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${[...new Set(v)].join(' ')}`);
  if (!dev) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

/**
 * Headers for every page response, apart from the CSP. liveStudio: ADMIN's Go Live studio needs
 * the camera, microphone and screen sharing; nothing else does.
 */
export function securityHeaders({ liveStudio = false } = {}) {
  const media = liveStudio
    ? 'camera=(self), microphone=(self), display-capture=(self)'
    : 'camera=(), microphone=(), display-capture=()';
  return [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // Razorpay's checkout opens a window that must be able to report back.
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
    {
      key: 'Permissions-Policy',
      value: `${media}, geolocation=(), usb=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com"), fullscreen=(self "https://player.vdocipher.com")`,
    },
    ...(dev
      ? []
      : [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ]),
  ];
}

/** LEARN: payments, VdoCipher, Turnstile, the API's Socket.IO and LiveKit for live classes. */
export function learnCsp(nonce) {
  return contentSecurityPolicy({
    nonce,
    connect: [process.env.NEXT_PUBLIC_API_URL, process.env.LIVEKIT_PUBLIC_URL],
    connectThirdParty: [
      THIRD_PARTY.razorpayApi,
      THIRD_PARTY.razorpayLog,
      THIRD_PARTY.razorpayScript,
      THIRD_PARTY.turnstile,
      THIRD_PARTY.vdocipherApi,
    ],
    frames: [
      THIRD_PARTY.turnstile,
      THIRD_PARTY.vdocipher,
      THIRD_PARTY.razorpayApi,
      THIRD_PARTY.razorpayScript,
    ],
  });
}

/** ADMIN: the live studio (LiveKit, Socket.IO) and VdoCipher previews. No payments. */
export function adminCsp(nonce) {
  return contentSecurityPolicy({
    nonce,
    connect: [process.env.NEXT_PUBLIC_API_URL, process.env.LIVEKIT_PUBLIC_URL],
    connectThirdParty: [THIRD_PARTY.vdocipherApi],
    frames: [THIRD_PARTY.vdocipher],
  });
}

/** SITE: pre-rendered pages, so no nonce; Turnstile on forms and optional Umami analytics. */
export function siteCsp() {
  const umami = originOf(process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL);
  return contentSecurityPolicy({
    scripts: [THIRD_PARTY.turnstile, ...umami],
    connect: [process.env.NEXT_PUBLIC_API_URL],
    connectThirdParty: [THIRD_PARTY.turnstile, ...umami],
    frames: [THIRD_PARTY.turnstile],
  });
}

/** A random nonce for one response (Web Crypto: works in the Node and Edge runtimes). */
export function newNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
