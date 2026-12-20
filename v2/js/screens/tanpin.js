// 単品メニュー（卓の追加から開く）：写真つきのカード → 確かめる（杯数）→ 卓に足す
// 画面いっぱいに重ねて出す。卓の描き直しとは別の場所なので、途中で一番上に戻らない
import { h, put, yen } from '../util.js';
import { QTY_MAX } from '../calc.js';
import { openSheet, stepper } from '../ui.js';
import { swipeUpToClose } from '../swipe.js';
import { loadMenu, pullMenu, menuPhoto } from '../menu.js';

// 狭い画面で折り返すなら「・」のあとか「ウイスキー」の前で
const tabLabel = s => s.replace(/・/g, '・|').replace('ウイスキー', '|ウイスキー').split('|').filter(Boolean).flatMap((t, i) => (i ? [h('wbr'), t] : [t]));

// 長い品名は、言葉の途中（「マー／ク」など）でなく、区切りのよいところで折り返す。ほかの品は空白で折り返す
// （正規表現の後読み「?<=」は、古いiPadのSafariで画面ごと動かなくなるので使わない）
const nameParts = s => s.replace(/(メーカーズ)(マーク)/, '$1|$2').replace(/(グレン)(フィディック|リベット)/, '$1|$2').split('|').flatMap((t, i) => (i ? [h('wbr'), t] : [t]));

/**
 * @param {{tableName: string, onAdd: (item: object, count: number) => Promise<void>, onClose?: () => void}} o
 * @returns {() => void} 閉じる
 */
export function openTanpin(app, { tableName, onAdd, onClose }) {
  const tabs = h('div', { class: 'tp-tabs', role: 'group', 'aria-label': '分類' });
  const list = h('div', { class: 'tp-list' }, h('div', { class: 'empty' }, '読み込んでいます…'));
  const scroll = h('div', { class: 'tp-scroll' }, list);
  const legend = h('div', { class: 'tp-legend', 'aria-hidden': 'true' }); // 横向きは見出しを出さないので、分類は色の点で見分ける
  const root = h('div', { class: 'tp', role: 'dialog', 'aria-modal': 'true', 'aria-label': '単品メニュー' },
    h('header', { class: 'tp-head' },
      h('img', { class: 'tp-logo', src: './menu/images/logo_okame_white.png', alt: 'お香芽' }),
      h('div', { class: 'tp-title' }, h('span', { class: 'tp-script', 'aria-hidden': 'true' }, 'A la carte'), h('h2', {}, '単品メニュー')),
      h('span', { class: 'grow' }), legend,
      h('span', { class: 'tp-table' }, tableName),
      h('button', { class: 'btn tp-close', onclick: () => close() }, '× 閉じる')),
    tabs, scroll);
  let closed = false, closeConfirm = null, shown = '', spyOff = 0;

  function close() {
    if (closed) return;
    closed = true;
    off();
    closeConfirm?.();
    root.remove();
    onClose?.();
  }

  function setTab(id) {
    tabs.querySelectorAll('button').forEach(b => {
      const on = b.dataset.id === id;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  function jump(id) {
    const sec = list.querySelector(`[data-cat="${CSS.escape(id)}"]`);
    if (!sec) return;
    spyOff = Date.now() + 700; // 動いているあいだは、押した分類のまま
    setTab(id);
    scroll.scrollTo({ top: sec.offsetTop, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function spy() {
    if (Date.now() < spyOff) return;
    const secs = [...list.querySelectorAll('[data-cat]')];
    const end = scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 4;
    const cur = end ? secs[secs.length - 1] : secs.filter(s => s.offsetTop <= scroll.scrollTop + 80).pop() || secs[0];
    if (cur) setTab(cur.dataset.cat);
  }
  scroll.addEventListener('scroll', spy, { passive: true });
  // 空いているところを押したら閉じる。カードのすぐそば（すきま）は、押しまちがいなので何もしない
  scroll.addEventListener('click', e => {
    if (e.target.closest('button')) return;
    const near = [...list.querySelectorAll('.tp-card')].some(c => {
      const r = c.getBoundingClientRect();
      return e.clientX > r.left - 16 && e.clientX < r.right + 16 && e.clientY > r.top - 16 && e.clientY < r.bottom + 16;
    });
    if (!near) close();
  });

  function paint(cats) {
    const top = scroll.scrollTop;
    const use = cats.filter(c => c.items.length);
    put(tabs, use.map(c => h('button', { class: 'tp-tab', 'data-id': c.id, onclick: () => jump(c.id) }, tabLabel(c.label))));
    put(legend, use.map((c, i) => h('span', { class: 'tp-k' + i % 3 }, h('i', { class: 'tp-dot' }), c.label.replace(/ウイスキー$/, '') || c.label)));
    put(list, use.length ? use.map((c, i) => h('section', { class: 'tp-sec tp-k' + i % 3, 'data-cat': c.id, style: `--rows:${Math.ceil(c.items.length / 4)}` },
      h('div', { class: 'tp-cat' }, h('h3', {}, c.label), h('span', { class: 'tp-en', lang: 'en' }, c.label_en || '')),
      h('div', { class: 'tp-grid' }, c.items.map(card)))) : h('div', { class: 'empty' }, '品がありません。店長が「その他 → 単品メニュー」で足せます。'));
    scroll.scrollTop = top;
    spy();
  }
  const card = it => h('button', { class: 'tp-card', 'data-id': it.id, onclick: () => ask(it) },
    menuPhoto(it),
    h('span', { class: 'tp-txt' },
      h('span', { class: 'tp-name' }, nameParts(it.name)),
      it.nameEn ? h('span', { class: 'tp-sub', lang: 'en' }, it.nameEn) : null,
      h('span', { class: 'tp-price num' }, yen(it.price))),
    h('i', { class: 'tp-dot', 'aria-hidden': 'true' }));

  /** こちらを追加しますか？：杯数（はじめは1）と合計 */
  function ask(it) {
    if (closeConfirm) return; // 続けて2回押しても1つだけ出す
    let k = 1, busy = false;
    const sum = h('b', { class: 'num tp-sum' }, yen(it.price));
    closeConfirm = openSheet(shut => [
      h('div', { class: 'tp-ask' },
        menuPhoto(it, 'big'),
        h('div', { class: 'tp-ask-main' },
          h('h2', {}, 'こちらを追加しますか？'),
          h('div', { class: 'tp-ask-name' }, it.name),
          it.nameEn ? h('div', { class: 'tp-sub', lang: 'en' }, it.nameEn) : null,
          h('div', { class: 'tp-price num' }, yen(it.price)),
          h('div', { class: 'tp-qty' }, h('span', { class: 'lab' }, '数'),
            stepper(1, { min: 1, max: QTY_MAX, onChange: v => { k = v; sum.textContent = yen(it.price * k); } })),
          h('div', { class: 'tp-total' }, h('span', {}, '合計'), sum))),
      h('div', { class: 'btn-row tp-btns' },
        h('button', { class: 'btn', onclick: shut }, 'やめる'),
        h('button', {
          class: 'btn btn-primary', onclick: async () => {
            if (busy) return; // 続けて2回押しても1回だけ
            busy = true;
            const count = k;
            close(); // 確かめるパネルも一緒に閉じて、卓に戻る
            await onAdd(it, count);
          }
        }, '追加する'))
    ], { onClose: () => { closeConfirm = null; } });
  }

  async function load() {
    try {
      const cats = await loadMenu(app);
      const key = JSON.stringify(cats);
      if (closed || key === shown) return; // 変わっていなければ描き直さない
      shown = key;
      paint(cats);
    } catch {
      if (!closed && !shown) put(list, h('div', { class: 'empty' }, 'メニューを読めませんでした。', h('button', { class: 'btn', onclick: load }, 'もう一度')));
    }
  }
  const off = app.sync.onChange(t => { if (t === 'menu') load(); });
  document.body.append(root);
  swipeUpToClose(root, root, close, { grip: '.tp-head' });
  load();
  pullMenu(app).catch(() => {});
  return close;
}
