// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsdoc from 'eslint-plugin-jsdoc';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { tsdocRules } from '../eslint.tsdoc.mjs';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**'] },
  {
    files: ['**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended, prettier],
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  // 文書コメントの書き方(テスト以外)
  { files: ['src/**/*.ts', 'scripts/**/*.ts'], ignores: ['**/*.spec.ts', '**/*.test.ts'], plugins: { jsdoc }, rules: tsdocRules({ typescript: true }) },
  { files: ['test/**/*.ts'], languageOptions: { globals: globals.jest } },
  { files: ['**/*.js'], extends: [js.configs.recommended, prettier], languageOptions: { globals: globals.node, sourceType: 'commonjs' } },
  { files: ['**/*.mjs'], extends: [js.configs.recommended, prettier], languageOptions: { globals: globals.node, sourceType: 'module' } },
);
