// The lint setup of every portal. A portal's eslint.config.js only imports this one.
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';
import astryxOnly from './astryx-only.js';

export default ts.config(
  { ignores: ['dist/', 'node_modules/', '.wrangler/', '.sources/'] },
  // Nobody can switch a rule off in a comment.
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' } },
  ...ts.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }] } },
  {
    files: ['src/**/*.{js,jsx,ts,tsx}', 'kit/**/*.{js,jsx,ts,tsx}', 'portal.config.tsx'],
    ignores: ['kit/lint/**', 'kit/server/**', 'kit/vite.ts'],
    plugins: { 'astryx-only': astryxOnly, 'react-hooks': hooks },
    rules: {
      'astryx-only/no-html': 'error',
      'astryx-only/no-own-style': 'error',
      'astryx-only/only-astryx': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
);
