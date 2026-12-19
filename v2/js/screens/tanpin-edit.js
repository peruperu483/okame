// 単品メニューの品を直す（その他の中・店長だけ）：足す・消す・値段・名前・並べ替え・写真
// - 直した品だけ、表 menu に1行ずつ残す（はじめの品は menu/menu.json のまま）。消した品は「戻す」で戻せる
// - 卓に足したあとの記録は変わらない（足したときの名前と値段のまま）
import { h, put, toast, uuid, yen } from '../util.js';
import { ST_DEL } from '../calc.js';
import { openSheet } from '../ui.js';
import { subHead } from './common.js';
import { loadMenu, pullMenu, canEditMenu, menuPhoto } from '../menu.js';

const ST_ON = '有効';
const IMG_MAX = 30000; // スプシの1つの欄に入る文字は5万まで。余裕を持たせる

export function renderTanpinEdit(root, app) {
  const headBox = h('div');
  const body = h('div', { class: 'col-gap' });
  root.append(h('section', { class: 'page' }, headBox, body));
  let cats = [], busy = false;

  /** 保存の前に店長か確かめる（写真を選ぶあいだに店長モードが終わることがある） */
  async function asMgr(fn) {
    const was = app.auth.isMgr();
    if (!(await app.requireMgr('単品メニューは店長だけが直せます。店長の暗証番号を押してください。'))) return false;
    await fn();
    if (!was) window.dispatchEvent(new HashChangeEvent('hashchange')); // 後ろが暗証番号の画面になっているので、開き直す
    return true;
  }
  /** 品を1つ保存する。はじめの品を初めて直すときは、行に全部の項目を入れる（直していない英字名などが、空で上書きされないように） */
  async function saveItem(it, patch, log) {
    const { category, name, nameEn, price, order, status, image } = it;
    const has = await app.store.getRow('menu', it.id);
    await app.sync.save('menu', it.id, has ? patch : { category, name, nameEn, price, order, status, image: image || '', ...patch }, log ? { log: { reason: '', ...log } } : {});
  }
  const brief = it => ({ name: it.name, price: it.price });

  function paint() {
    const can = canEditMenu(app);
    put(headBox, subHead('単品メニュー', null, can ? h('button', { class: 'btn btn-primary', onclick: () => edit(null) }, '＋ 品を足す') : null));
    if (!can) return put(body, h('div', { class: 'note' }, 'ここで品を直すには、GASを 0.24.0 に貼り替えてください。卓の追加の「単品メニュー」は、今のままでも使えます。'));
    put(body,
      h('p', { class: 'help' }, '卓の「追加 → 単品メニュー」に出る品です。押すと直せます。値段を変えても、もう卓に足した分は変わりません。'),
      cats.map(c => h('section', { class: 'dcard' },
        h('h2', {}, c.label),
        h('div', { class: 'rows' }, c.items.length ? c.items.map((it, i) => row(c, it, i)) : h('div', { class: 'small muted2' }, '品がありません。')),
        c.removed.length ? h('details', { class: 'te-removed' }, h('summary', {}, `消した品（${c.removed.length}）`),
          c.removed.map(it => h('div', { class: 'te-row' }, h('span', { class: 'te-gone' }, `${it.name}　${yen(it.price)}`),
            h('button', { class: 'btn btn-sm', onclick: () => restore(it) }, '戻す')))) : null)));
  }
  const row = (c, it, i) => h('div', { class: 'te-row' },
    h('button', { class: 'te-main', onclick: () => edit(it), 'aria-label': `${it.name}を直す` },
      menuPhoto(it, 'small'),
      h('span', { class: 'te-txt' }, h('b', {}, it.name), h('span', { class: 'small muted2' }, it.nameEn)),
      h('b', { class: 'num' }, yen(it.price))),
    h('button', { class: 'btn te-move', 'aria-label': `${it.name}を上へ`, disabled: i === 0, onclick: () => move(c, i, -1) }, '↑'),
    h('button', { class: 'btn te-move', 'aria-label': `${it.name}を下へ`, disabled: i === c.items.length - 1, onclick: () => move(c, i, 1) }, '↓'));

  const restore = it => asMgr(async () => {
    toast(`${it.name} を戻しました`);
    await saveItem(it, { status: ST_ON }, { type: '単品メニューを戻す', after: brief(it) });
  });

  /** 1つ上・下と入れ替える。順番は10ずつ振り直し、変わった品だけ保存する */
  async function move(c, i, d) {
    if (busy) return;
    busy = true; // 保存の途中で描き直さない（順番が半分だけ変わった画面を出さない）
    try {
      const order = c.items.slice();
      const it = order[i];
      [order[i], order[i + d]] = [order[i + d], order[i]];
      await asMgr(async () => {
        for (const [k, x] of order.entries()) {
          const to = (k + 1) * 10;
          if (Number(x.order) === to) continue;
          await saveItem(x, { order: to }, x === it ? { type: '単品メニューを並べ替える', before: { name: it.name, order: i + 1 }, after: { name: it.name, order: i + d + 1 } } : null);
        }
      });
    } finally {
      busy = false;
      load();
    }
  }

  /** 品を足す（it なし）・直す */
  function edit(it) {
    const d = it
      ? { name: it.name, nameEn: it.nameEn, price: String(it.price), category: it.category, image: it.image || '' }
      : { name: '', nameEn: '', price: '', category: cats[0]?.id, image: '' };
    const msg = h('p', { class: 'help err', role: 'alert' });

    // 写真：'' ははじめの写真（足した品なら写真なし）、'none' は写真なし、'data:' は選んだ写真
    const photo = h('div', { class: 'te-photo' });
    const first = it?.firstPhoto || '';
    const file = h('input', {
      type: 'file', accept: 'image/*', hidden: true, onchange: async e => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        msg.textContent = '';
        try { d.image = await shrink(f); paintPhoto(); } catch { msg.textContent = 'この写真は使えませんでした。ほかの写真を選んでください。'; }
      }
    });
    const setImg = v => { d.image = v; paintPhoto(); };
    const paintPhoto = () => put(photo,
      menuPhoto({ photo: d.image === 'none' ? '' : d.image || first }, 'mid'),
      h('div', { class: 'te-photo-btns' },
        h('button', { class: 'btn btn-sm', onclick: () => file.click() }, '写真を選ぶ'),
        d.image !== 'none' && (d.image || first) ? h('button', { class: 'btn btn-sm', onclick: () => setImg(first ? 'none' : '') }, '写真なしにする') : null,
        first && d.image ? h('button', { class: 'btn btn-sm', onclick: () => setImg('') }, 'はじめの写真に戻す') : null,
        h('span', { class: 'small muted2' }, '写真がないときは、グラスの絵が出ます。')),
      file);
    paintPhoto();

    const catBox = h('div', { class: 'te-cats' });
    const paintCats = () => put(catBox, cats.map(c => h('button', {
      class: 'btn pick' + (d.category === c.id ? ' on' : ''), 'aria-pressed': String(d.category === c.id), onclick: () => { d.category = c.id; paintCats(); }
    }, c.label)));
    paintCats();

    let saving = false;
    async function save(close) {
      const name = d.name.trim(), nameEn = d.nameEn.trim(), price = Number(d.price);
      if (!name) { msg.textContent = '品名を入れてください。'; return; }
      if (!/^\d+$/.test(String(d.price).trim()) || !(price > 0)) { msg.textContent = '値段を入れてください（1円以上）。'; return; }
      if (saving) return;
      saving = true;
      const mates = cats.find(c => c.id === d.category)?.items || [];
      const last = Math.max(0, ...mates.map(x => Number(x.order) || 0)) + 10; // 足した品・分類を変えた品は、その分類の最後
      const next = { name, nameEn, price, category: d.category, image: d.image };
      try {
        const ok = await asMgr(async () => {
          if (!it) {
            toast(`${name} を足しました`);
            return saveItem({ id: 'mn-' + uuid(), ...next, order: last, status: ST_ON }, {}, { type: '単品メニューを足す', after: { name, price } });
          }
          const cur = { name: it.name, nameEn: it.nameEn, price: it.price, category: it.category, image: it.image || '' };
          const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== cur[k]));
          if (!Object.keys(patch).length) return;
          const keys = Object.keys(patch);
          const photoNote = v => (v === 'none' ? 'なし' : v ? '差し替え' : 'はじめの写真'); // 履歴に写真そのものは入れない
          const note = o => Object.fromEntries(keys.map(k => [k, k === 'image' ? photoNote(o.image) : o[k]]));
          if (patch.category) patch.order = last;
          toast(`${name} を直しました`);
          await saveItem(it, patch, { type: '単品メニューを直す', before: { name: it.name, ...note(cur) }, after: { name, ...note(next) } });
        });
        if (ok) close();
      } finally { saving = false; }
    }

    openSheet(close => [
      h('h2', {}, it ? `${it.name} を直す` : '品を足す'),
      photo,
      h('div', { class: 'subform' },
        h('label', { class: 'lab', for: 'te-name' }, '品名'),
        h('input', { id: 'te-name', class: 'input', type: 'text', maxlength: 40, value: d.name, oninput: e => { d.name = e.target.value; } }),
        h('label', { class: 'lab', for: 'te-en' }, '英字名（空でもよい）'),
        h('input', { id: 'te-en', class: 'input', type: 'text', maxlength: 60, value: d.nameEn, oninput: e => { d.nameEn = e.target.value; } }),
        h('label', { class: 'lab', for: 'te-price' }, '値段（1杯・円）'),
        h('input', { id: 'te-price', class: 'input', type: 'number', inputmode: 'numeric', min: 1, step: 1, value: d.price, oninput: e => { d.price = e.target.value; } }),
        h('div', { class: 'lab' }, '分類'), catBox),
      msg,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: close }, 'やめる'),
        h('button', { class: 'btn btn-primary', onclick: () => save(close) }, it ? '保存する' : '足す')),
      it ? h('button', { class: 'btn btn-danger te-del', onclick: () => askDelete(it, close) }, 'この品を消す') : null
    ], { wide: true });
  }

  function askDelete(it, closeEdit) {
    openSheet(close => [
      h('h2', {}, `${it.name} を消しますか？`),
      h('p', { class: 'help' }, 'メニューに出なくなります。もう卓に足した分と、売上は変わりません。「消した品」から戻せます。'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: close }, 'やめる'),
        h('button', {
          class: 'btn btn-danger', onclick: async () => {
            close();
            const ok = await asMgr(async () => {
              toast(`${it.name} を消しました`);
              await saveItem(it, { status: ST_DEL }, { type: '単品メニューを消す', before: brief(it) });
            });
            if (ok) closeEdit();
          }
        }, '消す'))
    ]);
  }

  async function load() {
    try { cats = await loadMenu(app); paint(); }
    catch { put(body, h('div', { class: 'empty' }, 'メニューを読めませんでした。')); }
  }
  const off = app.sync.onChange(t => { if (t === 'menu' && !busy) load(); });
  load();
  pullMenu(app).catch(() => {});
  return off;
}

/** 写真を小さくして文字（JPEG）にする。透けているところは白 */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (let max = 400; max >= 120; max -= 40) {
      const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * r));
      c.height = Math.max(1, Math.round(img.naturalHeight * r));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const s = c.toDataURL('image/jpeg', 0.82);
      if (s.length <= IMG_MAX) return s;
    }
    throw new Error('too big');
  } finally { URL.revokeObjectURL(url); }
}
