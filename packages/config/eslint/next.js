// Shared ESLint flat config for the Next.js apps and the React UI package.
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

/** @param {{ ignores?: string[] }} [options] */
export function nextConfig(options = {}) {
  return [
    {
      // .next-e2e: end-to-end builds (e2e/README.md).
      ignores: [
        '.next/**',
        '.next-e2e/**',
        '.next-ui/**',
        'out/**',
        'dist/**',
        'next-env.d.ts',
        ...(options.ignores ?? []),
      ],
    },
    ...nextVitals,
    ...nextTs,
    {
      rules: {
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
        // Design rule: no raw <img> for faculty photos etc. — use next/image.
        '@next/next/no-img-element': 'error',
        eqeqeq: ['error', 'always'],
      },
    },
  ];
}

export default nextConfig();
