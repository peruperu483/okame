// 飲み放題のプラン・ノンアル・同じ追加のまとめ（画面0.25.0）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  baseAmount, total, extrasTotal, addsTotal, unitLabel, nomiUnit, nonAlcCount, canNonAlc, withNonAlc, nomiAmount,
  groupExtras, orderExtra, orderSums, extraLabel, markDeleted, lateVisitPatch, NOMI_PLANS, NOMI_NONALC_PRICE, EXTRA_NONALC
} from '../v2/js/calc.js';

const S = { nomiPrice: 3000, nomiMinutes: 120, lastOrderMinutes: 30 };
let seq = 0;
const mkId = () => 'id' + (++seq);

test('プランのボタンは 4,000円（ベーシック）・3,000円（お香芽プラン）。ノンアルは3,000円', () => {
  assert.deepEqual(NOMI_PLANS, [4000, 3000]);
  assert.equal(NOMI_NONALC_PRICE, 3000);
});

test('飲み放題の基本の金額＝人数×プラン。プランがなければ設定の料金（前の版と同じ）', () => {
  assert.equal(baseAmount('飲み放題', 3, S), 9000);
  assert.equal(baseAmount('飲み放題', 3, S, 4000), 12000);
  assert.equal(baseAmount('飲み放題', 2, S, 3500), 7000);
});

test('前の版の飲み放題（プランの記録なし）は、基本の金額÷人数を料金として読む。明細は今までどおり出さない', () => {
  const old = { kind: '飲み放題', people: 3, base: 9000, extras: [] };
  assert.equal(nomiUnit(old, S), 3000);
  assert.equal(unitLabel(old, S), '');
  assert.equal(total(old), 9000);
});

test('ノンアル：上のプランの組だけ。6人のうち1人がノンアルなら 4,000×5＋3,000×1', () => {
  assert.equal(canNonAlc(3000), false);
  assert.equal(canNonAlc(4000), true);
  assert.equal(nomiAmount(6, 4000, 1), 23000);
  assert.equal(nomiAmount(6, 3000, 1), 18000); // 3,000円のプランでは引かない
  assert.equal(nomiAmount(2, 4000, 5), 6000); // 人数より多くは引かない
  const extras = withNonAlc([], 4000, 1, mkId, 't');
  assert.equal(extras.length, 1);
  assert.equal(extras[0].type, EXTRA_NONALC);
  assert.equal(extras[0].amount, -1000);
  const v = { kind: '飲み放題', people: 6, unitPrice: 4000, base: baseAmount('飲み放題', 6, S, 4000), extras };
  assert.equal(total(v), 23000); // GASの recomputeVisit_ と同じ「基本＋追加」
  assert.equal(nonAlcCount(v), 1);
  assert.equal(addsTotal(v), 0); // カードの「追加 ¥」にノンアルの差額は入れない
  assert.equal(extrasTotal(v), -1000);
  assert.equal(unitLabel(v, S), '¥4,000 × 5人 ＋ ノンアル ¥3,000 × 1人');
  assert.equal(extraLabel(extras[0]), 'ノンアル ×1人');
});

test('ノンアルの人数を直すと同じ記録を上書き。0人で消した印。プランを3,000円に戻すとなし', () => {
  const a = withNonAlc([{ id: 'x', type: '追加', cat: 'ビール', amount: 800 }], 4000, 1, mkId, 't');
  const id = a[1].id;
  const b = withNonAlc(a, 4000, 2, mkId, 't');
  assert.equal(b.length, 2);
  assert.equal(b[1].id, id);
  assert.equal(b[1].amount, -2000);
  const c = withNonAlc(b, 3000, 2, mkId, 't');
  assert.equal(c[1].del, true);
  assert.equal(nonAlcCount({ extras: c }), 0);
  const d = withNonAlc(b, 4000, 0, mkId, 't');
  assert.equal(d[1].del, true);
  assert.equal(withNonAlc([], 3000, 2, mkId, 't').length, 0);
  const e = withNonAlc(b, 5000, 2, mkId, 't'); // プランを変えたら差額も変わる
  assert.equal(e[1].amount, -4000);
});

test('4,000円のプランでノンアルなし：明細は「¥4,000 × 3人」', () => {
  const v = { kind: '飲み放題', people: 3, unitPrice: 4000, base: 12000, extras: [] };
  assert.equal(unitLabel(v, S), '¥4,000 × 3人');
  assert.equal(unitLabel({ ...v, unitPrice: 3000, base: 9000 }, S), ''); // いつもの3,000円は今までどおり出さない
  assert.equal(unitLabel({ ...v, extras: withNonAlc([], 4000, 3, mkId, 't') }, S), 'ノンアル ¥3,000 × 3人'); // 全員ノンアル
});

test('同じ追加は1行にまとめる（種類・名前・金額が同じ）。延長は1件ずつ。人数とノンアルは出さない', () => {
  const x = (id, kind, amount, name) => ({ id, ...orderExtra(kind, amount, name) });
  const v = {
    extras: [
      x('a', 'ビール', 800), x('b', '日本酒', 1000), x('c', 'ビール', 800), x('d', 'ビール', 600),
      { id: 'e', type: '延長', label: '延長1時間', unit: 1000, count: 2, amount: 2000 },
      x('f', 'その他', 500, '花束'), x('g', 'その他', 500), x('h', 'ビール', 800, '名前は無視'),
      { id: 'p', type: '人数', delta: 1, amount: 0 }, { id: 'n', type: 'ノンアル', count: 1, amount: -1000 },
      { ...x('z', 'ビール', 800), del: true }
    ]
  };
  const g = groupExtras(v);
  assert.deepEqual(g.map(r => [extraLabel(r.x), r.unit, r.count, r.amount]), [
    ['ビール', 800, 3, 2400], ['日本酒', 1000, 1, 1000], ['ビール', 600, 1, 600], ['延長1時間 ×2人', 2000, 1, 2000],
    ['花束', 500, 1, 500], ['その他', 500, 1, 500]
  ]);
  assert.deepEqual(g[0].items.map(i => i.id), ['a', 'c', 'h']);
  assert.equal(g[3].add, false);
  // 1つ減らす（後から足した分から消す）
  const v2 = { extras: markDeleted(v.extras, 'h') };
  assert.equal(groupExtras(v2)[0].count, 2);
});

test('月次の件数は今までどおり1杯ずつ（まとめても数は変わらない）', () => {
  const v = { status: '退店', extras: [orderExtra('ビール', 800), orderExtra('ビール', 800), orderExtra('ビール', 800), { type: 'ノンアル', count: 1, amount: -1000 }] };
  const s = orderSums([v]);
  assert.deepEqual(s['ビール'], { amount: 2400, count: 3 });
});

test('過ぎた日の直し：飲み放題はプランの料金を持つ（人数×料金＋追加と合うとき）', () => {
  const v = { kind: '飲み放題', people: 2, unitPrice: 4000, base: 8000, extras: [], pays: [{ id: 'p1', method: '現金', amount: 8000 }], bizDate: '2026-12-01' };
  const r = lateVisitPatch(v, { people: 3, unit: 4000, total: 12000, pays: [{ method: '現金', amount: 12000 }] }, S, mkId, 'now');
  assert.equal(r.ok, true);
  assert.equal(r.patch.unitPrice, 4000);
  assert.equal(r.patch.base, 12000);
  const r2 = lateVisitPatch(v, { people: 3, unit: 4000, total: 11000, pays: [{ method: '現金', amount: 11000 }] }, S, mkId, 'now');
  assert.equal(r2.patch.unitPrice, ''); // 合わなければ持たない
});

// ===== 本物のGAS（gas/Code.gs）をまねの上で動かして、GASを変えずに済むことを確かめる =====
import { fileURLToPath } from 'node:url';
import { loadGas } from './gas-mock.mjs';

const CODE = fileURLToPath(new URL('../gas/Code.gs', import.meta.url));
function boot(now = '2026-12-15T20:00:00+09:00') {
  const env = loadGas(CODE);
  env.setNow(now);
  env.gas.setup();
  const out = env.logs.join('\n');
  const token = out.match(/共有トークン：(\w+)/)[1];
  const call = (action, body = {}, dev = 'dev1') => env.post({ token, deviceId: dev, action, ...body });
  return { ...env, call };
}

test('GAS 0.23.0のまま：4,000円のプランとノンアルの記録が残り、合計＝4,000×5＋3,000×1。同じ追加を3個にしても1杯ずつ残る', () => {
  const env = boot();
  const extras = withNonAlc([], 4000, 1, () => 'na1', '2026-12-15T20:00:00+09:00');
  const v = { bizDate: '2026-12-15', kind: '飲み放題', status: '店内', people: 6, unitPrice: 4000, base: 24000, extras, pays: [], total: 23000, inAt: '2026-12-15T20:00:00+09:00', updatedAt: '2026-12-15T20:00:00+09:00' };
  env.call('sync', { ops: [{ opId: 'v', table: 'visits', id: 'g1', data: v }] });
  const beer = id => ({ id, ...orderExtra('ビール', 800), at: '2026-12-15T20:10:00+09:00' });
  const more = [...extras, beer('b1'), beer('b2'), beer('b3')];
  const r = env.call('sync', { ops: [{ opId: 'a', table: 'visits', id: 'g1', data: { extras: more, total: 25400, updatedAt: '2026-12-15T20:10:00+09:00' } }] });
  assert.equal(r.results[0].ok, true);
  const row = env.ss.getSheetByName('来客').dump()[0];
  assert.deepEqual([row['人数'], row['基本の金額'], row['合計'], row['1人の単価']], [6, 24000, 25400, 4000]);
  const saved = typeof row['追加'] === 'string' ? JSON.parse(row['追加']) : row['追加'];
  assert.equal(saved.filter(x => x.type === 'ノンアル').length, 1);
  assert.equal(saved.filter(x => x.type === '追加').length, 3);
  // 精算して退店 → 月次の件数は3杯、売上は合計どおり
  env.call('sync', { ops: [{ opId: 'p', table: 'visits', id: 'g1', data: { pays: [{ id: 'q1', method: '現金', amount: 25400 }], status: '退店', outAt: '2026-12-15T22:00:00+09:00', updatedAt: '2026-12-15T22:00:00+09:00' } }] });
  const row2 = env.ss.getSheetByName('来客').dump()[0];
  assert.deepEqual([row2['合計'], row2['現金']], [25400, 25400]);
});
