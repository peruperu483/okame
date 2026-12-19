// 飲み放題のプランと延長（お店のメニュー 2026-12-20 のとおり）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANS, planOf, kindLabel, closeAt, planExtension, nomiMinutes, timeState, extraLabel, total, markDeleted } from '../v2/js/calc.js';

const S = { nomiPrice: 3000, nomiMinutes: 120, lastOrderMinutes: 30 };
const at = s => new Date(s);
const visit = (unit, extra = {}) => ({ bizDate: '2026-12-20', kind: '飲み放題', people: 3, unitPrice: unit, base: unit * 3, inAt: '2026-12-20T20:00:00+09:00', status: '店内', extras: [], ...extra });

test('料金はメニューのとおり：お香芽プラン 3,000円・延長2,000円（1時間以内1,000円）、ベーシック 4,000円・延長3,000円（1時間以内1,500円）', () => {
  assert.deepEqual(PLANS.map(p => [p.name, p.price, p.ext, p.extHour]), [['ベーシックプラン', 4000, 3000, 1500], ['お香芽プラン', 3000, 2000, 1000]]);
  assert.equal(planExtension(visit(3000), S, 'close', 3).amount, 6000);
  assert.equal(planExtension(visit(4000), S, 'close', 3).amount, 9000);
  assert.equal(planExtension(visit(3000), S, 'hour', 1).amount, 1000);
  assert.equal(planExtension(visit(4000), S, 'hour', 2).amount, 3000);
  const na = planExtension(visit(4000, { extras: [{ id: 'n', type: 'ノンアル', count: 1, amount: -1000 }] }), S, 'close', 3);
  assert.equal(na.amount, 9000, 'ノンアルの人も、ベーシックの延長と同じ');
  assert.equal(extraLabel(na), '延長（閉店まで） ×3人');
});

test('ほかの金額・前からの卓（常連・プランの記録なし）', () => {
  assert.equal(planOf(visit(5000), S).id, 'basic');
  assert.equal(planOf(visit(2500), S).id, 'okame');
  assert.equal(planOf({ kind: '飲み放題', people: 2, base: 6000 }, S).id, 'okame');
  assert.equal(planOf({ kind: '常連', people: 2, unitPrice: 3500, base: 7000 }, S).id, 'okame');
  assert.equal(kindLabel(visit(4000), S), 'ベーシック');
  assert.equal(kindLabel(visit(3000), S), 'お香芽プラン');
  assert.equal(kindLabel(visit(5000), S), '飲み放題');
  assert.equal(kindLabel({ kind: 'イベント' }, S), 'イベント');
});

test('閉店までの延長は25時まで。何人かずつ分けて押しても、25時を越えて延びない。消せば元に戻る', () => {
  assert.equal(closeAt('2026-12-20'), '2026-12-21T01:00:00+09:00');
  assert.equal(closeAt('2026-12-31'), '2027-01-01T01:00:00+09:00');
  const now = at('2026-12-20T21:50:00+09:00');
  let v = visit(3000);
  const a = { id: 'a', ...planExtension(v, S, 'close', 2, { now }) };
  assert.equal(a.until, '2026-12-21T01:00:00+09:00');
  assert.equal(a.minutes, 180, '前の版の端末でも同じ時刻になる');
  v = { ...v, extras: [a] };
  assert.equal(nomiMinutes(v, S), 300);
  v = { ...v, extras: [a, { id: 'b', ...planExtension(v, S, 'close', 1, { now }) }] };
  assert.equal(nomiMinutes(v, S), 300);
  assert.equal(total(v), 9000 + 6000);
  assert.equal(nomiMinutes({ ...v, extras: markDeleted(v.extras, 'a') }, S), 300, '片方だけ消しても25時まで');
  assert.equal(nomiMinutes({ ...v, extras: markDeleted(markDeleted(v.extras, 'a'), 'b') }, S), 120);
  assert.equal(timeState(v, S, at('2026-12-21T00:40:00+09:00')).left, 20);
});

test('1時間以内の延長：1時間だけ延びて、25時で止まる', () => {
  const until = (inAt, now) => planExtension(visit(3000, { inAt }), S, 'hour', 1, { now: at(now) }).until;
  assert.equal(until('2026-12-20T22:10:00+09:00', '2026-12-21T00:10:00+09:00'), '2026-12-21T01:00:00+09:00');
  assert.equal(until('2026-12-20T20:00:00+09:00', '2026-12-20T21:50:00+09:00'), '2026-12-20T23:00:00+09:00', '早く押したら、今の終わりから1時間');
  assert.equal(until('2026-12-20T20:00:00+09:00', '2026-12-20T22:20:00+09:00'), '2026-12-20T23:20:00+09:00', '時間を過ぎていたら、押した時刻から1時間');
  assert.equal(until('2026-12-20T23:30:00+09:00', '2026-12-21T00:30:00+09:00'), '2026-12-21T01:30:00+09:00', '入店の2時間が25時を過ぎるときは、縮めない');
});

test('前の版の延長（分で足す）と一緒でも数えられる', () => {
  const v = visit(3000, { extras: [{ id: 'a', type: '延長', minutes: 120, amount: 2000 }] });
  assert.equal(nomiMinutes(v, S), 240);
  assert.equal(nomiMinutes({ ...v, extras: [...v.extras, { id: 'b', ...planExtension(v, S, 'close', 1) }] }, S), 300);
});
