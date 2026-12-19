// 店内：左に入店、右に店内の組（通常／イベントの2ページ）。
// カードをタップすると、その卓が店内の欄いっぱいに広がる（左が追加、右が会計）
import { h, put, toast, uuid, yen } from '../util.js';
import { nowIso, fmtHM, addDays, eventEndAt } from '../bizday.js';
import {
  KIND_NOMI, KIND_TANPIN, KIND_EVENT, KIND_REGULAR, REGULAR_PRICES, regularUnit, METHODS, ST_IN, ST_OUT, ST_DEL, EXTRA_ADD, EXTRA_EXT, EXTRA_PEOPLE,
  isUnitEvent, eventPeople, unitFix, unitLabel,
  nextNo, label, baseAmount, total, paidTotal, remaining, overpaid, methodSums, receive,
  timeState, timeText, liveExtras, livePays, markDeleted, extraLabel, PLANS, PLAN_NAMES, planOf, planExtension, closeAt, kindLabel,
  ORDER_MENU, menuExtra, qtyUnit, ORDER_KINDS, ORDER_OTHER, orderPrices, orderExtra,
  NOMI_PLANS, NOMI_NONALC_PRICE, nomiUnit, nonAlcCount, canNonAlc, withNonAlc, nomiAmount, addsTotal, groupExtras, extraKey, QTY_MAX
} from '../calc.js';
import { openSheet, pickReason, stepper } from '../ui.js';
import { unitPicker, eventEndPicker } from './common.js';
import { openTanpin } from './tanpin.js';

const BADGE = { lo: 'ラストオーダー', over: '時間超過' };
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const pick = (o, keys) => Object.fromEntries(keys.filter(k => k in o).map(k => [k, o[k]]));
const lab = (text, forId) => h('label', { class: 'lab', for: forId }, text);

export function renderStore(root, app) {
  const S = () => app.settings;
  const day = () => app.bizDate();
  const st = {
    size: 2, kind: KIND_NOMI, plan: PLANS[1].id, nomiUnit: PLANS[1].price, na: 0, name: '', evUnit: '', evMode: 'dur', evMin: '', evEnd: '', evId: '', err: '', // evMode：イベントの終わりを「時間指定」(dur)か「終了時刻」(end)か
    pane: 0, all: [], events: [], openId: null, busy: false,
    det: null // 広げた卓の入力（追加の金額・直している追加・支払い方法・受け取る金額・お知らせ）
  };
  const evAmount = () => (Number(st.evUnit) || 0) * st.size; // イベント＝人数×1人の単価
  const regPrices = () => S().regularPrices || REGULAR_PRICES; // 常連は入店から外した（2026-12-20）。残っている常連の卓を直すときだけ使う
  const entryAmount = () => (st.kind === KIND_NOMI ? nomiAmount(st.size, st.nomiUnit, st.na) // 飲み放題＝人数×プラン（ノンアルの人はノンアルの料金）
    : baseAmount(st.kind, st.size, S(), evAmount()));
  const paintEnterBtn = () => { enterBtn.textContent = `入店する（${st.size}名・${yen(entryAmount())}）`; };
  const inStore = () => st.all.filter(v => v.status === ST_IN).sort((a, b) => String(a.inAt).localeCompare(String(b.inAt)));
  const editable = () => app.canEdit('visits', day());

  // ===== 入店 =====
  const sizeGrid = h('div', { class: 'size-grid' });
  const kindGrid = h('div', { class: 'kind-grid' });
  const nomiBox = h('div', { class: 'event-box' });
  const eventBox = h('div', { class: 'event-box' });
  const tanpinNote = h('div', { class: 'note' }, '単品は0円で入店。注文のたびに卓をタップして「追加」で足します。');
  const nameInput = h('input', { id: 'gName', class: 'input', type: 'text', placeholder: '苗字か仮名', maxlength: 20, autocomplete: 'off', oninput: e => { st.name = e.target.value; } });
  const errEl = h('div', { class: 'form-err', role: 'alert' });
  const enterBtn = h('button', { class: 'btn btn-primary btn-enter', onclick: enter });
  const entry = h('section', { class: 'card entry', 'aria-label': '入店' },
    h('h2', { class: 'card-title' }, '入店'),
    h('div', { class: 'lab' }, '人数'), sizeGrid,
    h('div', { class: 'lab' }, '種類'), kindGrid,
    nomiBox, eventBox, tanpinNote,
    lab('名前（空でもよい）', 'gName'), nameInput,
    errEl, enterBtn);

  function paintEntry() {
    put(sizeGrid, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => h('button', {
      class: 'btn pick' + (st.size === n ? ' on' : ''), onclick: () => { st.size = n; paintEntry(); }
    }, String(n))), h('button', { class: 'btn pick' + (st.size >= 10 ? ' on' : ''), onclick: pickMany }, st.size >= 10 ? `${st.size}` : '10〜'));
    // 種類：飲み放題は2つのプランを直接選ぶ。ほかの金額は下の「その他」で打つ
    const tile = (cls, on, name, sub, pickIt) => h('button', {
      class: `btn kt ${cls}` + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { pickIt(); st.err = ''; paintEntry(); }
    }, h('span', { class: 'kt-name' }, name), h('span', { class: 'kt-sub num' }, sub));
    const setPlan = (id, unit) => Object.assign(st, { kind: KIND_NOMI, plan: id, nomiUnit: unit });
    const isPlan = id => st.kind === KIND_NOMI && st.plan === id;
    put(kindGrid,
      PLANS.map(p => tile('kt-' + p.id, isPlan(p.id), p.short, yen(p.price), () => setPlan(p.id, p.price))),
      tile('kt-tanpin', st.kind === KIND_TANPIN, '単品', '注文ごと', () => { st.kind = KIND_TANPIN; }),
      tile('kt-event', st.kind === KIND_EVENT, 'イベント', '人数×単価', () => { st.kind = KIND_EVENT; }),
      h('button', {
        class: 'btn pick kt-other' + (isPlan('other') ? ' on' : ''), 'aria-pressed': String(isPlan('other')), onclick: () => {
          if (!isPlan('other')) setPlan('other', '');
          st.err = '';
          paintEntry();
          nomiBox.querySelector('input')?.focus();
        }
      }, 'その他の金額（飲み放題）'));
    nomiBox.hidden = st.kind !== KIND_NOMI;
    eventBox.hidden = st.kind !== KIND_EVENT;
    tanpinNote.hidden = st.kind !== KIND_TANPIN;
    if (st.kind === KIND_NOMI) paintNomiBox();
    if (st.kind === KIND_EVENT) paintEventBox();
    errEl.textContent = st.err;
    paintEnterBtn();
  }

  /** 飲み放題：「その他の金額」のときは1人の料金の欄。3,000円より高いときだけ、ノンアルの人数（ノンアルの料金）を出す */
  function paintNomiBox() {
    const naBox = h('div', { class: 'na-box' });
    const paintNa = () => {
      naBox.hidden = !canNonAlc(st.nomiUnit);
      if (naBox.hidden) { st.na = 0; return; }
      st.na = Math.min(st.na, st.size);
      put(naBox, // 1行（入店の欄を長くしない）。いなければ0のまま
        h('div', { class: 'lab' }, 'ノンアルの人', h('br'), `（1人 ${yen(NOMI_NONALC_PRICE)}）`),
        stepper(st.na, { min: 0, max: st.size, onChange: c => { st.na = c; paintEnterBtn(); } }));
    };
    put(nomiBox,
      st.plan === 'other' ? h('input', {
        class: 'input', type: 'number', inputmode: 'numeric', placeholder: '1人の金額', 'aria-label': '飲み放題の1人の金額（手打ち）', value: String(st.nomiUnit),
        oninput: e => { st.nomiUnit = e.target.value === '' ? '' : Number(e.target.value); st.err = ''; errEl.textContent = ''; paintNa(); paintEnterBtn(); }
      }) : null,
      naBox);
    paintNa();
  }

  function paintEventBox() {
    const todays = st.events.filter(e => e.status !== ST_DEL);
    put(eventBox,
      todays.length ? [h('div', { class: 'lab' }, '今日の予定から選ぶ'),
        todays.map(e => h('button', {
          class: 'btn pick left' + (st.evId === e.id ? ' on' : ''), onclick: () => {
            Object.assign(st, { evId: e.id, name: e.title || '', evUnit: Number(e.unitPrice) > 0 ? Number(e.unitPrice) : st.evUnit, size: Number(e.people) || st.size, err: '' });
            if (e.endTime) Object.assign(st, { evMode: 'end', evEnd: e.endTime }); // 予定に終わりの時刻があれば、終了時刻にする
            nameInput.value = st.name;
            paintEntry();
          }
        }, [e.startTime, e.title, e.people ? e.people + '名' : ''].filter(Boolean).join('　')))] : null,
      h('div', { class: 'lab' }, '1人の単価（金額＝人数×単価）'),
      unitPicker(app, st.evUnit, u => { st.evUnit = u; st.err = ''; paintEnterBtn(); }),
      h('div', { class: 'lab' }, '終わりの予定（イベントごとに違う）'),
      eventEndPicker(app, {
        mode: st.evMode, minutes: st.evMin, end: st.evEnd, bizDate: day,
        onChange: c => { Object.assign(st, { evMode: c.mode, evMin: c.minutes, evEnd: c.end, err: '' }); errEl.textContent = ''; }
      }));
  }

  function pickMany() {
    const step = stepper(Math.max(10, st.size), { min: 1, max: 99 });
    openSheet(close => [
      h('h2', {}, '人数を選ぶ'), step,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: close }, 'やめる'),
        h('button', { class: 'btn btn-primary', onclick: () => { st.size = step.value(); close(); paintEntry(); } }, '決める'))
    ]);
  }

  async function enter() {
    if (st.busy) return; // 2回押し防止
    if (!editable() && !(await app.requireMgr('この営業日の記録は、店長だけが入れられます。店長の暗証番号を押してください。'))) return;
    const isEv = st.kind === KIND_EVENT;
    const inAt = nowIso();
    const endAt = isEv ? eventEndAt({ mode: st.evMode, minutes: st.evMin, end: st.evEnd }, inAt, day(), S().bizDayCutoffHour ?? 12) : '';
    if (isEv && (!(Number(st.evUnit) > 0) || !endAt)) { st.err = st.evMode === 'dur' ? 'イベントは、1人の単価と時間（2時間など）を選んでください。' : 'イベントは、1人の単価と終了の予定時刻を入れてください。'; return paintEntry(); }
    const isNomi = st.kind === KIND_NOMI;
    if (isNomi && !(Number(st.nomiUnit) > 0)) { st.err = '飲み放題の「その他」の金額（1人）を入れてください。'; return paintEntry(); }
    st.busy = true;
    setTimeout(() => { st.busy = false; }, 700);
    // 飲み放題：基本の金額＝人数×プラン。ノンアルの人の差額は、追加（ノンアル）で引く
    const base = isNomi ? baseAmount(KIND_NOMI, st.size, S(), st.nomiUnit) : entryAmount();
    const extras = isNomi ? withNonAlc([], st.nomiUnit, st.na, uuid, inAt) : [];
    const v = {
      bizDate: day(), no: nextNo(st.all.filter(x => x.bizDate === day())), name: st.name.trim(), people: st.size, kind: st.kind,
      inAt, endAt, status: ST_IN, base, extras, pays: [], total: total({ base, extras }), cash: 0, cashless: 0, point: 0,
      eventId: isEv ? st.evId : '', trial: app.isTrial(day()),
      ...(isEv ? { unitPrice: Number(st.evUnit), basePeople: st.size } : {}),
      ...(isNomi ? { unitPrice: Number(st.nomiUnit) } : {})
    };
    Object.assign(st, { size: 2, kind: KIND_NOMI, plan: PLANS[1].id, nomiUnit: PLANS[1].price, na: 0, name: '', evUnit: '', evMin: '', evEnd: '', evId: '', err: '' }); // 終わりの決め方（時間指定／終了時刻）は、前に選んだほうのまま
    nameInput.value = '';
    paintEntry();
    await app.sync.save('visits', uuid(), v);
    scrollPane(isEv ? 1 : 0);
    toast(`${label(v)}（${v.people}名）が入店しました`);
  }

  // ===== 店内の組 =====
  const area = h('section', { class: 'store-area', 'aria-label': '店内' });
  const summaryEl = h('div', { class: 'store-sum' });
  const paneBar = h('div', { class: 'seg' });
  const panes = [h('div', { class: 'pane' }), h('div', { class: 'pane' })];
  const paneBox = h('div', { class: 'panes', onscroll: () => {
    const i = Math.round(paneBox.scrollLeft / (paneBox.clientWidth || 1));
    if (i !== st.pane) { st.pane = i; paintPaneBar(); }
  } }, panes);
  area.append(
    h('div', { class: 'store-head' },
      h('h2', { class: 'card-title' }, '店内'), summaryEl, h('span', { class: 'grow' }),
      h('span', { class: 'chip lo' }, `残り${S().lastOrderMinutes}分＝ラストオーダー`),
      h('span', { class: 'chip over' }, '時間超過')),
    h('div', { class: 'pane-head' }, paneBar, h('span', { class: 'hint' }, '横にスワイプでも切り替え。卓をタップすると追加・会計')),
    paneBox);

  function scrollPane(i) {
    st.pane = i;
    paneBox.scrollTo({ left: i * paneBox.clientWidth, behavior: reduceMotion() ? 'auto' : 'smooth' });
    paintPaneBar();
  }

  function paintPaneBar() {
    const list = inStore();
    const counts = [list.filter(v => v.kind !== KIND_EVENT).length, list.filter(v => v.kind === KIND_EVENT).length];
    put(paneBar, ['通常', 'イベント'].map((l, i) => h('button', {
      class: st.pane === i ? 'on' : '', role: 'tab', 'aria-selected': String(st.pane === i), onclick: () => scrollPane(i)
    }, `${l} ${counts[i]}組`)));
  }

  function paintPanes() {
    const list = inStore();
    summaryEl.textContent = `${list.length}組・${list.reduce((a, v) => a + (Number(v.people) || 0), 0)}名`;
    const groups = [list.filter(v => v.kind !== KIND_EVENT), list.filter(v => v.kind === KIND_EVENT)];
    const empty = ['通常の組はいません', 'イベントの組はいません'];
    const tops = panes.map(p => p.scrollTop); // 描き直しても、見ていた位置のまま
    groups.forEach((g, i) => put(panes[i], g.length ? g.map(v => (isUnitEvent(v) ? h('div', { class: 'gwrap' }, card(v), peopleAdj(v)) : card(v))) : h('div', { class: 'pane-empty' }, empty[i])));
    panes.forEach((p, i) => { if (p.scrollTop !== tops[i]) { ignoreScrollUntil = Date.now() + 200; p.scrollTop = tops[i]; } });
    paintPaneBar();
  }

  function metaLine(v) {
    const ex = addsTotal(v); // 追加・延長（ノンアルの差額は入れない）
    const ul = unitLabel(v, S()); // 「¥4,000 × 5人 ＋ ノンアル ¥3,000 × 1人」など
    const amt = ul ? `${ul}` + (ex > 0 ? ` ＋ 追加 ${yen(ex)}` : '') + ` ＝ ${yen(total(v))}` : yen(total(v)) + (ex > 0 ? `（追加 ${yen(ex)}）` : '');
    const old = v.bizDate !== day() ? `${Number(v.bizDate.slice(5, 7))}/${Number(v.bizDate.slice(8, 10))}の組　·　` : ''; // 前の営業日に残った組
    return old + (v.kind === KIND_EVENT && v.endAt ? `${fmtHM(v.inAt)}〜${fmtHM(v.endAt)}　·　${amt}` : `入店 ${fmtHM(v.inAt)}　·　${amt}`);
  }

  // 卓の色：お店のメニューの色（ベーシック＝紺・お香芽プラン＝えんじ・単品＝黒・イベント＝緑）
  const kindClass = v => (v.kind === KIND_EVENT ? 'kc-event' : v.kind === KIND_TANPIN ? 'kc-tanpin' : 'kc-' + planOf(v, S()).id);

  function card(v) {
    const t = timeState(v, S());
    const paid = paidTotal(v);
    return h('button', {
      class: `gcard k-${t.kind} ${kindClass(v)}`, 'data-id': v.id, onclick: e => openDetail(v.id, e.currentTarget),
      'aria-label': `${label(v)} ${v.people}名 ${timeText(v, t)}。タップで追加・会計`
    },
      h('div', { class: 'g-top' },
        h('span', { class: 'g-name' }, label(v)), h('span', { class: 'kchip ' + kindClass(v) }, kindLabel(v, S())), h('span', { class: 'grow' }),
        BADGE[t.kind] ? h('span', { class: 'sbadge ' + t.kind }, BADGE[t.kind]) : null),
      h('div', { class: 'g-mid' }, h('span', { class: 'g-time' }, timeText(v, t)), h('span', { class: 'g-people' }, v.people + '名')),
      h('div', { class: 'g-meta' }, metaLine(v)),
      paid > 0 ? h('div', { class: 'g-paid' }, `受け取り済み ${yen(paid)}　残り ${yen(remaining(v))}`) : null);
  }

  // ===== イベントの卓の人数（−／＋）。1人ずつ。金額もすぐ変わる。続けて押しても1回ずつ順に保存する =====
  let adjChain = Promise.resolve();
  function peopleAdj(v) {
    return h('div', { class: 'g-adj' },
      h('button', { class: 'btn stepper-btn', 'aria-label': `${label(v)}の人数を1人減らす`, onclick: () => tapPeople(v, -1) }, '−'),
      h('span', { class: 'g-adj-n num' }, `${eventPeople(v)}名`),
      h('button', { class: 'btn stepper-btn', 'aria-label': `${label(v)}の人数を1人増やす`, onclick: () => tapPeople(v, 1) }, '＋'));
  }
  function tapPeople(v, d) { adjChain = adjChain.then(() => adjustPeople(v, d)).catch(() => {}); }
  async function adjustPeople(v, d) {
    const cur = await app.store.getRow('visits', v.id);
    if (!cur || cur.status !== ST_IN) return;
    if (!app.canEdit('visits', cur.bizDate) && !(await app.requireMgr('前の営業日の組は、店長だけが直せます。店長の暗証番号を押してください。'))) return;
    const before = eventPeople(cur);
    if (d < 0 && before <= 0) { toast('0人より少なくはできません', 'err'); return; }
    await saveVisit(cur, { extras: [...(cur.extras || []), { id: uuid(), type: EXTRA_PEOPLE, delta: d, amount: 0, at: nowIso() }] },
      { type: 'イベントの人数を変える', reason: '', before: { people: before }, after: { people: before + d } });
  }

  // ===== 広げた卓 =====
  let back = null, panel = null;
  let closeMenu = null; // 単品メニューを開いているとき、それを閉じる

  function openDetail(id, cardEl) {
    if (panel) return;
    st.openId = id;
    st.det = { cat: null, name: '', addAmt: '', editId: null, method: '現金', payAmt: '', msg: '', bad: false };
    back = h('div', { class: 'det-back', onclick: closeDetail });
    panel = h('div', { class: 'det-panel', role: 'dialog' });
    area.append(back, panel);
    paintDetail();
    if (reduceMotion()) return;
    const to = panel.getBoundingClientRect(), from = cardEl.getBoundingClientRect();
    const fromT = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
    panel.animate([{ transform: fromT, opacity: 0.5 }, { transform: 'none', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.2,.9,.25,1)' });
    back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  }

  function closeDetail() {
    if (!panel) return;
    const p = panel, b = back, id = st.openId;
    closeMenu?.();
    panel = back = null;
    st.openId = st.det = null;
    // 閉じかけの卓は触れないようにする。画面が裏に回ると動きが止まることがあるので、動きが終わらなくても消す
    p.inert = true;
    p.style.pointerEvents = b.style.pointerEvents = 'none';
    let removed = false;
    const done = () => { if (removed) return; removed = true; p.remove(); b.remove(); };
    setTimeout(done, 300);
    if (reduceMotion()) return done();
    const cardEl = area.querySelector(`.gcard[data-id="${CSS.escape(id)}"]`);
    const from = p.getBoundingClientRect();
    let toT = 'scale(.3)';
    if (cardEl) {
      const c = cardEl.getBoundingClientRect();
      toT = `translate(${c.left - from.left}px, ${c.top - from.top}px) scale(${c.width / from.width}, ${c.height / from.height})`;
    }
    p.animate([{ transform: 'none', opacity: 1 }, { transform: toT, opacity: 0 }], { duration: 200, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).onfinish = done;
    b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
  }

  /** 保存（合計と支払い方法ごとの受け取りも一緒に直す）。計算は端末の最新の行から */
  async function saveVisit(v, patch, log) {
    const cur = (await app.store.getRow('visits', v.id)) || v;
    let next = { ...cur, ...patch };
    const fix = unitFix(next); // イベント（単価）：人数と基本の金額（人数×単価）を計算し直す
    next = { ...next, ...fix };
    await app.sync.save('visits', v.id, { ...patch, ...fix, total: total(next), ...methodSums(next.pays) }, log ? { log } : {});
  }

  /** いま開いている卓の最新の行。閉じた卓・退店した組なら null（古い画面からの操作を無視する） */
  async function liveVisit(v) {
    if (!panel || !st.det || st.openId !== v.id) return null;
    const cur = await app.store.getRow('visits', v.id);
    if (cur && cur.status === ST_IN && !app.canEdit('visits', cur.bizDate)) { // 前の営業日の組は、バイトには直せない：数字の画面を出し、入ったら続ける
      if (!(await app.requireMgr('前の営業日の組は、店長だけが直せます。店長の暗証番号を押してください。'))) return null;
      if (!panel || st.openId !== v.id) return null;
    }
    return cur && cur.status === ST_IN ? cur : null;
  }

  function paintDetail() {
    if (!panel) return;
    const v = st.all.find(x => x.id === st.openId);
    if (!v || v.status !== ST_IN) return closeDetail();
    const d = st.det;
    const t = timeState(v, S());
    const rem = remaining(v);

    // --- 追加 ---
    const addInput = h('input', {
      class: 'input', type: 'number', inputmode: 'numeric', 'aria-label': '追加の金額', placeholder: '金額を入力', value: d.addAmt,
      oninput: e => { d.addAmt = e.target.value; }
    });
    // 足したもの：同じ追加（種類・名前・金額が同じ）は1行にまとめて「3個」。個数は横の欄で1〜15個から選べる（記録は1杯ずつ）
    const extras = groupExtras(v).map(g => {
      const x = g.x;
      if (!g.add) return h('div', { class: 'xrow xext' }, // 延長は1件ずつ（人数つき）
        h('span', { class: 'xlabel' }, `${extraLabel(x)}　${yen(x.amount)}`),
        h('button', { class: 'btn btn-xs', onclick: () => editExtension(v, x) }, '人数を直す'),
        h('button', { class: 'btn btn-xs danger', onclick: () => delExtra(v, x) }, '消す'));
      const editing = g.items.some(e => e.id === d.editId);
      return h('div', { class: 'xrow xgrp' + (editing ? ' editing' : '') }, // 1段目：名前・1つの金額・合計　2段目：個数・直す・消す（狭い欄でもはみ出さない）
        h('span', { class: 'xlabel' }, `${extraLabel(x)}　${yen(g.unit)}`, editing ? '　← 直している' : ''),
        h('select', {
          class: 'input xqty num', 'aria-label': `${extraLabel(x)} ${yen(g.unit)}の${qtyUnit(x)}数`,
          onchange: e => { const k = Number(e.target.value); e.target.blur(); setQty(v, g.key, k); }
        }, Array.from({ length: Math.max(QTY_MAX, g.count) }, (_, i) => i + 1).map(k => h('option', { value: String(k), selected: k === g.count }, `${k}${qtyUnit(x)}`))),
        h('b', { class: 'xsum num' }, yen(g.amount)),
        h('button', { class: 'btn btn-xs', onclick: () => { d.editId = x.id; d.addAmt = String(g.unit); paintDetail(); } }, '直す'),
        h('button', { class: 'btn btn-xs danger', onclick: () => delGroup(v, g.key) }, '消す'));
    });
    const plan = planOf(v, S());
    const addBox = h('div', { class: 'det-box' },
      h('h3', {}, '追加'),
      d.editId ? editBox() : orderBox(), // 種類のボタンはいつも上（足したものが増えても位置が変わらない）
      v.kind === KIND_NOMI || v.kind === KIND_REGULAR ? [h('div', { class: 'lab' }, '延長（1人の料金。閉店は25時）'), // どちらのボタンもいつも押せる
        h('div', { class: 'ext-btns' },
          h('button', { class: 'btn ext-main', onclick: () => addExtension(v, 'close') }, h('span', {}, '閉店まで'), h('b', { class: 'num' }, yen(plan.ext))),
          h('button', { class: 'btn ext-sub', onclick: () => addExtension(v, 'hour') }, h('span', {}, '閉店まで', h('wbr'), '1時間以内'), h('b', { class: 'num' }, yen(plan.extHour))))] : null,
      extras.length ? [h('div', { class: 'lab' }, '足したもの'), h('div', { class: 'xlist' }, extras)] : null);

    /** 追加：種類を押す → その種類の金額のボタンと手打ち（金額を押すと卓に足す。種類は毎回選ぶ） */
    function orderBox() {
      const kinds = h('div', { class: 'order-kinds' }, ORDER_KINDS.map(k => h('button', {
        class: 'btn pick' + (d.cat === k ? ' on' : ''), 'aria-pressed': String(d.cat === k),
        onclick: () => { d.cat = d.cat === k ? null : k; d.addAmt = ''; paintDetail(); }
      }, k)), h('button', { class: 'btn order-menu', 'aria-haspopup': 'dialog', onclick: () => showMenu(v) }, ORDER_MENU));
      if (!d.cat) return [kinds, h('div', { class: 'fine' }, '種類を押すと、金額のボタンが出ます。')];
      const prices = orderPrices(S(), d.cat);
      return [kinds,
        d.cat === ORDER_OTHER ? h('input', {
          class: 'input', type: 'text', maxlength: 20, 'aria-label': 'その他の名前', placeholder: '名前（空なら「その他」）', value: d.name,
          oninput: e => { d.name = e.target.value; }
        }) : null,
        prices.length ? h('div', { class: 'quick' }, prices.map(a =>
          h('button', { class: 'btn', onclick: () => addExtra(v, a) }, '+' + yen(a)))) : null,
        h('div', { class: 'inline-add' }, addInput, h('button', { class: 'btn btn-primary', onclick: () => addCustom(v) }, '足す'))];
    }
    /** 足した追加の金額を直す（種類はそのまま） */
    function editBox() {
      const x = liveExtras(v).find(e => e.id === d.editId);
      const cnt = x ? editTargets(v, x).length : 0;
      return [h('div', { class: 'lab' }, `${x ? extraLabel(x) : '追加'}の金額を直す` + (cnt > 1 ? `（${cnt}${qtyUnit(x)}とも）` : '')),
        h('div', { class: 'inline-add' }, addInput, h('button', { class: 'btn btn-primary', onclick: () => addCustom(v) }, '直す')),
        h('button', { class: 'btn btn-sm', onclick: () => { d.editId = null; d.addAmt = ''; paintDetail(); } }, '直すのをやめる')];
    }

    // --- 会計 ---
    const payInput = h('input', {
      class: 'input', type: 'number', inputmode: 'numeric', 'aria-label': '受け取る金額', placeholder: `空欄なら残り ${yen(rem)}`, value: d.payAmt,
      oninput: e => { d.payAmt = e.target.value; d.msg = ''; msgEl.hidden = true; recvBtn.textContent = recvLabel(); }
    });
    const recvLabel = () => (rem === 0 ? '0円で退店する' : `${d.method}で受け取る（${yen(d.payAmt === '' ? rem : Number(d.payAmt) || 0)}）`);
    const recvBtn = h('button', { class: 'btn btn-primary btn-recv', onclick: () => doReceive(v) }, recvLabel());
    const over = overpaid(v);
    const msgEl = h('div', { class: 'pay-msg ' + (d.bad || over ? 'bad' : 'good'), role: 'status' }, over ? `受け取り済みが合計より ${yen(over)} 多くなっています。受け取りを消して直してください。` : d.msg);
    msgEl.hidden = !(d.msg || over);
    const pays = livePays(v);
    const payBox = h('div', { class: 'det-box' },
      h('h3', {}, '会計（割り勘・併用OK）'),
      h('div', { class: 'row-between' }, h('span', {}, '受け取り済み'), h('b', { class: 'num' }, yen(paidTotal(v)))),
      h('div', { class: 'row-between' }, h('span', {}, '残り'), h('span', { class: 'rem num' }, yen(rem))),
      pays.length ? h('div', { class: 'plist' }, pays.map((p, i) => h('div', { class: 'prow2' },
        h('span', { class: 'grow' }, `${i + 1}回目・${p.method}`), h('b', { class: 'num' }, yen(p.amount)),
        h('button', { class: 'btn btn-xs danger', onclick: () => delPay(v, p) }, '消す')))) : null,
      h('div', { class: 'methods' }, METHODS.map(m => h('button', {
        class: 'btn pick' + (d.method === m ? ' on' : ''), onclick: () => { d.method = m; d.msg = ''; d.bad = false; paintDetail(); }
      }, m))),
      payInput, msgEl, recvBtn,
      h('div', { class: 'fine' }, '空欄のまま押すと残りの全額。合計に達すると自動で退店します。'));

    // 描き直しても、見ていた位置のまま（作り直すと、スクロールが一番上に戻ってしまうため）
    const keep = [panel.scrollTop, ...[...panel.querySelectorAll('.det-box')].map(b => b.scrollTop)];
    put(panel,
      h('div', { class: 'det-head' },
        h('span', { class: 'det-name' }, label(v)), h('span', { class: 'kchip ' + kindClass(v) }, kindLabel(v, S())),
        BADGE[t.kind] ? h('span', { class: 'sbadge ' + t.kind }, BADGE[t.kind]) : null,
        h('span', { class: 'grow' }),
        h('button', { class: 'btn btn-sm', onclick: () => editGroup(v) }, '直す'),
        h('button', { class: 'btn btn-sm', onclick: closeDetail }, '× 閉じる')),
      h('div', { class: 'det-sum' },
        h('div', {}, h('div', { class: 'det-time' }, timeText(v, t)), h('div', { class: 'det-meta' }, metaLine(v))),
        isUnitEvent(v) ? peopleAdj(v) : h('div', { class: 'det-people' }, v.people + '名'),
        h('span', { class: 'grow' }),
        h('div', { class: 'det-total' }, h('div', { class: 'lab' }, '合計'), h('div', { class: 'num' }, yen(total(v))))),
      h('div', { class: 'det-grid' }, addBox, payBox));
    if (keep.some(Boolean)) ignoreScrollUntil = Date.now() + 200;
    if (keep[0]) panel.scrollTop = keep[0];
    panel.querySelectorAll('.det-box').forEach((b, i) => { if (keep[i + 1]) b.scrollTop = keep[i + 1]; });
  }

  // --- 追加の操作 ---
  async function addExtra(v, amount) {
    if (!st.det?.cat) return;
    const { cat, name } = st.det; // 読み直しを待つあいだに変わらないよう、先に写す
    v = await liveVisit(v);
    if (!v) return;
    if (!(Number(amount) > 0)) return;
    const x = { id: uuid(), ...orderExtra(cat, amount, name), at: nowIso() };
    Object.assign(st.det, { cat: null, name: '', addAmt: '' }); // 種類は毎回選ぶ（保存で描き直す前に戻す）
    toast(`${extraLabel(x)} ${yen(x.amount)} を足しました`);
    await saveVisit(v, { extras: [...(v.extras || []), x] });
  }

  /** 単品メニューを開く（写真のメニュー → 確かめる → 杯数の分だけ卓に足す。記録は1杯ずつ） */
  function showMenu(v) {
    if (closeMenu || !panel) return;
    closeMenu = openTanpin(app, {
      tableName: `${label(v)}　${v.people}名`,
      onClose: () => { closeMenu = null; },
      onAdd: async (item, count) => {
        const cur = await liveVisit(v);
        if (!cur) return toast('足していません。卓を開き直してください。', 'err');
        const at = nowIso();
        const more = Array.from({ length: count }, () => ({ id: uuid(), ...menuExtra(item), at }));
        Object.assign(st.det, { cat: null, name: '', addAmt: '' });
        toast(`${item.name} ${count}杯（${yen(item.price * count)}）を足しました`);
        await saveVisit(cur, { extras: [...(cur.extras || []), ...more] });
      }
    });
  }

  async function addCustom(v) {
    v = await liveVisit(v);
    if (!v) return;
    const d = st.det, amt = Number(d.addAmt);
    if (!Number.isInteger(amt) || amt <= 0) return;
    if (!d.editId) return addExtra(v, amt);
    const before = liveExtras(v).find(x => x.id === d.editId);
    d.editId = null;
    d.addAmt = '';
    if (!before) return paintDetail(); // もう片方の端末で消された
    const ids = new Set(editTargets(v, before).map(x => x.id)); // まとめた行は、全部の金額を直す
    const extras = (v.extras || []).map(x => (ids.has(x.id) ? { ...x, amount: amt } : x));
    const what = extraLabel(before);
    const cnt = ids.size > 1 ? { count: ids.size } : {};
    await saveVisit(v, { extras }, { type: '追加を直す', reason: '', before: { label: what, amount: before.amount, ...cnt }, after: { label: what, amount: amt, ...cnt } });
  }

  /** 金額を直す相手：まとめた行（同じ追加）なら全部、延長はその1件 */
  function editTargets(v, x) {
    if (x.type !== EXTRA_ADD) return [x];
    return groupExtras(v).find(g => g.key === extraKey(x))?.items || [x];
  }

  /** 同じ追加の個数を変える：増やすと同じものを足し、減らすと後から足した分から消す（消した分は操作履歴に残す） */
  async function setQty(v, key, k) {
    v = await liveVisit(v);
    if (!v) return;
    const g = groupExtras(v).find(x => x.key === key);
    if (!g || !(k >= 1) || k === g.count) return paintDetail();
    const what = `${extraLabel(g.x)} ${yen(g.unit)}`;
    if (k > g.count) {
      const at = nowIso();
      const more = Array.from({ length: k - g.count }, () => ({ id: uuid(), ...pick(g.x, ['type', 'cat', 'name', 'menuId', 'amount']), at }));
      toast(`${what} を${k}${qtyUnit(g.x)}にしました`);
      await saveVisit(v, { extras: [...(v.extras || []), ...more] });
      return;
    }
    const drop = g.items.slice(k);
    if (drop.some(x => x.id === st.det.editId)) { st.det.editId = null; st.det.addAmt = ''; }
    const extras = drop.reduce((arr, x) => markDeleted(arr, x.id), v.extras || []);
    toast(`${what} を${k}${qtyUnit(g.x)}にしました`);
    await saveVisit(v, { extras }, { type: '追加の個数を減らす', reason: '', before: { label: extraLabel(g.x), amount: g.unit, count: g.count }, after: { label: extraLabel(g.x), amount: g.unit, count: k } });
  }

  /** まとめた行を消す。2個以上なら確かめてから */
  async function delGroup(v, key) {
    const g0 = groupExtras(v).find(x => x.key === key);
    if (!g0) return;
    if (g0.count >= 2 && !(await confirmSheet(`${extraLabel(g0.x)} ${yen(g0.unit)} を${g0.count}${qtyUnit(g0.x)}とも消しますか？`, `1${qtyUnit(g0.x)}だけ減らすときは、横の「○${qtyUnit(g0.x)}」で数を選んでください。`))) return;
    v = await liveVisit(v);
    if (!v) return;
    const g = groupExtras(v).find(x => x.key === key);
    if (!g) return;
    if (g.items.some(x => x.id === st.det.editId)) { st.det.editId = null; st.det.addAmt = ''; }
    const extras = g.items.reduce((arr, x) => markDeleted(arr, x.id), v.extras || []);
    await saveVisit(v, { extras }, { type: '追加を消す', reason: '', before: g.count > 1 ? { label: extraLabel(g.x), amount: g.unit, count: g.count } : g.x });
  }

  /** 確かめるパネル（はい＝true） */
  function confirmSheet(title, note) {
    return new Promise(resolve => {
      let ok = false;
      openSheet(close => [
        h('h2', {}, title),
        note ? h('p', { class: 'help' }, note) : null,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', onclick: close }, 'やめる'),
          h('button', { class: 'btn btn-danger', onclick: () => { ok = true; close(); } }, '消す'))
      ], { onClose: () => resolve(ok) });
    });
  }

  async function delExtra(v, x) {
    v = await liveVisit(v);
    if (!v) return;
    if (st.det.editId === x.id) { st.det.editId = null; st.det.addAmt = ''; }
    await saveVisit(v, { extras: markDeleted(v.extras, x.id) }, { type: x.type === EXTRA_EXT ? '延長を外す' : '追加を消す', reason: '', before: x });
  }

  /**
   * 延長する人数を選ぶ（初期値は卓の人数）。料金はプランごと（calc.js の PLANS）。which：'close'＝閉店まで／'hour'＝閉店まで1時間以内
   * ノンアルの人がいる卓は、ノンアルの人の延長（お香芽プランの料金）も分けて選ぶ
   */
  const untilText = (iso, v) => (iso === closeAt(v.bizDate) ? '閉店（25時＝深夜1時）' : fmtHM(iso));
  function addExtension(v, which) {
    const s = S(), plan = planOf(v, s), okame = PLANS[1];
    const key = which === 'hour' ? 'extHour' : 'ext';
    const people = Math.max(1, Number(v.people) || 1), na = plan === okame ? 0 : Math.min(people, nonAlcCount(v));
    let a = people - na, b = na;
    const title = which === 'hour' ? '延長（閉店まで1時間以内）' : '延長（閉店まで）';
    const sum = h('div', { class: 'ext-sum num', role: 'status' });
    const paintSum = () => { sum.textContent = `合計 ${yen(plan[key] * a + okame[key] * b)}`; okBtn.disabled = a + b === 0; };
    const line = (name, price, val, max, set) => h('div', { class: 'ext-line' },
      h('div', {}, h('b', {}, name), h('div', { class: 'small muted2 num' }, `1人 ${yen(price)}`)),
      stepper(val, { min: na ? 0 : 1, max, onChange: c => { set(c); paintSum(); } }));
    let close = null;
    const okBtn = h('button', { class: 'btn btn-primary', onclick: async () => { close(); await saveExtensions(v, which, a, b); } }, '延長する');
    close = openSheet(shut => [
      h('h2', {}, title),
      h('p', { class: 'help' }, `${untilText(planExtension(v, s, which, 1).until, v)}まで延びます。延長する人数を選んでください（卓は${people}名。1人でも延長すれば、卓の時間は延びます）。`),
      line(na ? '飲む人' : '延長する人数', plan[key], a, na ? people - na : people, c => { a = c; }),
      na ? line('ノンアルの人', okame[key], b, na, c => { b = c; }) : null,
      sum,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: shut }, 'やめる'), okBtn)
    ]);
    paintSum();
  }

  async function saveExtensions(v, which, a, b) {
    v = await liveVisit(v);
    if (!v) return;
    const at = nowIso();
    const add = [a ? planExtension(v, S(), which, a) : null, b ? planExtension(v, S(), which, b, { nonAlc: true }) : null].filter(Boolean).map(x => ({ id: uuid(), ...x, at }));
    if (!add.length) return;
    toast(`${a + b}人の延長（${yen(add.reduce((t, x) => t + x.amount, 0))}）を足しました`);
    await saveVisit(v, { extras: [...(v.extras || []), ...add] });
  }

  /** 足した延長の人数を直す（料金と時刻はそのまま） */
  function editExtension(v, cur) {
    const people = Math.max(1, Number(v.people) || 1);
    const start = Number(cur.count) || people; // 前の版の延長（人数の記録なし）は、卓の全員分
    const unit = Number(cur.unit) || Math.round((Number(cur.amount) || 0) / start);
    const sum = h('div', { class: 'ext-sum num' });
    const paintSum = c => { sum.textContent = `${cur.label} ×${c}人 ＝ ${yen(unit * c)}`; };
    const step = stepper(start, { min: 1, max: Math.max(people, start), onChange: paintSum });
    paintSum(start);
    openSheet(close => [
      h('h2', {}, `${cur.label}の人数を直す`), step, sum,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: close }, 'やめる'),
        h('button', { class: 'btn btn-primary', onclick: async () => { close(); await saveExtension(v, cur, step.value(), unit); } }, '直す'))
    ]);
  }

  async function saveExtension(v, cur, count, unit) {
    v = await liveVisit(v);
    if (!v) return;
    const before = liveExtras(v).find(e => e.id === cur.id);
    if (!before) return;
    const after = { ...before, unit, count, amount: unit * count };
    const extras = (v.extras || []).map(e => (e.id === cur.id ? after : e));
    await saveVisit(v, { extras }, { type: '延長の人数を直す', reason: '', before: { label: before.label, count: before.count ?? '', amount: before.amount }, after: { label: after.label, count, amount: after.amount } });
    toast('延長の人数を直しました');
  }

  // --- 会計の操作 ---
  async function doReceive(v) {
    v = await liveVisit(v);
    if (!v) return;
    const d = st.det;
    const r = receive(v, d.method, d.payAmt);
    if (!r.ok) { d.msg = r.error; d.bad = true; return paintDetail(); }
    const pays = r.pay ? [...(v.pays || []), { id: uuid(), ...r.pay, at: nowIso() }] : (v.pays || []);
    d.payAmt = '';
    if (r.finished) {
      closeDetail();
      await saveVisit(v, { pays, status: ST_OUT, outAt: nowIso() });
      toast(`${label(v)} 精算完了・退店しました` + (r.change > 0 ? `（お釣り ${yen(r.change)}）` : ''));
      return;
    }
    d.msg = `${r.pay.method} ${yen(r.pay.amount)} を受け取りました。残り ${yen(remaining(v) - r.pay.amount)}`;
    d.bad = false;
    await saveVisit(v, { pays });
  }

  async function delPay(v, p) {
    v = await liveVisit(v);
    if (!v) return;
    st.det.msg = '';
    await saveVisit(v, { pays: markDeleted(v.pays, p.id) }, { type: '受け取りを消す', reason: '', before: p });
  }

  // --- 組を直す・入店を削除 ---
  function editGroup(v) {
    const name = h('input', { class: 'input', type: 'text', value: v.name || '', placeholder: `空なら ${v.no}組目`, maxlength: 20 });
    const people = stepper(Number(v.people) || 1, { min: isUnitEvent(v) ? 0 : 1, max: 99 });
    const isEv = v.kind === KIND_EVENT;
    const unitEv = isUnitEvent(v);
    const evAmt = h('input', { class: 'input', type: 'number', inputmode: 'numeric', value: String(v.base ?? '') });
    const unit = unitEv ? unitPicker(app, v.unitPrice) : null;
    const isReg = v.kind === KIND_REGULAR;
    const regUnit = isReg ? unitPicker(app, regularUnit(v), null, regPrices()) : null;
    // 飲み放題：プラン（3,000円・4,000円・その他）と、上のプランのときのノンアルの人数
    const isNomi = v.kind === KIND_NOMI;
    let naN = isNomi ? nonAlcCount(v) : 0;
    const naBox = h('div', { class: 'field' });
    const paintNa = () => {
      naBox.hidden = !canNonAlc(nomiPick.value());
      if (naBox.hidden) return;
      put(naBox, h('div', { class: 'field-label' }, `ノンアル（${yen(NOMI_NONALC_PRICE)}）の人数`),
        stepper(naN, { min: 0, max: 99, onChange: c => { naN = c; } }),
        h('p', { class: 'help' }, `飲まない人は ${yen(NOMI_NONALC_PRICE)}。いなければ0。`));
    };
    const nomiPick = isNomi ? unitPicker(app, nomiUnit(v, S()), () => paintNa(), NOMI_PLANS, { other: true, names: PLAN_NAMES }) : null;
    if (isNomi) paintNa();
    const evEnd = isEv ? eventEndPicker(app, { mode: 'end', end: v.endAt ? fmtHM(v.endAt) : '', bizDate: () => v.bizDate, baseAt: () => v.inAt }) : null; // 直すときも、入店から何時間か・終了時刻のどちらでも
    openSheet(close => [
      h('h2', {}, `${label(v)}を直す`),
      h('div', { class: 'field' }, h('div', { class: 'field-label' }, '名前'), name),
      h('div', { class: 'field' }, h('div', { class: 'field-label' }, '人数'), people,
        isNomi ? h('p', { class: 'help' }, '飲み放題は、人数×プランの料金に、基本の金額も直します。') : null),
      isNomi ? [h('div', { class: 'field' }, h('div', { class: 'field-label' }, '飲み放題のプラン（1人）'), nomiPick), naBox] : null,
      isReg ? h('div', { class: 'field' }, h('div', { class: 'field-label' }, '1人の料金（金額＝人数×料金）'), regUnit) : null,
      isEv ? [unitEv ? h('div', { class: 'field' }, h('div', { class: 'field-label' }, '1人の単価（金額＝人数×単価）'), unit)
        : h('div', { class: 'field' }, h('div', { class: 'field-label' }, '金額（団体の合計）'), evAmt),
        h('div', { class: 'field' }, h('div', { class: 'field-label' }, '終わりの予定'), evEnd)] : null,
      h('div', { class: 'btn-row' },
        h('button', {
          class: 'btn btn-danger', onclick: async () => {
            close();
            const reason = await pickReason(`${label(v)}の入店を削除`, S().deleteReasons, '削除しても記録は消えず、「操作履歴」に理由と一緒に残ります。');
            if (!reason) return;
            closeDetail();
            await app.sync.save('visits', v.id, { status: ST_DEL }, { log: { type: '入店の削除', reason, before: { ...pick(v, ['name', 'people', 'kind', 'base']), extras: liveExtras(v), pays: livePays(v) } } });
            toast('入店を削除しました');
          }
        }, '入店を削除'),
        h('button', { class: 'btn', onclick: close }, 'やめる'),
        h('button', {
          class: 'btn btn-primary', onclick: async () => {
            const patch = { name: name.value.trim(), people: people.value() };
            let nomiU = 0, na = 0;
            if (isNomi) {
              nomiU = Number(nomiPick.value());
              if (!(nomiU > 0)) { toast('飲み放題のプランを選ぶか、その他の金額を入れてください', 'err'); return; }
              na = canNonAlc(nomiU) ? naN : 0;
              if (na > patch.people) { toast('ノンアルの人数が、人数より多くなっています', 'err'); return; }
              Object.assign(patch, { unitPrice: nomiU, base: baseAmount(KIND_NOMI, patch.people, S(), nomiU) });
            }
            if (isReg) {
              const u = Number(regUnit.value());
              if (!(u > 0)) { toast('1人の料金を入れてください', 'err'); return; }
              Object.assign(patch, { unitPrice: u, base: baseAmount(KIND_REGULAR, patch.people, S(), u) });
            }
            if (isEv) {
              const endAt = evEnd.endAt();
              if (unitEv) {
                const u = Number(unit.value());
                if (!(u > 0) || !endAt) { toast('1人の単価と終わりの予定（時間か終了時刻）を入れてください', 'err'); return; }
                const adj = eventPeople(v) - Number(v.basePeople); // −／＋で足し引きした人数
                Object.assign(patch, { unitPrice: u, basePeople: patch.people - adj, base: patch.people * u, endAt });
              } else {
                if (!(Number(evAmt.value) > 0) || !endAt) { toast('金額と終わりの予定（時間か終了時刻）を入れてください', 'err'); return; }
                Object.assign(patch, { base: Number(evAmt.value), endAt });
              }
            }
            close();
            const keys = Object.keys(patch);
            const before = pick(v, keys), after = { ...patch };
            if (isNomi) { // ノンアルは追加（ノンアル）で持つ。端末の最新の追加に合わせて直す
              const cur = (await app.store.getRow('visits', v.id)) || v;
              const extras = withNonAlc(cur.extras, nomiU, na, uuid, nowIso());
              if (extras !== cur.extras) patch.extras = extras;
              before.nonAlc = nonAlcCount(cur);
              after.nonAlc = na;
            }
            await saveVisit(v, patch, { type: '組を直す', reason: '', before, after });
            toast('直しました');
          }
        }, '保存'))
    ]);
  }

  // ===== 読み込み =====
  root.append(h('section', { class: 'page store' }, h('div', { class: 'store-grid' }, entry, area)));

  // スクロールの途中（指で動かしている・慣性で動いている）は描き直さず、止まってから描く
  // （作り直すと、性能の低いタブレットではスクロールが止まったり、一番上に戻ったりするため）
  // 指で触っている間と、指を離したあとも慣性で動いている間（3秒以内で、0.3秒以内に scroll があった）だけ待つ
  let touching = false, lastTouch = 0, lastScroll = 0, idleTimer = null, ignoreScrollUntil = 0;
  const pending = new Set();
  const scrolling = () => touching || (Date.now() - lastTouch < 3000 && Date.now() - lastScroll < 300);
  area.addEventListener('scroll', () => { if (Date.now() > ignoreScrollUntil) lastScroll = Date.now(); }, { capture: true, passive: true }); // 描き直しで位置を戻したときの scroll は数えない
  area.addEventListener('touchstart', () => { touching = true; lastTouch = Date.now(); }, { passive: true });
  const touchEnd = () => { touching = false; lastTouch = Date.now(); };
  area.addEventListener('touchend', touchEnd, { passive: true });
  area.addEventListener('touchcancel', touchEnd, { passive: true });
  function whenIdle(fn) {
    if (!scrolling()) return fn();
    pending.add(fn);
    if (idleTimer) return;
    idleTimer = setInterval(() => {
      if (scrolling()) return;
      clearInterval(idleTimer);
      idleTimer = null;
      const fns = [...pending];
      pending.clear();
      fns.forEach(f => f());
    }, 250);
  }

  async function load() {
    st.all = await app.store.listRows('visits', addDays(day(), -3), day()); // 前の営業日に店内に残った組も出す（今日の組と、店内の組だけ）
    st.all = st.all.filter(v => v.bizDate === day() || v.status === ST_IN);
    st.events = await app.store.listRows('events', day(), day());
    whenIdle(paintPanes);
    whenIdle(paintDetail);
    if (st.kind === KIND_EVENT) paintEventBox();
  }

  const offChange = app.sync.onChange(t => { if (t === 'visits' || t === 'events') load(); });
  const timer = setInterval(() => { whenIdle(paintPanes); if (panel && !document.activeElement?.matches('input, select')) whenIdle(paintDetail); }, 15e3);
  // ほかの端末（店長のスマホなど）の変更を取り込む。開きっぱなしの端末が古いままにならないように
  const pullAll = () => Promise.all([app.sync.pull('visits', addDays(day(), -3), day()), app.sync.pull('events', day(), day())]).catch(() => {});
  const pullTimer = setInterval(pullAll, 30e3);
  const onVisible = () => { if (!document.hidden) pullAll(); };
  document.addEventListener('visibilitychange', onVisible);
  paintEntry();
  load();
  pullAll();
  return () => { closeMenu?.(); offChange(); clearInterval(timer); clearInterval(idleTimer); clearInterval(pullTimer); document.removeEventListener('visibilitychange', onVisible); };
}
