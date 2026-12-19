// 割り勘：残りを人数で割る（calc.js の splitShare）
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitShare } from '../v2/js/calc.js';

test('割り切れるときは、同じ金額', () => {
  assert.deepEqual(splitShare(16000, 4), { each: 4000, last: 4000 });
  assert.deepEqual(splitShare(10000, 8), { each: 1250, last: 1250 });
  assert.deepEqual(splitShare(5800, 1), { each: 5800, last: 5800 });
});

test('割り切れないときは100円単位で切り上げ、最後の人が少ない', () => {
  assert.deepEqual(splitShare(17800, 3), { each: 6000, last: 5800 });
  assert.deepEqual(splitShare(10000, 3), { each: 3400, last: 3200 });
});

test('100円単位だと最後の人の分がなくなるときは、10円・1円単位', () => {
  assert.deepEqual(splitShare(500, 7), { each: 80, last: 20 });
  assert.deepEqual(splitShare(10, 3), { each: 4, last: 2 });
});

test('どの金額・人数でも、足すと残りの金額になり、0円以下の人はいない', () => {
  for (let a = 100; a <= 60000; a += 700) {
    for (let c = 1; c <= 30; c++) {
      const s = splitShare(a, c);
      assert.equal(s.each * (c - 1) + s.last, a, `${a}円を${c}人`);
      assert.ok(s.each > 0 && s.last > 0);
      if (a >= 1000) assert.ok(s.last <= s.each); // ふつうの金額では、最後の人が少ない
      assert.ok(Number.isInteger(s.each));
    }
  }
  assert.deepEqual(splitShare(0, 3), { each: 0, last: 0 });
});
