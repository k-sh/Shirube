// @ts-check
// ルートの scripts/ の Node.js スクリプト用(リポジトリのルートから backend の ESLint で実行する)
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsdoc from 'eslint-plugin-jsdoc';
import globals from 'globals';
import { tsdocRules } from '../eslint.tsdoc.mjs';

export default [
  { ...js.configs.recommended, files: ['scripts/**/*.mjs', 'eslint.tsdoc.mjs'] },
  { files: ['scripts/**/*.mjs', 'eslint.tsdoc.mjs'], languageOptions: { globals: globals.node, sourceType: 'module' } },
  { files: ['scripts/**/*.mjs', 'eslint.tsdoc.mjs'], plugins: { jsdoc }, rules: tsdocRules({ typescript: false }) },
  prettier,
];
