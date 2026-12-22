---
version: alpha
name: Knowledge Compass
description: "システムごとのナレッジ検索エージェントから、問いにふさわしいものを見極めて選び、根拠の資料まで案内する Knowledge Compass のデザイン。静かな書斎のような、読むことを最優先にした業務用 QA システム。土台は生成り色(#FAF8F6)と白、温かいサイドバー色(#F3EFEC)で、本文は赤みのある黒(#26201E)。ブランド色はワインレッド(#8C2341)で、行き先を示す赤い目印として主操作・選択中・自分の質問・たどる先(選んだ経路と根拠)の印にだけ使い、面積は画面の 5% 以内に抑える。書体は OS の和文ゴシックと等幅書体だけを使い(Web フォントなし)、UI は 14px、読み物は 16px・行間 1.85。パス・モデル名・コードは等幅で区別する。角丸は操作部品 4px・カード 8px・吹き出し 16px・入力欄 24px、影は 3 段のごく淡いもの。会話は中央 768px の 1 列、AI の回答は吹き出しなしの本文、自分の質問だけを淡いワインレッドの吹き出しにする。回答の上には、どのシステム・環境・エージェントを選んだかを示す「経路」を必ず置き、判断に迷うときは選択肢で問い返す。状態は色だけでなくアイコンと文言でも示し、フォーカスリングは常に表示する。"
colors:
  primary: "#8C2341"
  on-primary: "#FFFFFF"
  primary-hover: "#5C1529"
  primary-active: "#3F0F1D"
  primary-disabled: "#D98FA0"
  wine-950: "#2A0912"
  wine-900: "#3F0F1D"
  wine-800: "#5C1529"
  wine-700: "#731B34"
  wine-600: "#8C2341"
  wine-500: "#A6344F"
  wine-400: "#C05A72"
  wine-300: "#D98FA0"
  wine-200: "#ECC4CE"
  wine-100: "#F6E3E8"
  wine-50: "#FBF2F4"
  link: "#731B34"
  focus-ring: "#8C2341"
  focus-halo: "#F6E3E8"
  selected: "#F6E3E8"
  on-selected: "#3F0F1D"
  user-bubble: "#FBF2F4"
  user-bubble-border: "#ECC4CE"
  background: "#FAF8F6"
  surface: "#FFFFFF"
  surface-sidebar: "#F3EFEC"
  surface-hover: "#EEE8E4"
  surface-sunken: "#F3EFEC"
  hairline: "#E6E0DC"
  hairline-strong: "#D3CBC6"
  grid-line: "#E1DBD7"
  ink: "#26201E"
  ink-secondary: "#5E5551"
  muted: "#6B625E"
  placeholder: "#958C87"
  success: "#22704F"
  success-bg: "#ECF6F0"
  success-border: "#BFE0CD"
  warning: "#8A5A00"
  warning-bg: "#FFF6E0"
  warning-border: "#F2D58A"
  danger: "#B3261E"
  danger-bg: "#FDEDEB"
  danger-border: "#F3C2BC"
  info: "#285A8C"
  info-bg: "#EDF3FA"
  info-border: "#C3D6EC"
  code-bg: "#2B2523"
  code-fg: "#F3EDEA"
  code-comment: "#A39892"
  code-accent: "#E59AAE"
  code-string: "#B8D8A0"
  code-number: "#F0C27E"
  code-title: "#9EC8EE"
  code-type: "#DDB892"
  code-attr: "#C9B6F2"
  code-inline-bg: "#F3EFEC"
  code-inline-fg: "#5C1529"
  scrim: "#26201E66"
typography:
  display:
    fontFamily: "\"Segoe UI Variable Display\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: 0.01em
  headline:
    fontFamily: "\"Segoe UI Variable Display\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: 0.01em
  title-lg:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: 0.01em
  title-md:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.6
  body:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.85
  ui:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  ui-strong:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.5
  button:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.2
  label:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.4
  table:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
  caption:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
  eyebrow:
    fontFamily: "\"Segoe UI Variable Text\", \"Segoe UI\", \"Hiragino Sans\", \"Noto Sans JP\", \"Yu Gothic UI\", Meiryo, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: 0.04em
  mono:
    fontFamily: "\"Cascadia Code\", \"SFMono-Regular\", Consolas, \"BIZ UDGothic\", \"Noto Sans Mono CJK JP\", monospace"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
  mono-sm:
    fontFamily: "\"Cascadia Code\", \"SFMono-Regular\", Consolas, \"BIZ UDGothic\", \"Noto Sans Mono CJK JP\", monospace"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
  code-block:
    fontFamily: "\"Cascadia Code\", \"SFMono-Regular\", Consolas, \"BIZ UDGothic\", \"Noto Sans Mono CJK JP\", monospace"
    fontSize: 13.5px
    fontWeight: 400
    lineHeight: 1.6
rounded:
  none: 0px
  sm: 4px
  md: 8px
  lg: 16px
  pill: 24px
  full: 999px
spacing:
  base: 4px
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 20px
  xl: 24px
  2xl: 32px
  3xl: 40px
  4xl: 48px
  header-height: 48px
  header-padding-x: 16px
  sidebar-width: 260px
  tree-width: 280px
  sidebar-padding: 12px
  chat-column-max-width: 768px
  chat-message-gap: 24px
  article-max-width: 860px
  admin-max-width: 1080px
  admin-label-width: 240px
  page-padding-x: 28px
  page-padding-y: 24px
  page-padding-x-mobile: 12px
  card-padding-y: 20px
  card-padding-x: 24px
  button-padding-y: 6px
  button-padding-x: 12px
  button-sm-padding-x: 10px
  button-lg-padding-x: 20px
  input-padding-y: 6px
  input-padding-x: 10px
  composer-padding-y: 10px
  composer-padding-left: 12px
  composer-padding-right: 8px
  composer-bottom-offset: 16px
  icon-text-gap: 6px
  tree-indent: 16px
  banner-padding-y: 10px
  banner-padding-x: 14px
  heading-scroll-margin: 16px
  breakpoint-sidebar-collapse: 1024px
  breakpoint-mobile: 640px
  breakpoint-admin-two-column: 960px
elevation:
  shadow-1: "0 1px 2px rgba(38, 32, 30, 0.06)"
  shadow-2: "0 4px 14px rgba(38, 32, 30, 0.08)"
  shadow-3: "0 12px 32px rgba(38, 32, 30, 0.14)"
motion:
  ease: "cubic-bezier(0.2, 0, 0, 1)"
  duration-fast: 120ms
  duration-base: 200ms
  duration-highlight: 1500ms
  copy-feedback: 2000ms
components:
  app-header:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.ui}"
    height: 48px
    padding: "0 16px"
    borderBottom: "1px solid {colors.hairline}"
    shadow: "{elevation.shadow-1}"
  brand-mark:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    accentColor: "{colors.wine-200}"
    size: 24px
  brand-name:
    textColor: "{colors.ink}"
    typography: "{typography.ui-strong}"
  nav-tab:
    backgroundColor: transparent
    textColor: "{colors.ink-secondary}"
    typography: "{typography.ui}"
    height: 48px
    padding: "0 12px"
  nav-tab-hover:
    textColor: "{colors.ink}"
    backgroundColor: "{colors.surface-hover}"
  nav-tab-selected:
    textColor: "{colors.link}"
    typography: "{typography.ui-strong}"
    borderBottom: "2px solid {colors.primary}"
  user-menu:
    textColor: "{colors.ink-secondary}"
    typography: "{typography.ui}"
  sidebar:
    backgroundColor: "{colors.surface-sidebar}"
    textColor: "{colors.ink}"
    width: 260px
    padding: 12px
    borderRight: "1px solid {colors.hairline}"
  sidebar-item:
    backgroundColor: transparent
    textColor: "{colors.ink}"
    typography: "{typography.ui}"
    rounded: "{rounded.sm}"
    height: 36px
    padding: "0 10px"
  sidebar-item-hover:
    backgroundColor: "{colors.surface-hover}"
  sidebar-item-selected:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.on-selected}"
    borderLeft: "3px solid {colors.primary}"
  sidebar-item-actions:
    textColor: "{colors.muted}"
    visibility: "ホバー・フォーカス時とタッチ端末で表示"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    height: 32px
    padding: "6px 12px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-primary-active:
    backgroundColor: "{colors.primary-active}"
  button-primary-disabled:
    backgroundColor: "{colors.primary-disabled}"
    textColor: "{colors.on-primary}"
  button-default:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    border: "1px solid {colors.hairline-strong}"
    height: 32px
    padding: "6px 12px"
  button-default-hover:
    backgroundColor: "{colors.surface-hover}"
  button-default-active:
    backgroundColor: "{colors.hairline}"
  button-subtle:
    backgroundColor: transparent
    textColor: "{colors.ink-secondary}"
    typography: "{typography.ui}"
    rounded: "{rounded.sm}"
    height: 28px
    padding: "4px 8px"
  button-subtle-hover:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.ink}"
  button-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.danger}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    border: "1px solid {colors.danger-border}"
    height: 32px
    padding: "6px 12px"
  button-danger-hover:
    backgroundColor: "{colors.danger-bg}"
  button-link:
    backgroundColor: transparent
    textColor: "{colors.link}"
    typography: "{typography.ui}"
  button-link-hover:
    textDecoration: underline
  button-disabled:
    opacity: 0.5
    cursor: not-allowed
  icon-button:
    backgroundColor: transparent
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.sm}"
    size: 32px
    iconSize: 16px
  icon-button-hover:
    backgroundColor: "{colors.surface-hover}"
  focus-ring:
    outline: "2px solid {colors.focus-ring}"
    outlineOffset: 2px
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    placeholderColor: "{colors.placeholder}"
    typography: "{typography.ui}"
    rounded: "{rounded.sm}"
    border: "1px solid {colors.hairline-strong}"
    height: 32px
    padding: "6px 10px"
  input-hover:
    border: "1px solid {colors.ink-secondary}"
  input-focus:
    border: "1px solid {colors.focus-ring}"
    boxShadow: "0 0 0 2px {colors.focus-halo}"
  input-error:
    border: "1px solid {colors.danger}"
  input-readonly:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink-secondary}"
  field-label:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
  field-help:
    textColor: "{colors.muted}"
    typography: "{typography.caption}"
  field-error:
    textColor: "{colors.danger}"
    typography: "{typography.caption}"
  select-subtle:
    backgroundColor: transparent
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.sm}"
    height: 32px
    padding: "4px 8px"
  select-subtle-hover:
    backgroundColor: "{colors.surface-hover}"
  code-editor:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.sm}"
    border: "1px solid {colors.hairline-strong}"
    lineHeight: 1.6
    minHeight: 60vh
  tab:
    backgroundColor: transparent
    textColor: "{colors.ink-secondary}"
    typography: "{typography.ui}"
    height: 40px
    padding: "0 14px"
  tab-hover:
    textColor: "{colors.ink}"
  tab-selected:
    textColor: "{colors.link}"
    typography: "{typography.ui-strong}"
    borderBottom: "2px solid {colors.primary}"
  tab-list:
    borderBottom: "1px solid {colors.hairline}"
  chip:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    height: 24px
    padding: "0 10px"
  chip-brand:
    backgroundColor: "{colors.wine-50}"
    textColor: "{colors.wine-800}"
  chip-success:
    backgroundColor: "{colors.success-bg}"
    textColor: "{colors.success}"
  chip-warning:
    backgroundColor: "{colors.warning-bg}"
    textColor: "{colors.warning}"
  chip-danger:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger}"
  chip-info:
    backgroundColor: "{colors.info-bg}"
    textColor: "{colors.info}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    border: "1px solid {colors.hairline}"
    shadow: "{elevation.shadow-1}"
    padding: "20px 24px"
  card-title:
    textColor: "{colors.ink}"
    typography: "{typography.title-md}"
  table:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.table}"
    rounded: "{rounded.sm}"
    border: "1px solid {colors.hairline}"
  table-header:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label}"
    height: 36px
  table-row:
    height: 40px
    borderBottom: "1px solid {colors.hairline}"
  table-row-hover:
    backgroundColor: "{colors.surface-hover}"
  banner-success:
    backgroundColor: "{colors.success-bg}"
    textColor: "{colors.success}"
    border: "1px solid {colors.success-border}"
    borderLeft: "4px solid {colors.success}"
    typography: "{typography.ui}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
  banner-warning:
    backgroundColor: "{colors.warning-bg}"
    textColor: "{colors.warning}"
    border: "1px solid {colors.warning-border}"
    borderLeft: "4px solid {colors.warning}"
    typography: "{typography.ui}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
  banner-danger:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger}"
    border: "1px solid {colors.danger-border}"
    borderLeft: "4px solid {colors.danger}"
    typography: "{typography.ui}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
  banner-info:
    backgroundColor: "{colors.info-bg}"
    textColor: "{colors.info}"
    border: "1px solid {colors.info-border}"
    borderLeft: "4px solid {colors.info}"
    typography: "{typography.ui}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
  chat-header:
    backgroundColor: "{colors.background}"
    textColor: "{colors.ink}"
    typography: "{typography.title-md}"
    height: 52px
    padding: "0 24px"
    borderBottom: "1px solid {colors.hairline}"
  chat-column:
    maxWidth: 768px
    gap: 24px
  message-user:
    backgroundColor: "{colors.user-bubble}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    border: "1px solid {colors.user-bubble-border}"
    rounded: "16px 16px 4px 16px"
    padding: "10px 16px"
    maxWidth: 80%
    align: end
  message-assistant:
    backgroundColor: transparent
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    padding: 0
  message-avatar:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.full}"
    size: 28px
  answer-footer:
    height: 28px
    gap: 8px
  answer-copy:
    backgroundColor: transparent
    textColor: "{colors.ink-secondary}"
    typography: "{typography.caption}"
    rounded: "{rounded.sm}"
    height: 28px
    padding: "4px 8px"
  answer-copy-hover:
    backgroundColor: "{colors.surface-hover}"
  answer-copy-done:
    textColor: "{colors.success}"
  answer-model:
    textColor: "{colors.muted}"
    typography: "{typography.mono-sm}"
  progress-dots:
    textColor: "{colors.ink-secondary}"
    dotColor: "{colors.primary}"
    dotSize: 6px
    cycle: 1200ms
  composer:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    border: "1px solid {colors.hairline-strong}"
    rounded: "{rounded.pill}"
    shadow: "{elevation.shadow-2}"
    padding: "10px 8px 10px 12px"
    minHeight: 52px
    maxHeight: 40vh
  composer-focus:
    border: "1px solid {colors.focus-ring}"
  composer-send:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.full}"
    size: 36px
  composer-send-hover:
    backgroundColor: "{colors.primary-hover}"
  composer-send-disabled:
    backgroundColor: "{colors.primary-disabled}"
  attachment-chip:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    height: 28px
    padding: "0 6px 0 10px"
  file-link:
    textColor: "{colors.link}"
    typography: "{typography.ui}"
  file-expired:
    textColor: "{colors.muted}"
    textDecoration: line-through
  citations-title:
    textColor: "{colors.muted}"
    typography: "{typography.eyebrow}"
  citation-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    border: "1px solid {colors.hairline}"
    borderLeft: "3px solid {colors.primary}"
    rounded: "{rounded.md}"
    height: 36px
    padding: "0 12px"
  citation-card-hover:
    backgroundColor: "{colors.wine-50}"
  citation-system:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    height: 20px
    padding: "0 8px"
  route-trail:
    textColor: "{colors.ink-secondary}"
    typography: "{typography.caption}"
    gap: 6px
    minHeight: 28px
  route-marker:
    backgroundColor: "{colors.primary}"
    size: 8px
    rounded: "{rounded.sm}"
  route-step:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.caption}"
    border: "1px solid {colors.hairline}"
    rounded: "{rounded.full}"
    height: 24px
    padding: "0 10px"
  route-step-agent:
    backgroundColor: "{colors.wine-50}"
    textColor: "{colors.wine-800}"
    border: "1px solid {colors.wine-200}"
  route-separator:
    textColor: "{colors.placeholder}"
  route-reason:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.ui}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
  route-pending:
    textColor: "{colors.muted}"
    border: "1px dashed {colors.hairline-strong}"
  clarify-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    border: "1px solid {colors.hairline}"
    borderLeft: "3px solid {colors.primary}"
    rounded: "{rounded.md}"
    shadow: "{elevation.shadow-1}"
    padding: "16px 20px"
  clarify-option:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.ui}"
    border: "1px solid {colors.hairline-strong}"
    rounded: "{rounded.full}"
    height: 32px
    padding: "0 14px"
  clarify-option-hover:
    backgroundColor: "{colors.wine-50}"
    border: "1px solid {colors.wine-300}"
  welcome-systems:
    gap: 8px
    maxWidth: 640px
  welcome-system-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.caption}"
    border: "1px solid {colors.hairline}"
    rounded: "{rounded.full}"
    height: 28px
    padding: "0 12px"
  welcome:
    textColor: "{colors.ink-secondary}"
    titleTypography: "{typography.display}"
    offsetTop: 20vh
  tree-item:
    backgroundColor: transparent
    textColor: "{colors.ink}"
    typography: "{typography.ui}"
    rounded: "{rounded.sm}"
    height: 30px
    indent: 16px
  tree-item-hover:
    backgroundColor: "{colors.surface-hover}"
  tree-item-selected:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.on-selected}"
  viewer:
    backgroundColor: "{colors.surface}"
    padding: "24px 28px"
  viewer-title:
    textColor: "{colors.ink}"
    typography: "{typography.headline}"
  viewer-meta:
    textColor: "{colors.muted}"
    typography: "{typography.mono-sm}"
  markdown-body:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    maxWidth: 860px
    paragraphGap: 16px
  markdown-h1:
    typography: "{typography.display}"
    borderBottom: "2px solid {colors.hairline}"
    margin: "32px 0 16px"
  markdown-h2:
    typography: "{typography.headline}"
    borderBottom: "1px solid {colors.hairline}"
    margin: "40px 0 16px"
  markdown-h3:
    typography: "{typography.title-lg}"
    borderLeft: "4px solid {colors.primary}"
    paddingLeft: 12px
    margin: "32px 0 12px"
  markdown-h4:
    typography: "{typography.title-md}"
    margin: "24px 0 8px"
  markdown-anchor-highlight:
    backgroundColor: "{colors.wine-50}"
    duration: 1500ms
  markdown-link:
    textColor: "{colors.link}"
  markdown-link-hover:
    textDecoration: underline
  markdown-blockquote:
    textColor: "{colors.ink-secondary}"
    borderLeft: "4px solid {colors.hairline-strong}"
    padding: "0 16px"
  markdown-image:
    rounded: "{rounded.sm}"
    border: "1px solid {colors.hairline}"
    maxWidth: 100%
  markdown-hr:
    borderTop: "1px solid {colors.hairline}"
    margin: "32px 0"
  code-block:
    backgroundColor: "{colors.code-bg}"
    textColor: "{colors.code-fg}"
    typography: "{typography.code-block}"
    rounded: "{rounded.md}"
    padding: 16px
  code-block-language:
    textColor: "{colors.code-comment}"
    typography: "{typography.mono-sm}"
  code-inline:
    backgroundColor: "{colors.code-inline-bg}"
    textColor: "{colors.code-inline-fg}"
    typography: "{typography.mono}"
    rounded: "{rounded.sm}"
    padding: "0.1em 0.4em"
  mermaid-frame:
    backgroundColor: "{colors.surface}"
    border: "1px solid {colors.hairline}"
    rounded: "{rounded.md}"
    padding: 16px
  excel-sheet-tab:
    backgroundColor: transparent
    textColor: "{colors.ink-secondary}"
    typography: "{typography.ui}"
    height: 36px
    padding: "0 12px"
  excel-sheet-tab-selected:
    textColor: "{colors.link}"
    borderBottom: "2px solid {colors.primary}"
  excel-header-cell:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.muted}"
    typography: "{typography.mono-sm}"
    rowHeaderWidth: 40px
    colHeaderHeight: 22px
  excel-cell:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.table}"
    gridLine: "1px solid {colors.grid-line}"
    note: "ファイル側の書式を優先し、本デザインの色で上書きしない"
  excel-image-unsupported:
    textColor: "{colors.muted}"
    typography: "{typography.caption}"
    border: "1px dashed {colors.hairline-strong}"
  admin-form-row:
    labelWidth: 240px
    gap: 16px
    breakpoint: 960px
  save-bar:
    backgroundColor: "{colors.surface}"
    borderTop: "1px solid {colors.hairline}"
    height: 56px
    padding: "0 24px"
  login-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    shadow: "{elevation.shadow-2}"
    width: 400px
    padding: 32px
  login-band:
    backgroundColor: "{colors.primary}"
    height: 4px
  empty-state:
    iconColor: "{colors.placeholder}"
    iconSize: 32px
    textColor: "{colors.ink-secondary}"
    typography: "{typography.ui}"
  skeleton:
    backgroundColor: "{colors.surface-sunken}"
    rounded: "{rounded.sm}"
  spinner:
    color: "{colors.primary}"
    size: 16px
  dialog:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    shadow: "{elevation.shadow-3}"
    padding: 24px
    maxWidth: 480px
  dialog-scrim:
    backgroundColor: "{colors.scrim}"
---

# DESIGN.md — Knowledge Compass デザインシステム

本書は Knowledge Compass の画面デザインの基準です。新しい画面や部品を作るとき、既存の画面を直すときは、ここに書いた値と規則に従います。
値はすべて CSS カスタムプロパティ(デザイントークン)として `frontend/src/styles.css` の `:root` に置き、コンポーネントでは直接の色コードを書きません。

## 0. この文書の読み方

- **冒頭の YAML(フロントマター)が値の正本です。** 色・文字・角丸・余白・影・動き・部品ごとの値を機械が読める形で持ちます。
  本文(以降の章)は、その値を選んだ理由と使い方の規則を説明します。両者が食い違う場合は YAML を正とし、本文を直します。
- **参照の書き方**: 部品の値は `"{colors.primary}"` のように、トークンを `{グループ.名前}` で参照します。部品に直接の色コードや寸法を書くのは、
  その部品にしか現れない値(高さ・幅など)だけにします。
- **状態の名前**: 部品名の後ろに `-hover` / `-active` / `-focus` / `-selected` / `-disabled` / `-error` / `-done` を付けたものは、
  元の部品との差分だけを持ちます(書いていない値は元の部品と同じ)。
- **CSS との対応**: YAML のトークンは 11 章の CSS カスタムプロパティに 1 対 1 で書き写します。名前の対応は次のとおりです。

| YAML | CSS | | YAML | CSS |
|---|---|---|---|---|
| `colors.background` | `--bg` | | `colors.ink` | `--fg` |
| `colors.surface` | `--panel` | | `colors.ink-secondary` | `--fg-secondary` |
| `colors.surface-sidebar` | `--sidebar` | | `colors.muted` | `--muted` |
| `colors.hairline` | `--border` | | `colors.primary` | `--primary` |
| `colors.hairline-strong` | `--border-strong` | | `colors.primary-hover` | `--primary-hover` |
| `colors.wine-*` | `--wine-*` | | `colors.user-bubble` | `--user-bubble` |
| `typography.*`(サイズ) | `--text-*` | | `rounded.*` | `--radius-*` |
| `spacing.xxs`〜`4xl` | `--space-1`〜`--space-12` | | `elevation.*` | `--shadow-*` |


---

## 1. コンセプト: 「静かな書斎」

手元の資料を調べ、確かめ、持ち帰るための道具です。主役は回答と資料の中身で、画面の枠は控えめにします。
Knowledge Compass は、システムごとのナレッジ検索エージェントの中から、問いにふさわしいものを見極めて選び取り、資料まで案内します。
そのため画面は「答え」だけでなく、**どこを選んで、なぜそこをたどったか**を静かに、しかし必ず見せます。
名前の Compass(羅針盤)にちなみ、ブランド色のワインレッドは「ここをたどればよい」と示す赤い目印(道標や栞紐の赤)として使います。
選択中の項目・根拠カードの左端・章へ移動したときの強調など、利用者が次にたどる場所を示す所に置きます。

| 原則 | 意味 | 具体例 |
|---|---|---|
| **読むことが最優先** | 長い回答や手順書を疲れずに読める | 本文は 16px・行間 1.85、1 行は全角 40〜45 文字前後に収める |
| **会話は一本の流れ** | 質問と回答を中央の 1 列に並べ、視線を左右に振らない | 会話の列は最大 768px、入力欄は列の下に浮かせる |
| **色は意味のある所だけ** | ワインレッドは「主操作・選択中・自分・たどる先」の印にだけ使う | 主ボタン、選択中のタブとセッション、自分の質問の吹き出し、経路の目印と選んだエージェント、根拠カードの左端 |
| **選んだ道筋を見せる** | どのシステム・環境・エージェントを選んだかを、回答より先に示す | 回答の上の経路表示(9.13)、選んだ理由の開閉 |
| **迷ったら確かめる** | 対象を決めきれないときは、推測で答えず選択肢で問い返す | 確認カード(9.14)の選択肢ボタン |
| **温かい無彩色** | 真っ白・真っ黒を避け、少し赤みのある生成り色とグレーで落ち着かせる | 背景 `#FAF8F6`、本文 `#26201E` |
| **技術情報は等幅で** | パス・モデル名・コードは等幅書体で示し、本文と区別する | 根拠のパス、回答のモデル名、Excel の列見出し |
| **はっきりした状態** | フォーカス・無効・エラーは色だけに頼らず、形と文言でも示す | 2px のフォーカスリング、アイコン付きの警告 |

---

## 2. カラー

### 2.1 ブランド(ワインレッド)

| トークン | 値 | 用途 |
|---|---|---|
| `--wine-950` | `#2A0912` | 最も濃い文字(ブランド色の上の見出しなど) |
| `--wine-900` | `#3F0F1D` | 押下中の主ボタン |
| `--wine-800` | `#5C1529` | 主ボタンのホバー、インラインコードの文字 |
| `--wine-700` | `#731B34` | リンク、選択中のタブの文字 |
| `--wine-600` | `#8C2341` | **主色**: 主ボタン、選択中の印、フォーカスリング、経路の目印 |
| `--wine-500` | `#A6344F` | アイコンの強調 |
| `--wine-400` | `#C05A72` | 図(mermaid)の線の強調 |
| `--wine-300` | `#D98FA0` | 無効状態の主ボタン |
| `--wine-200` | `#ECC4CE` | 自分の質問の吹き出しの枠、選択中の行の枠、選んだエージェントのチップの枠 |
| `--wine-100` | `#F6E3E8` | 選択中のセッション・ツリー項目の背景 |
| `--wine-50` | `#FBF2F4` | 自分の質問の吹き出しの背景、選んだエージェントのチップ、ホバーの淡い背景 |

- `--wine-600` と白の組み合わせはコントラスト比 8.6:1 で、文字にも背景にも使えます。
- ワインレッドを広い面(ヘッダ全体・サイドバー全体など)に塗りません。面積はおおむね画面の 5% 以内に収めます。
- 「たどる先」の印として使うのは、1 つの回答につき経路の目印・選んだエージェント・根拠カードの左端だけです。選ばれなかった候補には使いません。

### 2.2 ニュートラル(温かいグレー)

| トークン | 値 | 用途 |
|---|---|---|
| `--bg` | `#FAF8F6` | アプリ全体の背景(生成り色) |
| `--panel` | `#FFFFFF` | カード、入力欄、ヘッダ、ビューア |
| `--sidebar` | `#F3EFEC` | サイドバー(セッション一覧・ナレッジツリー) |
| `--surface-hover` | `#EEE8E4` | 項目のホバー |
| `--surface-sunken` | `#F3EFEC` | インラインコード、表の見出し、Excel の見出し |
| `--border` | `#E6E0DC` | 区切り線、カードの枠 |
| `--border-strong` | `#D3CBC6` | 入力欄の枠、表の外枠 |
| `--fg` | `#26201E` | 本文 |
| `--fg-secondary` | `#5E5551` | 補足、ラベル(コントラスト比 6:1 以上) |
| `--muted` | `#6B625E` | 日時・サイズなどの付記(背景・サイドバー上で 5:1 以上) |
| `--placeholder` | `#958C87` | 入力欄のプレースホルダだけに使う(白地で 3.3:1。本文には使わない) |

### 2.3 意味の色

| 種類 | 文字・アイコン | 背景 | 枠 | 用途 |
|---|---|---|---|---|
| 成功 `--success` | `#22704F` | `#ECF6F0` | `#BFE0CD` | 保存完了、コピー完了 |
| 警告 `--warning` | `#8A5A00` | `#FFF6E0` | `#F2D58A` | ガードレールの遮断、期限切れ |
| エラー `--danger` | `#B3261E` | `#FDEDEB` | `#F3C2BC` | 失敗、削除操作 |
| 情報 `--info` | `#285A8C` | `#EDF3FA` | `#C3D6EC` | 案内、順番待ち |

- エラーの赤とブランドのワインレッドは近い色です。エラーは必ず「⚠ アイコン + 文言 + 淡い背景」で示し、色だけで区別させません。
- 削除ボタンは枠線だけの赤(後述の `danger`)とし、塗りの赤ボタンは確認ダイアログの最終操作にだけ使います。

### 2.5 グラフ

| トークン | 値 | 用途 |
|---|---|---|
| `--chart-1` | `--wine-500`(`#A6344F`) | 1 系列のグラフ(縦棒・折れ線)、表の中の比例の横棒 |
| `--chart-good` | `#3A6EA5` | 評価の「役に立った」 |
| `--chart-bad` | `#C4622D` | 評価の「役に立たなかった」 |

- 3 色とも、地 `--bg`・`--panel` に対して明度・彩度・色覚の多様性での見分け・コントラスト 3:1 以上の検証を通しています。
- 良し悪しを緑と赤で分けません(色覚によっては見分けにくいため)。青と橙の組にし、凡例・吹き出し・表に「役に立った」「役に立たなかった」の文言を必ず出します。
- 格子線は `--border`、軸は `--muted`、目盛りの文字は 11px・`--muted`・等幅数字。縦棒は日の間隔の 6 割の幅で、基線から離れた側の角を 2px 丸めます。折れ線は 2px で、記録のない日は線を切ります。

### 2.4 コード

| トークン | 値 | 用途 |
|---|---|---|
| `--code-bg` | `#2B2523` | コードブロックの背景(温かい黒) |
| `--code-fg` | `#F3EDEA` | コードブロックの文字 |
| `--code-comment` | `#A39892` | コメント |
| `--code-accent` | `#E59AAE` | 色分け: キーワード・組み込み・Makefile の対象 |
| `--code-string` | `#B8D8A0` | 色分け: 文字列・正規表現 |
| `--code-number` | `#F0C27E` | 色分け: 数値・リテラル(true / null など) |
| `--code-title` | `#9EC8EE` | 色分け: 関数名・クラス名・見出し |
| `--code-type` | `#DDB892` | 色分け: 型・プリプロセッサ指令(`#include` など) |
| `--code-attr` | `#C9B6F2` | 色分け: 属性・JSON / YAML のキー・変数 |
| `--code-inline-bg` | `#F3EFEC` | インラインコードの背景 |
| `--code-inline-fg` | `#5C1529` | インラインコードの文字 |

---

## 3. タイポグラフィ

### 3.1 書体
Web フォントは読み込みません(閉じたネットワークで外部に接続しないため)。OS の書体を次の順で使います。

```css
--font-sans: "Segoe UI Variable Text", "Segoe UI", "Hiragino Sans", "Hiragino Kaku Gothic ProN",
             "Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif;
--font-mono: "Cascadia Code", "SFMono-Regular", Consolas, "BIZ UDGothic", "Noto Sans Mono CJK JP", monospace;
```

### 3.2 文字サイズ

| トークン | サイズ / 行間 / 太さ | 用途 |
|---|---|---|
| `--text-xs` | 12px / 1.5 / 400 | 付記(日時、サイズ、モデル名) |
| `--text-sm` | 13px / 1.5 / 400 | 表、補足、バッジ |
| `--text-ui` | 14px / 1.5 / 400 | **UI の基準**(ボタン、入力、ナビ、一覧) |
| `--text-body` | 16px / 1.85 / 400 | **読み物の基準**(回答、Markdown の本文) |
| `--text-lg` | 18px / 1.6 / 600 | カードの見出し、h4 |
| `--text-xl` | 20px / 1.5 / 600 | 画面の小見出し、h3 |
| `--text-2xl` | 24px / 1.4 / 600 | 画面のタイトル、h2 |
| `--text-3xl` | 28px / 1.35 / 700 | Markdown の h1、ログイン画面のタイトル |

- 太さは 400 / 600 / 700 の 3 段だけを使います。
- 字間は既定のまま。見出しだけ `letter-spacing: 0.01em` とします。
- 数字が並ぶ表(サイズ、件数)は `font-variant-numeric: tabular-nums` で桁を揃えます。

---

## 4. 余白・角丸・影

### 4.1 余白(4px グリッド)
`--space-1: 4px` / `--space-2: 8px` / `--space-3: 12px` / `--space-4: 16px` / `--space-5: 20px` / `--space-6: 24px` / `--space-8: 32px` / `--space-10: 40px` / `--space-12: 48px`

- 部品の内側は 8・12・16px、部品同士の間は 8・16px、区画の間は 24・32px を基本にします。

### 4.2 角丸

| トークン | 値 | 用途 |
|---|---|---|
| `--radius-sm` | 4px | ボタン、入力欄、選択欄、タブ、表 |
| `--radius-md` | 8px | カード、ドロップダウン、コードブロック、根拠カード |
| `--radius-lg` | 16px | 自分の質問の吹き出し |
| `--radius-pill` | 24px | 入力欄(コンポーザ) |
| `--radius-full` | 999px | チップ、バッジ、丸い送信ボタン、アバター |

### 4.3 影

| トークン | 値 | 用途 |
|---|---|---|
| `--shadow-1` | `0 1px 2px rgba(38, 32, 30, 0.06)` | カード、ヘッダの下端 |
| `--shadow-2` | `0 4px 14px rgba(38, 32, 30, 0.08)` | コンポーザ、ドロップダウン |
| `--shadow-3` | `0 12px 32px rgba(38, 32, 30, 0.14)` | ダイアログ、メニュー |

影は 3 段だけを使い、色付きの影は使いません。

---

## 5. 動き

| トークン | 値 | 用途 |
|---|---|---|
| `--ease` | `cubic-bezier(0.2, 0, 0, 1)` | すべての遷移 |
| `--duration-fast` | 120ms | ホバー、押下、フォーカス |
| `--duration-base` | 200ms | 開閉、表示の切替、コピー完了の表示 |

- `prefers-reduced-motion: reduce` のときは遷移とスピナーの回転以外のアニメーションを止めます。
- 回答生成中は、3 つの点が順に明滅するインジケータ(1.2s 周期)を使います。
- 経路は、決まった段から左から順に表示します(各段 `--duration-base` でフェードイン)。決まる前の段は破線の枠で場所だけ示し、ガタつかないよう高さを先に確保します。

---

## 6. アクセシビリティ

- 文字と背景のコントラストは WCAG 2.2 AA(本文 4.5:1、大きな文字・アイコン 3:1)以上にします。
- フォーカスは `outline: 2px solid var(--wine-600); outline-offset: 2px;` で必ず見せます(`:focus-visible`)。`outline: none` は禁止です。
- 押せる部品の大きさは最小 32 × 32px、タッチ端末では 44 × 44px にします。
- アイコンだけのボタンには `aria-label` と `title` を付けます。
- 状態は色だけで伝えません(アイコン・文言・形を併用)。
- ホバーで現れる操作(セッションの改名・削除など)は、キーボードのフォーカス時とタッチ端末では常に表示します。
- 経路表示は `aria-label="選んだ経路"` を付けた順序付きリストにし、区切りの記号は読み上げない(`aria-hidden`)ようにします。選んだ理由の開閉は `<details>` / `<summary>` を使います。
- 経路が決まったときと確認カードが出たときは、`aria-live="polite"` の領域で「system1・本番・運用手順を選びました」のように 1 文で知らせます。

---

## 7. アイコン

- 線のアイコン(線幅 1.5px、角は丸め)を 16px(UI 内)と 20px(ナビ・空状態)で使います。色は文字色を継承します(`currentColor`)。
- 推奨は Lucide(ISC ライセンス)の SVG をインラインで使うことです。新しいアイコン集を入れる場合は、無料・商用利用可のライセンスであることを確認スクリプトで確かめます。
- 絵文字はアイコンとして使いません(端末で見た目が変わるため)。アイコンは `frontend/src/app/shared/icon.component.ts` の `ICONS` に登録して `<app-icon name="…" />` で使います。

---

## 8. レイアウト

### 8.1 全体の骨組み

```
┌──────────────────────────────────────────────────────────────┐
│ ヘッダ 48px(白、下端に --border と --shadow-1)               │
├──────────────┬───────────────────────────────────────────────┤
│ サイドバー    │ メイン領域(--bg)                              │
│ 260〜280px    │                                               │
│ (--sidebar)   │                                               │
└──────────────┴───────────────────────────────────────────────┘
```

- **ヘッダ**: 左にブランド(24px のブランドの印(13 章) + アプリ名、`--text-ui` 600)。中央寄りに画面切替(チャット / ナレッジ / 管理)を下線タブで並べ、選択中は文字 `--wine-700` と 2px の下線 `--wine-600`。右に表示名(押すとアカウント画面)とログアウト(控えめなボタン)。
- **サイドバー**: 背景 `--sidebar`、右端に `--border`。項目は高さ 36px、角丸 `--radius-sm`、ホバー `--surface-hover`、選択中は背景 `--wine-100`・文字 `--wine-900`・左端に 3px の `--wine-600`。
- **サイドバーの開閉**: チャット・ナレッジ画面のサイドバーは、利用者が閉じて幅 48px の帯にでき(アイコンボタン `panel-left-close`「サイドバーを閉じる」を「新しいチャット」/検索のタブの行の右端に置く)、帯の `panel-left-open`「サイドバーを開く」で戻せます。中身は閉じても DOM に残して `hidden` にし、検索の入力・ツリーの展開などを保ちます。開閉はアニメーションなしで、状態は画面ごとにブラウザへ保存します(下の自動の折りたたみとは別の、利用者の操作です)。
- **ブレークポイント**: 1024px 未満でサイドバーを折りたたみ、ヘッダ左のボタンで重ねて開きます。640px 未満では会話の左右の余白を 12px にします。

### 8.2 チャット画面

```
┌──────────────┬───────────────────────────────────────────────┐
│ + 新しいチャット │ タイトル                     [モデル ▾]     │ ← 画面上部 52px
│ 🔍 質問履歴を検索│                                               │
│ ・セッション   │        ┌─────────────────────────┐            │
│ ・セッション   │        │            自分の質問(右寄せ吹き出し)│
│              │        └─────────────────────────┘            │
│              │   ◆ ▪ system1 › 本番 › 運用手順   選んだ理由 ▾ │ ← 経路
│              │     回答(吹き出しなし、本文そのまま)          │
│              │     根拠カード [system1] パス      原本 Excel  │
│              │     [コピー]                    gpt-oss:20b   │
│              │                                               │
│              │   ╭───────────────────────────────────╮      │
│              │   │ 📎  質問を入力…                    (↑) │ ← コンポーザ
│              │   ╰───────────────────────────────────╯      │
└──────────────┴───────────────────────────────────────────────┘
```

- **質問履歴の検索**: 「新しいチャット」の下に検索欄(左に `search` アイコン、語があれば右に「×」のクリア)。語を入れると、セッション一覧の代わりに見出し「検索結果(N 件)」と結果を出します。結果はセッションごとに、名前(`--text-sm`・太字)と、一致した質問(新しい順に 3 件まで。`--text-sm`・`--fg-secondary` で 2 行まで、下に日時を `--text-xs`・`--muted`)を並べ、4 件以上なら「ほか N 件」を添えます。一致した部分はナレッジの検索と同じ `<mark>`(`--warning-bg` の地に `--warning-border` の細い縁)で示します。表示中のセッションは一覧と同じ選択中の背景にします。質問を選ぶと、そのセッションを開いてその質問を中央に寄せ、吹き出しを 2 秒間 `--focus-ring` の枠で囲みます。
- **会話の列**: 最大幅 768px で中央寄せ。メッセージ同士の間は 24px。
- **自分の質問**: 右寄せの吹き出し。背景 `--wine-50`、枠 1px `--wine-200`、角丸 `--radius-lg`(右下だけ 4px)、最大幅は列の 80%。文字は `--text-body`。
- **AI の回答**: 吹き出しを付けず、列の幅いっぱいに本文を置きます。左に 28px の丸いアバター(`--wine-600` の地に白の記号)。読み物として `--text-body` を使います。
- **経路**: 回答の本文の直前、アバターの右に経路表示(9.13)を置きます。回答が出る前から表示し、決まった段から埋めます。
- **確認の問いかけ**: 対象を決めきれないときは、回答の代わりに確認カード(9.14)を置きます。選択肢を押すと、その内容を自分の質問として送ります。
- **回答の足元**: 左にコピーなどの操作(アイコン + 文言の控えめなボタン、高さ 28px)、右にモデル名(`--font-mono`・`--text-xs`・`--muted`)。コピー完了は文言を「✓ コピーしました」に変え、文字色 `--success` で 2 秒表示します。
- **遮断・エラーの回答**: 本文の上に警告 / エラーのバナー(9.7)を置き、本文はそのまま表示します。
- **進捗**: 回答の位置に 3 点のインジケータと進捗文言(`--fg-secondary`)。文言は案内の段階に合わせて「対象を見極めています」→「system1 のナレッジを探しています」→「回答をまとめています」と変えます。順番待ちは情報色のチップ「順番待ち」を添えます。
- **コンポーザ**: 列の下端に浮かせる(下から 16px、`position: sticky`)。白の地、枠 1px `--border-strong`、角丸 `--radius-pill`、`--shadow-2`。フォーカス時は枠を `--wine-600` にします。左に添付ボタン、右に 36px の丸い送信ボタン(`--wine-600`、入力が空・送信中は `--wine-300`)。添付済みのファイルはコンポーザの上にチップで並べます。
- **モデル選択**: 画面上部の右に、枠なしの選択欄(ホバーで `--surface-hover`)。モデル名は等幅で表示し、既定のモデルには「(既定)」を付けます。
- **ウェルカム**: 会話が空のとき、列の上から 20vh の位置にアプリ名(`--text-3xl`)とウェルカム文(`--fg-secondary`)を中央に置きます。その下に「案内できるシステム」として対象システムをチップ(`welcome-system-chip`)で並べ、どこまで案内できるかを最初に伝えます。チップは説明のためのもので、押しても何も起きません。

### 8.3 ナレッジ画面

- **ツリー**: サイドバー幅 280px。ディレクトリは開閉の矢印付き、ファイルは種類のアイコン付き。階層ごとに 16px 字下げ。最上位(システムの単位)は `typography.eyebrow` の見出しにして、チャットの経路やチップと同じ名前で表示します。
- **ビューア**: 白の面に、上部に見出し(ファイル名 `--text-2xl`、その下にパスとサイズを等幅・`--muted` で)と右寄せの操作(原本 Excel を表示 / ダウンロード)。
- **Markdown の本文**: 最大幅 860px、`--text-body`。見出しは次の通り。
  - h1: `--text-3xl`、下に 2px の `--border`、上 32px・下 16px の余白
  - h2: `--text-2xl`、下に 1px の `--border`、上 40px・下 16px
  - h3: `--text-xl`、左に 4px の `--wine-600` の縦線と 12px の字下げ
  - h4 以下: `--text-lg`
- **章へ移動したとき**: 移動先の見出しの背景を `--wine-50` にして 1.5 秒かけて元に戻し、どこに来たかを示します。見出しの上には 16px の余白を残してスクロールします。
- **Excel 表示**: 表計算ソフトに近い見た目にします。
  - シートのタブは表の上に下線タブで並べます(選択中は `--wine-600` の下線)。
  - 行見出し・列見出しは背景 `--surface-sunken`、文字 `--muted`・`--text-xs`・等幅。左上の角は空白。
  - 格子線は 1px `#E1DBD7`。セルの文字は `--text-sm`。
  - ファイル側の書式(太字・色・罫線など)はそのまま再現し、本デザインの色で上書きしません。
  - 表示できない画像は、同じ位置と大きさに破線の枠(`--border-strong`)と「表示できない画像」(`--muted`)を置きます。

### 8.4 管理画面

- 画面のタイトル(`--text-2xl`)の下に下線タブ(アカウント / 設定 / ハーネス設計 / 統計 / 監査ログ・システム情報)。ハーネス設計の中は、`--surface-sunken` の帯に並べた切り替え(選んだものは `--panel` の地と `--wine-700` の太字。AGENT 設定 / フィードバック・改善案)。
- AGENT 設定は、左の幅 300px の列に上下 2 枚のカード(上: ファイルツリー、下: 履歴)、右に 2 行にまたがる編集エリアのカードを置きます。高さは画面に合わせ(最小 560px)、各カードの中でスクロールします。幅 900px 未満では 1 列(ツリー・編集エリア・履歴の順)。
  - ファイルツリーは等幅・`--text-sm`、行の高さ 28px、深さごとに 14px 字下げ。フォルダは開閉の山形と `folder` / `folder-open`、ファイルは `file`(指示ファイルは `file-text`)のアイコン。開いているファイルは地 `--selected-bg`・文字 `--selected-fg`・太字。警告は `warning` のアイコン(`--warning`)。
  - 右クリックのメニューと名前の入力は、押した位置に出す白い浮きカード(`--shadow-3`、枠 `--border-strong`、角丸 `--radius-md`)。
  - 履歴の版は、版の番号(太字)・「現在」のチップ・日時、操作、管理者とファイルの数の 3 行。開いた版は地 `--surface-sunken` で、変わったファイルを種類のチップとリンクで並べ、下に戻すボタン。
  - 編集エリアは上にパス(等幅・太字)と「未保存」のチップ、右に保存ボタン。差分を出すときは編集欄を隠し、差分の表示をエリアいっぱいに広げます。
- 内容は最大幅 1080px。設定はまとまりごとにカード(9.5)に分け、カードの見出しは `--text-lg`。
- 幅 960px 以上では、ラベルを左(幅 240px)、入力を右に置く 2 列の並びにします。補足説明はラベルの下に `--text-xs`・`--muted` で書きます。
- 保存ボタンは画面下端に固定する帯(白、上に `--border`)に置き、変更がないときは無効にします。
- 指示ファイル・SKILL の編集欄は等幅、背景 `--panel`、行間 1.6、編集エリアの残りの高さいっぱい(最小 320px)。

### 8.5 ログイン画面

- 背景 `--bg`。上端に高さ 4px の帯(`--wine-600`)を置きます。
- 中央に幅 400px のカード(`--shadow-2`、角丸 `--radius-md`、内側 32px)。上部にブランドの印とアプリ名(`--text-2xl`)、その下に役割の説明「ナレッジの AI 司書」(`--text-sm`・`--muted`。アプリ名を変えても固定)。
- 入力欄は縦に並べ、ログインボタンは幅いっぱいの主ボタン。エラーは入力欄の下にエラーバナーで表示します。

---

## 9. コンポーネント

### 9.1 ボタン

| 種類 | 通常 | ホバー | 押下 | 用途 |
|---|---|---|---|---|
| `primary` | 地 `--wine-600`・文字 白 | 地 `--wine-800` | 地 `--wine-900` | 画面で一番大事な操作(1 画面に 1 つ) |
| `default` | 地 `--panel`・枠 `--border-strong`・文字 `--fg` | 地 `--surface-hover` | 地 `--border` | 通常の操作 |
| `subtle` | 地 透明・文字 `--fg-secondary` | 地 `--surface-hover` | 地 `--border` | 回答の足元、ツールバー、アイコンボタン |
| `danger` | 地 `--panel`・枠 `--danger` の枠色・文字 `--danger` | 地 `--danger` の背景色 | — | 削除などの取り消せない操作 |
| `link` | 文字 `--wine-700`、下線なし | 下線 | — | 文中の操作 |

- 高さ: 標準 32px(内側 6px 12px)、小 28px、大 40px。角丸 `--radius-sm`。文字は `--text-ui`・600(`link` と `subtle` は 400)。
- 無効: 不透明度 0.5、カーソル `not-allowed`。`primary` の無効は地を `--wine-300` にします。
- アイコン付きのボタンは、アイコンと文言の間を 6px 空けます。

### 9.2 入力欄・選択欄

- 高さ 32px(複数行は内容に応じる)、地 `--panel`、枠 1px `--border-strong`、角丸 `--radius-sm`、内側 6px 10px。
- ホバーで枠 `--fg-secondary`、フォーカスで枠 `--wine-600` + 外側に 2px の `--wine-100` の輪。
- エラーのときは枠 `--danger` とし、下に `--text-xs` のエラー文言を置きます。
- 読み取り専用(自動入力される Wire API など)は地 `--surface-sunken`・文字 `--fg-secondary`。

### 9.3 タブ(下線タブ)

- 高さ 40px、文字 `--text-ui`・`--fg-secondary`、選択中は `--wine-700`・600 で下に 2px の `--wine-600`。タブ列の下に 1px の `--border`。

### 9.4 チップ・バッジ

- 高さ 24px、角丸 `--radius-full`、文字 `--text-xs`、内側 0 10px。
- 種類: ニュートラル(地 `--surface-sunken`)、ブランド(地 `--wine-50`・文字 `--wine-800`)、意味の色(2.3 の背景と文字)。
- 用途: 添付ファイル、順番待ち、ロール(管理者 / 一般)、有効 / 停止。

### 9.5 カード

- 地 `--panel`、枠 1px `--border`、角丸 `--radius-md`、`--shadow-1`、内側 20px 24px。見出しとの間は 16px。

### 9.6 表

- 外枠 1px `--border`・角丸 `--radius-sm`。見出し行は地 `--surface-sunken`・`--text-sm`・600・`--fg-secondary`。
- 行の高さ 40px、行の区切り 1px `--border`、ホバーで地 `--surface-hover`。縞模様は使いません。
- 操作の列は右寄せにし、ボタンは `subtle` か小さい `default`。

### 9.7 バナー(通知)

- 地と枠は 2.3 の意味の色、左端に 4px の濃い色の線、左にアイコン、内側 10px 14px、角丸 `--radius-sm`、文字 `--text-ui`。
- 表示位置: 画面上部の操作結果は内容の先頭、フォームのエラーは送信ボタンの直前。
- 成功のバナーは 4 秒後に消してよいが、エラーと警告は利用者が操作するまで残します。

### 9.8 根拠カード(チャットの回答の下)

- 見出し「根拠」(`--text-xs`・600・`--muted`・字間 0.04em)の下に、1 件 1 行のカードを縦に並べます。
- カード: 地 `--panel`、枠 1px `--border`、左に 3px の `--wine-600`、角丸 `--radius-md`、高さ 36px、内側 0 12px。
- 中身: ファイルのアイコン、システム名のチップ(`citation-system`、経路と同じ名前)、パス(`--font-mono`・`--text-sm`、長い場合は先頭を省略して末尾のファイル名を残す)、右端に「原本 Excel」のチップ(ブランド)。
- ホバーで地 `--wine-50`。カード全体を押せる範囲にします。

### 9.9 コードブロック・インラインコード

- コードブロック: 地 `--code-bg`、文字 `--code-fg`、`--font-mono` 13.5px・行間 1.6、角丸 `--radius-md`、内側 16px、横にあふれたらスクロール。
  右上に言語名(`--text-xs`・`--code-comment`)とコピーボタン(ホバーで表示、キーボードのフォーカスでも表示)を置きます。
- 色分け(highlight.js の `.hljs-*`): キーワード `--code-accent`、文字列 `--code-string`、数値 `--code-number`、関数名 `--code-title`、
  型 `--code-type`、属性・キー `--code-attr`、コメント `--code-comment`(斜体にしない)。どの色も地 `--code-bg` に対して 4.5:1 以上。
  色だけに意味を持たせない(文字はそのまま読める)。言語名がない・対応外のコードは `--code-fg` 一色。
- ナレッジのテキストファイル表示: コードブロックと同じ地・書体で、左に行番号の列(`--code-comment`、右寄せ、選択不可、右に 1px の区切り線)を置きます。
  CSV / TSV の表はチャットの表(9.10)と同じ見た目で、見出し行を固定(sticky)します。
- インラインコード: 地 `--code-inline-bg`、文字 `--code-inline-fg`、`--font-mono` 0.9em、内側 0.1em 0.4em、角丸 4px。

### 9.10 Markdown の要素

- 段落の間 16px。リストは字下げ 24px、項目の間 4px。
- 引用: 左に 4px の `--border-strong`、文字 `--fg-secondary`、内側 0 16px。
- 表: 9.6 と同じ見た目(行の高さは内容に合わせる)、横にあふれたらスクロール。
- リンク: `--wine-700`、ホバーで下線。外部リンクは末尾に小さな外部リンクのアイコン。ナレッジへのリンクは先頭に小さなファイルのアイコン。
- 画像: 最大幅 100%、角丸 `--radius-sm`、枠 1px `--border`。
- 区切り線: 1px `--border`、上下 32px。

### 9.11 図(mermaid)

- 図は白の面に置き、枠 1px `--border`、角丸 `--radius-md`、内側 16px、中央寄せ。
- mermaid のテーマ変数: `primaryColor: #FBF2F4`、`primaryBorderColor: #8C2341`、`primaryTextColor: #26201E`、`lineColor: #8A817C`、
  `secondaryColor: #F3EFEC`、`tertiaryColor: #FFFFFF`、`fontFamily: var(--font-sans)`、`fontSize: 14px`。
- 描画できなかった場合は、元のコードブロックの下にエラーバナー(警告)を出します。

### 9.12 空の状態・読み込み中

- 空の状態: 中央に 32px の線のアイコン(`--placeholder`)、1 行の説明(`--fg-secondary`)、必要なら 1 つだけ操作ボタン。
- 読み込み中: 300ms 以内に終わる処理では何も出しません。それより長い場合は、本文の形に似たスケルトン(`--surface-sunken` の帯)かスピナー(16px、`--wine-600`)。

### 9.13 経路表示(回答の上)

選んだシステム・環境・エージェントを、たどった順に 1 行で示します。Knowledge Compass が「なぜその答えなのか」を見せる中心の部品です。

```
▪ system1 › 本番 › 運用手順エージェント      選んだ理由 ▾
  └ 「本番」「夜間バッチ」という言葉から、system1 の本番環境の運用手順を選びました。
```

- 先頭に 8px の角丸四角の目印(`route-marker`、`--wine-600`)。道しるべの赤い印にあたります。
- 段はチップ(`route-step`、高さ 24px、地 `--panel`・枠 `--border`)で、区切りは `›`(`--placeholder`)。
  システムと環境は等幅にしません(名前として読むため)。最後の段の選んだエージェントだけ `route-step-agent`(地 `--wine-50`・文字 `--wine-800`・枠 `--wine-200`)にします。
- 右端に `subtle` の「選んだ理由」ボタン。開くと経路の下に理由(`route-reason`、地 `--surface-sunken`、1〜2 文)を出します。既定は閉じた状態です。
- 複数のエージェントを順にたどった場合は、たどった順に経路を縦に並べます(1 行 1 経路、最大 3 行)。それ以上は「ほか n 件」にまとめて開閉します。
- 決まる前の段は破線の枠(`route-pending`)と「見極め中」の文言で場所だけ示します。
- 経路が分からない回答(古い履歴など)では、経路表示ごと出しません。空のチップや「不明」は表示しません。
- 640px 未満では、チップを折り返して 2 行まで許し、「選んだ理由」はアイコンだけにします(`aria-label` 付き)。

### 9.14 確認カード(問い返し)

対象のシステムや環境を決めきれないときに、推測で答える代わりに出します。

```
┃ どのシステムについての質問ですか?
┃ 「夜間バッチ」は system1 と system3 の両方にあります。
┃ [ system1 ] [ system3 ] [ どちらも調べる ]
```

- カード(`clarify-card`): 地 `--panel`、枠 1px `--border`、左に 3px の `--wine-600`、角丸 `--radius-md`、`--shadow-1`、内側 16px 20px。
- 1 行目に問い(`--text-body`・600)、2 行目に迷った理由(`--text-ui`・`--fg-secondary`)。
- 選択肢はピル形のボタン(`clarify-option`、高さ 32px)を横に並べ、ホバーで地 `--wine-50`・枠 `--wine-300`。最大 4 つまでにし、最後に「どちらも調べる」など範囲を広げる選択肢を置いてよい。
- 選択肢を押したら、カードを読み取り専用にして選ばれた選択肢に ✓ を付け、その文言を自分の質問として送ります。入力欄に自由に書いて答えることもできます。
- 主ボタン(`primary`)は使いません。どの選択肢も同じ重さで見せます。

### 9.15 統計(主な数値・グラフ)

- 主な数値(`stats-kpi`): 地 `--panel`、枠 1px `--border`、角丸 `--radius-md`。ラベル `--text-sm`・`--fg-secondary`、数値 `--text-2xl`・600・等幅数字、補足 `--text-xs`・`--muted`。幅 160px 以上で 1 行に並べ、狭いときは折り返します。
- グラフ(`stats-chart`): SVG で描き、幅に合わせて縮みます。上に見出し(`--text-sm`・600)、2 系列のときは凡例。ポインタを重ねた日・キーボード(←/→・Home/End)で選んだ日に、点線の補助線と吹き出し(地 `--panel`、枠 `--border`、`--shadow-2`、`--text-xs`)を出します。右端の 3 割では吹き出しを左側に出します。
- 各グラフの下に「表で見る」(`<details>`)を置き、同じ値を表で示します。

---

## 10. 文言

- です・ます調で、短く書きます。感嘆符は使いません。
- ボタンは動詞で終えます(「保存」「追加」「コピー」「削除」)。
- エラーは「何が起きたか」と「どうすればよいか」を 1〜2 文で書きます(例: 「ファイルが見つかりません。左の一覧から選び直してください。」)。
- 削除の確認では、消えるものを具体的に書きます(例: 「alice を削除しますか? 会話履歴とファイルも削除されます。」)。
- 選んだ理由は、問いのどの言葉から何を選んだかを 1〜2 文で書きます(例: 「『本番』『夜間バッチ』という言葉から、system1 の本番環境の運用手順を選びました。」)。「AI が判断しました」のような中身のない言い方はしません。
- 問い返しは、何を決めたいかを先に、迷った理由を後に書きます(例: 「どのシステムについての質問ですか? 『夜間バッチ』は system1 と system3 の両方にあります。」)。
- ナレッジが見つからなかったときは、どこを探したかを書き、別の探し方を提案します(例: 「system2 の手順書には見つかりませんでした。対象のシステムが違う場合は、システム名を添えて質問してください。」)。
- システム名は管理画面の「案内できるシステム」、エージェント名は SKILL 名をそのまま使い、画面ごとに言い換えません。

---

## 11. トークン一覧(`styles.css` の `:root`)

既存の変数名(`--bg` `--panel` `--sidebar` `--border` `--fg` `--muted` `--primary` `--primary-hover` `--danger` `--user-bubble` `--radius`)は残し、新しい値を割り当てます。

```css
:root {
  /* ブランド */
  --wine-950: #2A0912; --wine-900: #3F0F1D; --wine-800: #5C1529; --wine-700: #731B34; --wine-600: #8C2341;
  --wine-500: #A6344F; --wine-400: #C05A72; --wine-300: #D98FA0; --wine-200: #ECC4CE; --wine-100: #F6E3E8; --wine-50: #FBF2F4;

  /* 役割(既存の名前を維持) */
  --primary: var(--wine-600);
  --primary-hover: var(--wine-800);
  --primary-active: var(--wine-900);
  --link: var(--wine-700);
  --focus-ring: var(--wine-600);
  --user-bubble: var(--wine-50);
  --user-bubble-border: var(--wine-200);
  --selected-bg: var(--wine-100);

  /* ニュートラル */
  --bg: #FAF8F6; --panel: #FFFFFF; --sidebar: #F3EFEC; --surface-hover: #EEE8E4; --surface-sunken: #F3EFEC;
  --border: #E6E0DC; --border-strong: #D3CBC6;
  --fg: #26201E; --fg-secondary: #5E5551; --muted: #6B625E; --placeholder: #958C87;

  /* 意味の色 */
  --success: #22704F; --success-bg: #ECF6F0; --success-border: #BFE0CD;
  --warning: #8A5A00; --warning-bg: #FFF6E0; --warning-border: #F2D58A;
  --danger: #B3261E;  --danger-bg: #FDEDEB;  --danger-border: #F3C2BC;
  --info: #285A8C;    --info-bg: #EDF3FA;    --info-border: #C3D6EC;

  /* コード */
  --code-bg: #2B2523; --code-fg: #F3EDEA; --code-comment: #A39892; --code-accent: #E59AAE;
  --code-string: #B8D8A0; --code-number: #F0C27E; --code-title: #9EC8EE; --code-type: #DDB892; --code-attr: #C9B6F2;
  --code-inline-bg: #F3EFEC; --code-inline-fg: #5C1529;

  /* 書体 */
  --font-sans: "Segoe UI Variable Text", "Segoe UI", "Hiragino Sans", "Hiragino Kaku Gothic ProN",
               "Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif;
  --font-mono: "Cascadia Code", "SFMono-Regular", Consolas, "BIZ UDGothic", "Noto Sans Mono CJK JP", monospace;
  --text-xs: 12px; --text-sm: 13px; --text-ui: 14px; --text-body: 16px;
  --text-lg: 18px; --text-xl: 20px; --text-2xl: 24px; --text-3xl: 28px;

  /* 余白・角丸・影・動き */
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 20px;
  --space-6: 24px; --space-8: 32px; --space-10: 40px; --space-12: 48px;
  --radius-sm: 4px; --radius-md: 8px; --radius-lg: 16px; --radius-pill: 24px; --radius-full: 999px;
  --radius: var(--radius-md);
  --shadow-1: 0 1px 2px rgba(38, 32, 30, 0.06);
  --shadow-2: 0 4px 14px rgba(38, 32, 30, 0.08);
  --shadow-3: 0 12px 32px rgba(38, 32, 30, 0.14);
  --ease: cubic-bezier(0.2, 0, 0, 1); --duration-fast: 120ms; --duration-base: 200ms;

  /* 寸法 */
  --header-height: 48px; --sidebar-width: 260px; --tree-width: 280px;
  --chat-column: 768px; --article-column: 860px; --admin-column: 1080px;
}
```

---

## 12. 状態の見せ方(まとめ)

| 状態 | 見せ方 | 対象 |
|---|---|---|
| ホバー | 背景を `surface-hover` にする(主ボタンは `primary-hover`) | ボタン、一覧の項目、表の行、タブ |
| 押下 | 背景を 1 段濃くする(`hairline` / `primary-active`) | ボタン |
| フォーカス | 2px の `focus-ring`(外側 2px 離す)。入力欄は枠の色 + 淡い輪 | すべての操作部品 |
| 選択中 | 背景 `selected`・文字 `on-selected`、一覧は左に 3px、タブは下に 2px の `primary` | セッション、ツリー、タブ、シート |
| 無効 | 不透明度 0.5、主ボタンは地を `primary-disabled` | ボタン、入力欄 |
| 読み込み中 | 300ms までは何もしない。以降はスケルトンかスピナー | ビューア、一覧 |
| 生成中 | 回答の位置に 3 点のインジケータと進捗文言。入力欄と送信は無効 | チャット |
| 順番待ち | 情報色のチップ「順番待ち」+ 進捗文言 | チャット |
| 見極め中 | 経路の未確定の段を破線の枠 +「見極め中」 | 経路表示 |
| 選択済み | 経路の目印と選んだエージェントのチップをワインレッド系に | 経路表示 |
| 確認待ち | 確認カードを表示し、選択肢か自由入力を待つ。送信は有効のまま | チャット |
| 成功 | 成功色の文言・チップ・バナー(4 秒で消してよい) | 保存、コピー |
| 警告 | 警告色のバナー(⚠ + 文言)。利用者が操作するまで残す | 遮断、期限切れ、表示できない画像 |
| エラー | エラー色のバナー(⚠ + 文言 + 対処)。入力欄は枠をエラー色に | 失敗、検証エラー |

## 13. ブランドの印

- 行き先を示す**道しるべ**を図にしたものです。`primary` で塗った角丸四角(角丸は一辺の約 22%)の中に、白い柱と、右を指す白い板・左を指す `wine-200` の板を重ねます。「問いに合う行き先を選んで指し示す」ことを表し、白い板が選んだ道です。
- 原本は `frontend/public/favicon.svg`(64 の格子)です。ヘッダの左端(24px)、ログイン画面のカードの上部(32px)、ブラウザのタブのアイコン(`favicon.svg`、`favicon.ico` は 16 / 32 / 48px)、iOS のホーム画面(`apple-touch-icon.png`、180px。端末が角を丸めるため角丸なし)で使います。
- 16px でも形が分かるよう、細部(文字・細い線・影)を加えません。
- 印とアプリ名の間は 8px。印だけを単独で使うときも、周囲に 8px 以上の余白を取ります。
- 印の色を変えたり、影・グラデーションを付けたりしません。

## 14. レスポンシブ

| 幅 | ヘッダ | サイドバー / ツリー | 内容 |
|---|---|---|---|
| 1024px 以上 | 画面切替を表示 | 常に表示(260 / 280px) | 会話 768px、記事 860px、管理 1080px を上限に中央寄せ |
| 640〜1023px | 画面切替を表示、左にサイドバーの開閉ボタン | 折りたたみ。開くと内容の上に重ねる(`shadow-3`、背景に `scrim`) | 左右の余白 20px |
| 640px 未満 | 画面切替はメニューにまとめる | 同上(幅は画面の 85%) | 左右の余白 12px、自分の質問の吹き出しは最大 90%、管理のフォームは 1 列 |

- Excel の表は幅を縮めず、表の領域を横にスクロールさせます(ファイルの列幅を保つため)。
- コンポーザは画面下端に固定し、ソフトウェアキーボードが出ても隠れないようにします。

## 15. 変更の手順

1. 値を変えるときは、まず冒頭の YAML を直し、理由が必要なら本文にも書きます。
2. 11 章の CSS(`frontend/src/styles.css` の `:root`)に同じ値を書き写します。
3. 色を変えた場合は、本文 4.5:1・大きな文字とアイコン 3:1 のコントラストを計算で確かめます。
4. 主要な画面(ログイン、チャット、ナレッジ、Excel 表示、管理)をスクリーンショットで確認します。

## 16. やること・やらないこと

| やること | やらないこと |
|---|---|
| 色・余白・角丸はトークンで指定する | コンポーネントに色コードや任意の px を直書きする |
| ワインレッドは主操作・選択中・自分・たどる先の印に限る | ヘッダやサイドバーをワインレッドで塗る |
| 回答の上に、選んだシステム・環境・エージェントを示す | どこを調べた答えか分からないまま回答だけを見せる |
| 決めきれないときは選択肢で問い返す | 推測で 1 つに決めて、断定的に答える |
| 選ばれたものだけを目立たせる | 選ばれなかった候補を並べて画面を騒がしくする |
| 回答は吹き出しなしの読み物として見せる | 回答を色付きの吹き出しに閉じ込める |
| パス・モデル名・コードは等幅で示す | 本文を等幅にする |
| 状態はアイコンと文言でも伝える | 色の違いだけでエラーや選択を示す |
| フォーカスリングを常に見せる | `outline: none` で消す |
| Excel はファイルの書式をそのまま再現する | Excel の表に本デザインの色を被せる |
