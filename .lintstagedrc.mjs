// ルートの scripts/ の Node.js スクリプト用(backend の Prettier・ESLint を使う)。
// backend / frontend / e2e のファイルは、それぞれのパッケージの .lintstagedrc.json が使われる
const bin = (name) => `backend/node_modules/.bin/${name}`;
const quote = (files) => files.map((f) => JSON.stringify(f)).join(' ');

export default {
  '{scripts/**/*.mjs,eslint.tsdoc.mjs}': (files) => [
    `${bin('prettier')} --write ${quote(files)}`,
    `${bin('eslint')} -c backend/eslint.tools.config.mjs --fix --max-warnings=0 ${quote(files)}`,
  ],
};
