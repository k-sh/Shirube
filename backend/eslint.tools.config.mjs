// @ts-check
// ルートの scripts/ の Node.js スクリプト用(リポジトリのルートから backend の ESLint で実行する)
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default [
  { ...js.configs.recommended, files: ['scripts/**/*.mjs'] },
  { files: ['scripts/**/*.mjs'], languageOptions: { globals: globals.node, sourceType: 'module' } },
  prettier,
];
