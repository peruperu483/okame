// 上に払って閉じる（js/swipe.js）：どこまで払ったら閉じるか
import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldClose } from '../v2/js/swipe.js';

test('ゆっくりでも、大きく上げて離したら閉じる', () => {
  assert.equal(shouldClose(110, 0), true);
  assert.equal(shouldClose(109, 0.1), false);
});
test('素早く払えば、短くても閉じる。指がぶれた程度では閉じない', () => {
  assert.equal(shouldClose(50, 1), true);
  assert.equal(shouldClose(20, 2), false);
  assert.equal(shouldClose(60, 0.2), false);
});
