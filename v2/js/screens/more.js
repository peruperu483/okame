// その他（店長だけ）：勤怠／仕入れ／固定費／設定
import { h } from '../util.js';
import { renderSettings } from './settings.js';
import { renderKintai } from './kintai.js';
import { renderShiire } from './shiire.js';
import { renderKotei } from './kotei.js';
import { renderTanpinEdit } from './tanpin-edit.js';

const ITEMS = [
  { id: 'kintai', title: '勤怠', render: renderKintai },
  { id: 'shiire', title: '仕入れ', render: renderShiire },
  { id: 'kotei', title: '固定費', render: renderKotei },
  { id: 'tanpin', title: '単品メニュー', render: renderTanpinEdit },
  { id: 'settings', title: '設定' }
];

export function renderMore(root, app, sub) {
  const item = ITEMS.find(x => x.id === sub);
  if (!item) {
    app.setTitle('その他');
    root.append(h('section', { class: 'page' },
      h('h1', { class: 'page-title' }, 'その他'),
      h('div', { class: 'more-grid' }, ITEMS.map(x =>
        h('button', { class: 'more-item', onclick: () => { location.hash = 'more/' + x.id; } },
          h('span', { class: 'more-title' }, x.title))))));
    return;
  }
  app.setTitle(item.title);
  if (item.render) return item.render(root, app);
  root.append(h('div', { class: 'subhead' },
    h('button', { class: 'btn btn-sm', onclick: () => { location.hash = 'more'; } }, '‹ その他')));
  return renderSettings(root, app);
}
