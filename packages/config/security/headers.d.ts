export declare const THIRD_PARTY: Record<
  'turnstile' | 'razorpayScript' | 'razorpayApi' | 'razorpayLog' | 'vdocipher' | 'vdocipherApi',
  string
>;
export declare function contentSecurityPolicy(opts?: {
  nonce?: string;
  scripts?: string[];
  connect?: (string | undefined)[];
  connectThirdParty?: string[];
  frames?: string[];
  images?: string[];
}): string;
export declare function securityHeaders(opts?: {
  liveStudio?: boolean;
}): { key: string; value: string }[];
export declare function learnCsp(nonce: string): string;
export declare function adminCsp(nonce: string): string;
export declare function siteCsp(): string;
export declare function newNonce(): string;
