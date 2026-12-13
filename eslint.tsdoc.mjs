// @ts-check
// 文書コメント(TSDoc)の書き方の規則。backend / frontend / e2e / scripts の ESLint 設定から読み込む。
// 文書コメントを書いた関数・メソッドでは、引数を @param、戻り値を @returns(ジェネレータは @yields)で説明する。
// 規約は .kiro/steering/tech.md の「コメントの書き方」を参照。

/** TypeScript で使う TSDoc のタグ(eslint-plugin-jsdoc が既定で知らないもの) */
const TSDOC_TAGS = ['remarks', 'defaultValue', 'typeParam', 'privateRemarks', 'packageDocumentation'];

/**
 * eslint-plugin-jsdoc の規則を作る。
 *
 * @param options - typescript が true なら、型は TypeScript で書くので文書コメントに型を書かせない
 * @returns ESLint の rules に渡す設定
 */
export function tsdocRules({ typescript }) {
  return {
    'jsdoc/check-alignment': 'error',
    'jsdoc/check-param-names': ['error', { checkDestructured: false }],
    'jsdoc/check-tag-names': ['error', { definedTags: TSDOC_TAGS }],
    'jsdoc/empty-tags': 'error',
    'jsdoc/multiline-blocks': 'error',
    'jsdoc/no-multi-asterisks': 'error',
    'jsdoc/require-asterisk-prefix': 'error',
    'jsdoc/require-hyphen-before-param-description': 'error',
    'jsdoc/require-param': ['error', { checkDestructured: false, checkDestructuredRoots: true }],
    'jsdoc/require-param-description': 'error',
    'jsdoc/require-param-name': 'error',
    'jsdoc/require-returns': ['error', { checkGetters: false }],
    'jsdoc/require-returns-check': 'error',
    'jsdoc/require-returns-description': 'error',
    'jsdoc/require-yields': 'error',
    'jsdoc/require-yields-check': 'error',
    'jsdoc/no-types': typescript ? 'error' : 'off',
  };
}
