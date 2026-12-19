// 単品メニューの品。はじめの品は menu/menu.json、店長が直した分は表 menu（GAS 0.24.0〜）。重ねるのは calc.js の buildMenu
import { h } from './util.js';
import { buildMenu } from './calc.js';
import { verGte } from './screens/cashout.js';

let base = null;
async function loadBase() {
  if (!base) base = await fetch('./menu/menu.json').then(r => { if (!r.ok) throw new Error('menu.json'); return r.json(); });
  return base;
}

/** 店長が品を直せるか（GASに表 menu がある版から） */
export const canEditMenu = app => verGte(app.serverVersion, '0.24.0');
/** いまの品（分類ごと）。端末にある記録から作るので、通信が切れていても出る */
export async function loadMenu(app) { return buildMenu(await loadBase(), await app.store.listRows('menu')); }
/** 店長が直した分を読み直す（変わったら sync.onChange('menu') が鳴る） */
export async function pullMenu(app) { if (canEditMenu(app)) await app.sync.pull('menu'); }

// 写真がない品：グラスの絵
const GLASS = '<svg viewBox="0 0 64 80" fill="none" stroke="#8A8A85" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M14.4 40h35.2L48 63.6a5 5 0 0 1-5 5H21a5 5 0 0 1-5-5z" fill="#E9C48A" stroke="none" opacity=".75"/><path d="M12 14h40l-4 50a5 5 0 0 1-5 4.6H21A5 5 0 0 1 16 64z"/><path d="M22 34l11-4 5 11-11 4zM35 45l9-3 4 9-9 3z" fill="#fff" stroke-width="1.6"/></svg>';
/** 品の写真。ない品・読めなかった写真は、グラスの絵 */
export function menuPhoto(item, cls = '') {
  const box = h('span', { class: 'tp-photo ' + cls });
  const glass = () => { box.classList.add('none'); box.innerHTML = GLASS; };
  if (!item.photo) glass();
  else box.append(h('img', { src: item.photo, alt: '', decoding: 'async', draggable: 'false', onerror: glass }));
  return box;
}
