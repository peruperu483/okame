// お会計票：お客さんに見せる画面（卓の「会計」から開く）：明細と合計だけを、画面いっぱいに出す
// 見るだけ。閉じるのは「戻る」か、上に払う（お客さんがさわって閉じないよう、空いているところを押しても閉じない）。卓の名前（覚え書きのことがある）・ほかの組・今日の売上は出さない
import { h, put, yen } from '../util.js';
import { swipeUpToClose } from '../swipe.js';
import { billLines, total, paidTotal, remaining } from '../calc.js';

/**
 * @param {{onClose?: () => void}} o
 * @returns {{paint: (v: object) => void, close: () => void}} 卓が変わったら paint で描き直す
 */
export function openBill(app, { onClose } = {}) {
  const left = h('div', { class: 'bl-left' }), right = h('div', { class: 'bl-right' });
  const root = h('div', { class: 'bl', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'お会計' },
    h('div', { class: 'bl-sheet' },
      h('div', { class: 'bl-head' }, h('span', { class: 'logo' }), h('span', { class: 'bl-people' }), h('span', { class: 'grow' }),
        h('button', { class: 'btn bl-close', onclick: () => close() }, '戻る')),
      h('div', { class: 'bl-body' }, left, right)));
  const line = l => h('div', { class: 'bl-line' },
    h('span', { class: 'bl-name' }, l.name),
    h('span', { class: 'bl-qty num' }, l.count ? `${yen(l.unit)} × ${l.count}${l.suffix}` : ''),
    h('b', { class: 'num' }, yen(l.amount)));
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    root.remove();
    onClose?.();
  }
  function paint(v) {
    const tot = total(v), paid = paidTotal(v), rem = remaining(v);
    root.querySelector('.bl-people').textContent = `${v.people}名様`;
    put(left, billLines(v, app.settings || {}).map(line));
    put(right,
      h('div', { class: 'en', 'aria-hidden': 'true' }, 'Total'),
      h('div', { class: 'bl-ttl' }, 'お会計'),
      h('div', { class: 'bl-total num' + (paid ? ' mid' : '') }, yen(tot)),
      paid ? h('div', { class: 'bl-paid num' }, h('span', {}, `お支払い済み ${yen(paid)}`), h('b', {}, `残り ${yen(rem)}`)) : null);
  }
  document.body.append(root);
  swipeUpToClose(root, root, close, { grip: '.bl-head' });
  return { paint, close };
}
