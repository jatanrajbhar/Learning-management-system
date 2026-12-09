// Shared ESLint flat config for Node packages (api, db, validation).
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** @param {{ ignores?: string[] }} [options] */
export function baseConfig(options = {}) {
  return tseslint.config(
    { ignores: ['dist/**', 'coverage/**', 'src/generated/**', ...(options.ignores ?? [])] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
      languageOptions: {
        globals: { ...globals.node },
      },
      rules: {
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
        '@typescript-eslint/consistent-type-imports': 'off',
        'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
        eqeqeq: ['error', 'always'],
      },
    },
  );
}

export default baseConfig();
