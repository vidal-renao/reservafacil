import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.next/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'next-env.d.ts'] },
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "off" } },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
  },
  { files: ['**/*.mjs'], ...tseslint.configs.disableTypeChecked },
  // El service worker es JavaScript del navegador (public/sw.js): sin tipos y con los globales del worker.
  { files: ['public/**/*.js'], ...tseslint.configs.disableTypeChecked },
  {
    files: ['public/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { self: 'readonly', caches: 'readonly', fetch: 'readonly', Response: 'readonly' } },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', URL: 'readonly' } },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      // Constitución 8: sin any, sin as unknown, sin silenciar el compilador.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-ignore': true, 'ts-nocheck': true, 'ts-expect-error': true, 'ts-check': false }],
      '@typescript-eslint/no-non-null-assertion': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: 'TSAsExpression > TSUnknownKeyword', message: 'Prohibido "as unknown" (constitución 8).' },
        { selector: 'TSTypeAssertion > TSUnknownKeyword', message: 'Prohibido "<unknown>" (constitución 8).' },
        // Una prueba omitida da falsa evidencia verde: prohibido skip, only, todo y fixme.
        {
          selector: 'CallExpression[callee.property.name=/^(skip|only|todo|fixme)$/]',
          message: 'Prohibido omitir o aislar pruebas (skip, only, todo, fixme).',
        },
      ],
    },
  },
);
