// 単品メニュー（写真のメニューから卓に足す。品は店長が直せる）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadGas } from './gas-mock.mjs';
import { ORDER_MENU, menuExtra, menuSums, buildMenu, orderExtra, orderKind, extraLabel, qtyUnit, groupExtras, orderSums, markDeleted, total, QTY_MAX } from '../v2/js/calc.js';

const CODE = fileURLToPath(new URL('../gas/Code.gs', import.meta.url));
const V2 = new URL('../v2/', import.meta.url);
const base = JSON.parse(fs.readFileSync(new URL('menu/menu.json', V2), 'utf8'));
const yamazaki = { id: 'yamazaki', name: '山崎', price: 1600 };
function boot(now) {
  const env = loadGas(CODE);
  env.setNow(now);
  env.gas.setup();
  const out = env.logs.join('\n');
  const token = out.match(/共有トークン：(\w+)/)[1], pin = out.match(/初期の暗証番号：(\d+)/)[1];
  const call = (action, body = {}) => env.post({ token, deviceId: 'dev1', action, ...body });
  return { ...env, call, login: () => call('login', { pin }).mgrToken };
}

test('はじめの品：17品・3つの分類。写真のファイルがあり、Service Worker が端末に置く', () => {
  const cats = buildMenu(base, []);
  assert.equal(cats.length, 3);
  const items = cats.flatMap(c => c.items);
  assert.equal(items.length, 17);
  const sw = fs.readFileSync(new URL('sw.js', V2), 'utf8');
  items.forEach(it => {
    assert.ok(Number.isInteger(it.price) && it.price > 0, it.name);
    assert.ok(fs.existsSync(new URL(it.photo, V2)), it.photo);
    assert.ok(sw.includes(`'${it.photo.split('/').pop().replace('.png', '')}'`), `${it.photo} を sw.js の PHOTOS に入れる`);
  });
  for (const dir of ['js/', 'js/screens/', 'fonts/']) {
    fs.readdirSync(new URL(dir, V2)).filter(f => /\.(js|woff2)$/.test(f)).forEach(f => assert.ok(sw.includes(`'./${dir}${f}'`), `${dir}${f} を sw.js の FILES に入れる`));
  }
});

test('記録と明細：種類は「単品メニュー」、名前は品名。1杯ずつ残して、明細は「2杯」にまとまる', () => {
  const x = menuExtra(yamazaki);
  assert.deepEqual(x, { type: '追加', cat: ORDER_MENU, name: '山崎', menuId: 'yamazaki', amount: 1600 });
  assert.equal(orderKind(x), ORDER_MENU);
  assert.equal(extraLabel(x), '山崎');
  assert.equal(qtyUnit(x), '杯');
  assert.equal(qtyUnit(orderExtra('ビール', 800)), '杯'); // 飲み物は「杯」、食べ物・その他は「個」
  assert.equal(qtyUnit(orderExtra('その他飲食', 800)), '個');
  const other = orderExtra('その他', 1600, '山崎'); // 手で「その他」に同じ名前・同じ値段を入れた分とは混ぜない
  const v = { base: 0, extras: [{ id: 'a', ...x }, { id: 'b', ...x }, { id: 'c', ...other }, { id: 'd', ...menuExtra({ ...yamazaki, price: 1700 }) }] };
  assert.deepEqual(groupExtras(v).map(g => [extraLabel(g.x), g.unit, g.count, g.amount]), [['山崎', 1600, 2, 3200], ['山崎', 1600, 1, 1600], ['山崎', 1700, 1, 1700]]);
  assert.equal(total(v), 6500);
  assert.equal(total({ ...v, extras: markDeleted(v.extras, 'b') }), 4900);
  assert.equal(QTY_MAX, 15);
});

test('店長が直した分を重ねる：値段・名前・並び・消す・足す・写真', () => {
  const rows = [
    { id: 'yamazaki', category: 'japanese', name: '山崎', nameEn: 'YAMAZAKI', price: 1800, order: 25, status: '有効', image: 'none' },
    { id: 'hakushu', category: 'japanese', name: '白州', nameEn: 'HAKUSHU', price: 1600, order: 20, status: '削除', image: '' },
    { id: 'mn-1', category: 'gin', name: 'テストジン', nameEn: '', price: 900, order: 5, status: '有効', image: 'data:image/jpeg;base64,AAAA' },
    { id: 'mn-2', category: 'なくなった分類', name: 'テスト2', nameEn: '', price: 900, order: 99, status: '有効', image: 'https://example.com/x.png' }
  ];
  const cats = buildMenu(base, rows);
  const jp = cats[0], gin = cats[2];
  assert.equal(jp.items.some(i => i.id === 'hakushu'), false);
  assert.equal(jp.removed[0].id, 'hakushu');
  const y = jp.items.find(i => i.id === 'yamazaki');
  assert.equal(y.price, 1800);
  assert.equal(y.photo, '', '写真なし（グラスの絵）');
  assert.ok(y.firstPhoto, 'はじめの写真に戻せる');
  assert.ok(jp.items.indexOf(y) < jp.items.findIndex(i => i.order > 25));
  assert.equal(gin.items[0].name, 'テストジン');
  assert.equal(gin.items[0].photo, 'data:image/jpeg;base64,AAAA');
  assert.equal(gin.items.find(i => i.id === 'mn-2').photo, '', '外の画像は読まない');
  assert.equal(cats.flatMap(c => c.items).length, 17 - 1 + 2);
});

test('品ごとの杯数と売上：精算済みの組だけ。品名を直したら新しい名前でまとめる', () => {
  const v = (status, extras) => ({ status, extras });
  const vs = [
    v('退店', [{ id: '1', at: '2026-12-01T20:00:00+09:00', ...menuExtra({ ...yamazaki, name: '山崎NV' }) }, { id: '2', ...orderExtra('ビール', 800) }, { id: '3', ...menuExtra(yamazaki), del: true }]),
    v('退店', [{ id: '4', at: '2026-12-02T20:00:00+09:00', ...menuExtra(yamazaki) }, { id: '5', ...menuExtra({ id: 'sakurao', name: '桜尾', price: 900 }) }]),
    v('店内', [{ id: '6', ...menuExtra(yamazaki) }])
  ];
  assert.deepEqual(menuSums(vs), [{ id: 'yamazaki', name: '山崎', amount: 3200, count: 2 }, { id: 'sakurao', name: '桜尾', amount: 900, count: 1 }]);
  assert.deepEqual(orderSums(vs)[ORDER_MENU], { amount: 4100, count: 3 });
  assert.equal(orderSums(vs)['その他'].count, 0);
});

test('GAS：品は店長だけが直せて、バイトも読める。初期設定をしていなくても、最初の保存でタブができる', () => {
  const env = boot('2026-12-20T14:00:00+09:00');
  const sh = env.ss.getSheetByName('単品メニュー');
  assert.ok(sh, '初期設定でも作る');
  env.ss.deleteSheet(sh);
  assert.deepEqual(env.call('fetch', { table: 'menu' }).rows, [], 'タブがなくても読める（0件）');
  const row = { category: 'gin', name: 'テストジン', nameEn: 'TEST', price: 1000, order: 50, status: '有効', image: 'data:image/jpeg;base64,' + 'A'.repeat(30000), updatedAt: '2026-12-20T14:00:00+09:00' };
  const send = (opId, data, mgrToken) => env.call('sync', { mgrToken, ops: [{ opId, table: 'menu', id: 'mn-1', data }] }).results[0];
  assert.equal(send('a', row).code, 'forbidden', 'バイトは直せない');
  const mgrToken = env.login();
  assert.equal(send('b', row, mgrToken).ok, true);
  assert.ok(env.ss.getSheetByName('単品メニュー'));
  assert.equal(send('c', { price: 1200, updatedAt: '2026-12-20T14:01:00+09:00' }, mgrToken).ok, true);
  const got = env.call('fetch', { table: 'menu' }).rows;
  assert.equal(got.length, 1);
  assert.equal(got[0].price, 1200);
  assert.equal(got[0].name, 'テストジン');
  assert.equal(got[0].image.length, row.image.length);
});

test('GAS：月次に単品メニューの種類と、品ごとの杯数。2台で同時に足しても両方残り、品のIDも残る', () => {
  const env = boot('2026-12-20T23:00:00+09:00');
  const mgrToken = env.login();
  const send = (opId, id, data) => assert.equal(env.call('sync', { mgrToken, ops: [{ opId, table: 'visits', id, data }] }).results[0].ok, true);
  const visit = extra => ({ bizDate: '2026-12-20', no: 1, people: 2, kind: '単品', status: '店内', base: 0, pays: [], ...extra });
  send('a', 'v1', visit({ extras: [{ id: 'x1', ...menuExtra(yamazaki) }, { id: 'x2', ...menuExtra(yamazaki) }] }));
  send('b', 'v1', { extras: [{ id: 'x3', ...menuExtra({ id: 'sakurao', name: '桜尾', price: 900 }) }, { id: 'x4', ...orderExtra('ビール', 800) }], updatedAt: '2026-12-20T22:00:00+09:00' });
  const row = env.call('fetch', { table: 'visits', mgrToken }).rows[0];
  assert.equal(row.total, 4900);
  assert.equal(row.extras.find(x => x.id === 'x3').menuId, 'sakurao');
  send('c', 'v1', { extras: markDeleted(JSON.parse(JSON.stringify(row.extras)), 'x2') });
  send('d', 'v1', { status: '退店', pays: [{ id: 'p', method: '現金', amount: 3300 }] });
  send('e', 'v2', visit({ status: '退店', trial: true, extras: [{ id: 'y', ...menuExtra(yamazaki) }] }));
  const s = JSON.parse(JSON.stringify(env.call('monthly', { mgrToken, month: '2026-12' }).summary));
  assert.equal(s.sales, 3300, '売上は足した分だけ（二重に数えない）');
  assert.deepEqual(s.orders[ORDER_MENU], { amount: 2500, count: 2 });
  assert.deepEqual(s.orders['その他'], { amount: 0, count: 0 });
  assert.deepEqual(s.menu, [{ id: 'yamazaki', name: '山崎', amount: 1600, count: 1 }, { id: 'sakurao', name: '桜尾', amount: 900, count: 1 }]);
  env.call('buildMonthlySheet', { mgrToken });
  const vals = env.ss.getSheetByName('月次').getDataRange().getValues();
  const col = vals[0].indexOf('2026-12');
  assert.equal(Number(vals.find(r => r[0] === '　単品メニュー')[col]), 2500);
  assert.equal(Number(vals.find(r => r[0] === '卓の追加（種類ごと）')[col]), 3300);
});
