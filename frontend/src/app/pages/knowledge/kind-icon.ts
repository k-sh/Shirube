import type { IconName } from '../../shared/icon.component';

/** ファイルの種類ごとのアイコン(ツリー・検索結果で共通) */
export const KIND_ICON: Record<string, IconName> = {
  markdown: 'file-text',
  text: 'file',
  html: 'file-code',
  image: 'file-image',
  excel: 'file-spreadsheet',
  word: 'file-type',
  powerpoint: 'presentation',
  pdf: 'book-open-text',
  other: 'file',
};
