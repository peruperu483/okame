// 出てきたもの（広げた卓・パネル・単品メニュー・お会計票）を、上にスッと払って閉じる
import { toast } from './util.js';

const START = 8;     // これより動いたら、払っているとみなす
const FAR = 110;     // ここまで上げて離したら閉じる
const FLICK = 45;    // 素早く払ったときは、短くても閉じる
const SPEED = 0.3;   // 素早いとみなす速さ（px/ミリ秒）

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 離したときに閉じるか。up＝上に動いた長さ（px）、speed＝離す直前の上向きの速さ（px/ミリ秒） */
export function shouldClose(up, speed) {
  return up >= FAR || (up >= FLICK && speed >= SPEED);
}

/** スクロールできる欄の中か（その中の上向きの動きは、続きを見るためのスクロールなので、閉じない） */
function inScroller(target, root) {
  for (let el = target; el && el !== root.parentElement; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
  }
  return false;
}

/**
 * @param {HTMLElement} root 指を受けるところ（後ろの暗いところも含めてよい）
 * @param {HTMLElement} card 動かすもの
 * @param {() => void} close 閉じる（動き終わってから1回だけ呼ぶ）
 * @param {{grip?: string}} o grip：スクロールできるときも、つかんで払えるところ（見出しなど）
 */
export function swipeUpToClose(root, card, close, { grip = '' } = {}) {
  let s = null, leaving = false;
  const typed = new Set(); // 打ち込んだ欄。打ちかけの金額などを、うっかり払って消さないため
  root.addEventListener('input', e => { if (e.target.matches('input:not([type=checkbox]):not([type=radio]), textarea')) typed.add(e.target); });
  const halfway = () => [...typed].some(el => root.contains(el) && el.value !== '');

  function begin(target, x, y) {
    s = null;
    if (leaving || !(target instanceof Element) || target.closest('input, select, textarea')) return;
    if (!(grip && target.closest(grip)) && inScroller(target, root)) return;
    s = { x, y, dy: 0, on: false, pts: [[performance.now(), y]] };
  }
  /** @returns 払っている途中か（true なら、ブラウザのスクロールを止める） */
  function move(x, y) {
    if (!s) return false;
    const dx = x - s.x, dy = y - s.y;
    if (!s.on) {
      if (Math.abs(dx) > START && Math.abs(dx) >= Math.abs(dy) || dy > START) { s = null; return false; } // 横・下は関係ない
      if (dy > -START) return dy < 0 && -dy > Math.abs(dx);
      s.on = true;
      card.getAnimations?.().forEach(a => a.cancel()); // 開く動きの途中でも、指についてくるように
    }
    s.dy = Math.min(0, dy);
    const now = performance.now();
    s.pts = [...s.pts.filter(p => now - p[0] < 100), [now, y]];
    card.style.transform = `translateY(${s.dy}px)`;
    return true;
  }
  function end(cancelled) {
    const g = s;
    s = null;
    if (!g?.on) return;
    swallowClick(); // 払い終わりの指で、下のボタンを押さない
    const [t0, y0] = g.pts[0], [t1, y1] = g.pts[g.pts.length - 1];
    const speed = performance.now() - t1 > 80 ? 0 : (y0 - y1) / Math.max(1, t1 - t0); // 止めてから離したら、払っていない
    const go = !cancelled && shouldClose(-g.dy, speed);
    if (go && !halfway()) return leave(g.dy);
    if (go) toast('入力の途中です。閉じるときはボタンで閉じてください。');
    card.style.transform = '';
    if (!reduceMotion()) card.animate?.([{ transform: `translateY(${g.dy}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
  }
  function leave(dy) {
    leaving = true;
    root.style.pointerEvents = 'none';
    let done = false;
    const fin = () => { if (done) return; done = true; close(); };
    if (reduceMotion() || !card.animate) return fin();
    setTimeout(fin, 220); // 画面が裏に回って動きが止まっても、閉じる
    card.animate([{ transform: `translateY(${dy}px)`, opacity: 1 }, { transform: `translateY(${dy - 160}px)`, opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' }).onfinish = fin;
  }

  root.addEventListener('touchstart', e => {
    if (e.touches.length > 1) return end(true);
    begin(e.target, e.touches[0].clientX, e.touches[0].clientY);
    // 指で押したものが描き直しで消えても、動きが途切れないように、押したものから直接受け取る
    const t = e.target, mv = ev => { if (ev.touches.length === 1 && move(ev.touches[0].clientX, ev.touches[0].clientY) && ev.cancelable) ev.preventDefault(); };
    const off = ev => { if (ev.type === 'touchend' && ev.touches.length) return; t.removeEventListener('touchmove', mv); t.removeEventListener('touchend', off); t.removeEventListener('touchcancel', off); end(ev.type === 'touchcancel'); };
    if (!s) return;
    t.addEventListener('touchmove', mv, { passive: false });
    t.addEventListener('touchend', off);
    t.addEventListener('touchcancel', off);
  }, { passive: true });

  // パソコンのマウスでも同じように（押したまま上へ）
  root.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    begin(e.target, e.clientX, e.clientY);
    if (!s) return;
    const mv = ev => { if (move(ev.clientX, ev.clientY)) getSelection()?.removeAllRanges(); };
    const off = ev => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', off); window.removeEventListener('pointercancel', off); end(ev.type === 'pointercancel'); };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', off);
    window.addEventListener('pointercancel', off);
  });
  root.addEventListener('dragstart', e => e.preventDefault()); // 写真をつかんで動かさない
}

function swallowClick() {
  const stop = e => { e.stopPropagation(); e.preventDefault(); };
  window.addEventListener('click', stop, { capture: true });
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 60);
}
