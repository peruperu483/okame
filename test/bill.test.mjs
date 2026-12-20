// お会計票（お客さんに見せる明細）（calc.js の billLines）：合計は、いつも会計の合計と同じ
import test from 'node:test';
import assert from 'node:assert/strict';
import { billLines, total, extensionExtra, withNonAlc, orderExtra, menuExtra, otherUnitExtra, KIND_NOMI, KIND_REGULAR, KIND_TANPIN, KIND_EVENT } from '../v2/js/calc.js';

const S = { nomiPrice: 3000 };
let id = 0;
const ex = o => ({ id: 'x' + (++id), ...o });
const check = (v, want) => {
  const lines = billLines(v, S);
  assert.equal(lines.reduce((a, l) => a + l.amount, 0), total(v), '合計が同じ');
  assert.deepEqual(lines.map(l => [l.name, l.unit ?? null, l.count ?? null, l.suffix ?? null, l.amount]), want);
};

test('お香芽プラン：同じ延長・同じ注文は1行にまとめ、消したものは出さない', () => {
  const ext = c => ex(extensionExtra({ label: '延長（閉店まで）', price: 2000, minutes: 60 }, c));
  check({ kind: KIND_NOMI, people: 3, unitPrice: 3000, base: 9000, extras: [ext(1), ext(2), ex(menuExtra({ id: 'a', name: '山崎', price: 1600 })), ex(menuExtra({ id: 'a', name: '山崎', price: 1600 })),
    ex(orderExtra('その他飲食', 500)), ex({ ...orderExtra('ビール', 800), del: true })] },
  [['お香芽プラン', 3000, 3, '名', 9000], ['延長（閉店まで）', 2000, 3, '名', 6000], ['山崎', 1600, 2, '杯', 3200], ['その他飲食', 500, 1, '個', 500]]);
});

test('ベーシックとノンアル：引き算ではなく、人数ごとに分けて出す', () => {
  const v = k => ({ kind: KIND_NOMI, people: 4, unitPrice: 4000, base: 16000, extras: withNonAlc([], 4000, k, () => 'na', '') });
  check(v(1), [['ベーシックプラン', 4000, 3, '名', 12000], ['ノンアルコール', 3000, 1, '名', 3000]]);
  check(v(4), [['ノンアルコール', 3000, 4, '名', 12000]]);
  check({ ...v(1), people: 0, base: 0 }, [['ベーシックプラン', null, null, null, -1000]]); // ありえない組でも、合計はずれない
});

test('イベント：単価・違う単価・合計だけ。「常連」の言葉は出さない。単品は注文だけ', () => {
  check({ kind: KIND_EVENT, people: 12, basePeople: 10, unitPrice: 5000, base: 60000, extras: [ex(otherUnitExtra(5000, 3000, 2))] },
    [['イベント', 5000, 10, '名', 50000], ['イベント', 3000, 2, '名', 6000]]);
  check({ kind: KIND_EVENT, people: 10, base: 80000, extras: [] }, [['イベント', null, null, null, 80000]]);
  check({ kind: KIND_REGULAR, people: 2, unitPrice: 2000, base: 4000, extras: [] }, [['飲み放題', 2000, 2, '名', 4000]]);
  check({ kind: KIND_TANPIN, people: 2, base: 0, extras: [ex(orderExtra('その他', 1000, '花束'))] }, [['花束', 1000, 1, '個', 1000]]);
});

test('前の版の記録：人数×料金で説明できないときは、内訳なしの1行', () => {
  check({ kind: KIND_NOMI, people: 3, unitPrice: 3000, base: 8000, extras: [ex({ type: '延長', label: '延長2時間', amount: 6000 })] },
    [['お香芽プラン', null, null, null, 8000], ['延長2時間', null, null, null, 6000]]);
});
