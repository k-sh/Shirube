/**
 * テスト用: 描画済みフォームの全コントロールに入力イベントを発生させ、
 * テンプレートの双方向バインディング([(ngModel)])のハンドラを実行する。
 *
 * @param root - フォームを含む要素
 */
export function exerciseForm(root: HTMLElement): void {
  root.querySelectorAll('input').forEach((el) => {
    if (el.type === 'checkbox') {
      el.click();
      el.click();
    } else if (el.type === 'number') {
      el.value = '5';
      el.dispatchEvent(new Event('input'));
    } else if (el.type !== 'file') {
      el.value = el.value || 'x';
      el.dispatchEvent(new Event('input'));
    }
  });
  root.querySelectorAll('textarea').forEach((el) => {
    el.value = el.value || 'x';
    el.dispatchEvent(new Event('input'));
  });
  root.querySelectorAll('select').forEach((el) => {
    if (el.disabled) return;
    const original = el.value;
    el.value = el.options[el.options.length - 1].value;
    el.dispatchEvent(new Event('change'));
    el.value = original;
    el.dispatchEvent(new Event('change'));
  });
}
