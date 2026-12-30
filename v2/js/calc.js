// 来客・会計・レジの計算（画面から切り離して、テストできるようにしておく）
//
// 数え方
// - 組の合計 = 基本の金額（入店のときに決まる）＋ 追加の合計
// - 受け取りは何回でも（割り勘・併用）。合計に達したら退店
// - 売上・来客数に数えるのは「退店」した組だけ。店内の組の合計は「見込み」
// - あるはずの現金 = 開店時のレジの現金 ＋ 今日の現金売上 ＋ 入金 − 出金 − 回収（オーナーがレジから抜いた分）
//   回収は支出ではない（仕入れにも月次にも入れない）。レジの現金からだけ引く
// - 出金は「出した額 → 内訳」（仕入れ・スタッフへの支払い・小口へ・レジに戻す）。レジから減るのは 出した額 − レジに戻した分
// - 小口現金はレジとは別に数える（あるはずの現金にも月次にも混ぜない）

export const KIND_NOMI = '飲み放題';
export const KIND_TANPIN = '単品';
export const KIND_EVENT = 'イベント';
export const KIND_REGULAR = '常連'; // 1人の料金（設定 regularPrices）×人数。時間と延長は飲み放題と同じ。売上は支払い方法で数える
export const KINDS = [KIND_NOMI, KIND_REGULAR, KIND_TANPIN, KIND_EVENT];
export const REGULAR_PRICES = [1500, 2000, 2500]; // 設定がないとき（古いGAS）の常連の料金のボタン
// 飲み放題のプラン（1人の料金）。ボタンは固定（設定で変えられるようにするのは今後の検討。2026-12-15 林）。「その他」は手打ち
// 名前・延長の料金は、お店のメニュー（2026-12-20）のとおり。延長は「閉店まで」と「閉店まで1時間以内」の2つ（1人の料金）
export const PLANS = [
  { id: 'basic', name: 'ベーシックプラン', short: 'ベーシック', price: 4000, ext: 3000, extHour: 1500 },
  { id: 'okame', name: 'お香芽プラン', short: 'お香芽プラン', price: 3000, ext: 2000, extHour: 1000 }
];
export const NOMI_PLANS = PLANS.map(p => p.price);
export const PLAN_NAMES = Object.fromEntries(PLANS.map(p => [p.price, p.short])); // 料金のボタンに添える名前
export const NOMI_NONALC_PRICE = 3000; // ノンアルの人の料金。上のプラン（4,000円など）でも、飲まない人はこの料金
export const METHODS = ['現金', 'キャッシュレス', 'ポイント'];
export const ST_IN = '店内';
export const ST_OUT = '退店';
export const ST_DEL = '削除';
export const MOVE_IN = '入金';
export const MOVE_OUT = '出金';
export const MOVE_COLLECT = '回収';
export const MOVE_PETTY_PAY = '小口から払う'; // レジは変わらない。内訳（仕入れ・スタッフへの支払い）は出金と同じく写す
export const MOVE_PETTY_BACK = '小口からレジへ'; // レジに入る（入金と同じ向き）
// 出金の内訳の種類
export const LINE_BUY = '仕入れ';
export const LINE_STAFF = 'スタッフ';
export const LINE_PETTY = '小口';
export const LINE_BACK = '戻す';
export const LINE_KINDS = [LINE_BUY, LINE_STAFF, LINE_PETTY, LINE_BACK];
export const EXTRA_ADD = '追加';
export const EXTRA_EXT = '延長';
// イベントの卓の −／＋（delta：±1。金額は0で、基本の金額＝人数×単価を計算し直す）
// 違う単価で足した人：delta＝人数・unit＝その人の単価・amount＝（その単価 − イベントの単価）×人数。基本の金額は全員分をイベントの単価で数え、差額をここで足し引きする（GASは 合計＝基本＋追加 なので変えずに済む）
export const EXTRA_PEOPLE = '人数';
// 飲み放題の上のプランの組にいるノンアルの人（count：人数・unit：ノンアルの料金・amount：−（プラン − ノンアルの料金）×人数）。1組に1件（直すときは同じIDで上書き）
// 基本の金額は 人数×プランのまま、この追加で差額を引く（GASは 合計＝基本＋追加 で計算するので、GASを変えずに済む）
export const EXTRA_NONALC = 'ノンアル';
// 卓の追加の種類（注文の種類。追加の記録の cat）。前の版の追加（種類なし）は「その他」として数える
export const ORDER_OTHER = 'その他';
export const ORDER_KINDS = ['キャストドリンク', 'ビール', '日本酒', 'その他飲食', ORDER_OTHER];
// 単品メニュー（ウイスキー・ジンなど）：写真のメニューから選ぶ。金額のボタンは使わない（品ごとの価格）。記録は cat「単品メニュー」・name（品名）・menuId（品のID）。1杯ずつ
export const ORDER_MENU = '単品メニュー';
export const ORDER_ROWS = ['キャストドリンク', 'ビール', '日本酒', 'その他飲食', ORDER_MENU, ORDER_OTHER]; // 分析・月次で並べる順（GASの ORDER_ROWS と同じ）
export const ORDER_PRICES = [500, 800, 1000]; // 設定がないとき（古いGAS）の金額のボタン

const n = v => Number(v) || 0;
const yen = v => '¥' + Math.round(n(v)).toLocaleString('ja-JP');
const isInt = v => Number.isInteger(Number(v)) && v !== '' && v != null;

// ===== 組 =====

/** 名前が空のときの当日の通し番号（削除した組も数えて、番号を使い回さない） */
export function nextNo(allVisitsOfDay) {
  return allVisitsOfDay.reduce((m, v) => Math.max(m, n(v.no)), 0) + 1;
}

export function label(v) {
  return v.name ? v.name : `${v.no}組目`;
}

/**
 * イベントの金額は「人数 × 1人の単価」（unitPrice）。入店のときの人数（basePeople）に、卓の −／＋（人数の追加）を足したのが今の人数
 * 2台で同時に押しても、追加と同じくIDごとに合わせるので狂わない（GASの recomputeVisit_ と同じ式）
 * 前の版のイベント（単価なし）は、入れた合計の金額のまま
 */
export const isUnitEvent = v => v.kind === KIND_EVENT && n(v.unitPrice) > 0 && v.basePeople !== '' && v.basePeople != null;
export function eventPeople(v) {
  if (!isUnitEvent(v)) return n(v.people);
  return Math.max(0, n(v.basePeople) + live(v.extras).filter(x => x.type === EXTRA_PEOPLE).reduce((a, x) => a + n(x.delta), 0));
}
/** 違う単価で足した人（イベント） */
export const isOtherUnit = x => x.type === EXTRA_PEOPLE && n(x.unit) > 0;
export const otherUnitPeople = v => live(v.extras).filter(isOtherUnit).reduce((a, x) => a + n(x.delta), 0);
/** 違う単価の人を足す記録 */
export const otherUnitExtra = (eventUnit, unit, count) => ({ type: EXTRA_PEOPLE, delta: n(count), unit: n(unit), amount: (n(unit) - n(eventUnit)) * n(count) });
/** イベントの単価を変えたとき：違う単価で足した人の金額が変わらないよう、差額を計算し直す */
export const rebaseUnit = (extras, eventUnit) => (extras || []).map(x => (x && !x.del && isOtherUnit(x) ? { ...x, amount: (n(x.unit) - n(eventUnit)) * n(x.delta) } : x));
/** 単価のイベントなら、人数と基本の金額を計算し直す（保存の前に足す） */
export function unitFix(v) {
  if (!isUnitEvent(v)) return {};
  const people = eventPeople(v);
  return { people, base: people * n(v.unitPrice) };
}
/** 常連の1人の料金。前の版のGAS（1人の単価の列がない）で消えていたら、基本の金額÷人数 */
export function regularUnit(v) {
  if (n(v.unitPrice) > 0) return n(v.unitPrice);
  return n(v.people) ? Math.round(n(v.base) / n(v.people)) : 0;
}
/** 飲み放題の1人の料金（プラン）。前の版の組（プランの記録なし）は、基本の金額÷人数 */
export function nomiUnit(v, s) {
  if (n(v.unitPrice) > 0) return n(v.unitPrice);
  return n(v.people) ? Math.round(n(v.base) / n(v.people)) : n(s?.nomiPrice);
}
/** 延長の料金を決めるプラン：3,000円より高ければベーシック、それ以外（常連・ほかの金額も）はお香芽プラン */
export const planOf = (v, s) => (v.kind === KIND_NOMI && nomiUnit(v, s) > PLANS[1].price ? PLANS[0] : PLANS[1]);
/** 卓の種類の表示：飲み放題は、料金がプランと同じならプランの名前 */
export function kindLabel(v, s) {
  const p = v.kind === KIND_NOMI && PLANS.find(x => x.price === nomiUnit(v, s));
  return p ? p.short : v.kind;
}
/** ノンアルの人数（飲み放題の上のプランの組だけ） */
export const nonAlcCount = v => live(v.extras).filter(x => x.type === EXTRA_NONALC).reduce((a, x) => a + n(x.count), 0);
/** ノンアルを出すか：飲み放題で、プランがノンアルの料金より高いとき */
export const canNonAlc = unit => n(unit) > NOMI_NONALC_PRICE;
/** ノンアルで引く額（1人あたり）＝ プラン − ノンアルの料金 */
export const nonAlcDiscount = unit => Math.max(0, n(unit) - NOMI_NONALC_PRICE);
/**
 * ノンアルの人数を決めた追加の配列を返す。同じ組の前のノンアルは同じIDで上書きし、0人なら消した印を付ける
 * プランがノンアルの料金以下なら、ノンアルはなし（0人）
 */
export function withNonAlc(extras, unit, count, mkId, at) {
  const c = canNonAlc(unit) ? Math.max(0, Math.floor(n(count))) : 0;
  const arr = extras || [];
  const cur = arr.find(x => x && !x.del && x.type === EXTRA_NONALC);
  const rec = { type: EXTRA_NONALC, count: c, unit: NOMI_NONALC_PRICE, amount: -nonAlcDiscount(unit) * c };
  if (cur) return arr.map(x => (x === cur ? (c ? { ...x, ...rec } : { ...x, del: true }) : (x && !x.del && x.type === EXTRA_NONALC ? { ...x, del: true } : x)));
  return c ? [...arr, { id: mkId(), ...rec, at }] : arr;
}
/** 飲み放題の入店の金額 ＝ 人数×プラン − ノンアルの差額×ノンアルの人数 */
export function nomiAmount(people, unit, nonAlc = 0) {
  return n(people) * n(unit) - nonAlcDiscount(unit) * (canNonAlc(unit) ? Math.min(n(nonAlc), n(people)) : 0);
}

/** 明細の「¥5,000 × 22人」（イベント）・「常連 ¥2,000 × 3人」・「¥4,000 × 5人 ＋ ノンアル ¥3,000 × 1人」（飲み放題は3,000円のプランなら空） */
export function unitLabel(v, s) {
  if (v.kind === KIND_REGULAR) return `常連 ${yen(regularUnit(v))} × ${n(v.people)}人`;
  if (v.kind === KIND_NOMI) {
    const u = nomiUnit(v, s), na = nonAlcCount(v);
    if (!(n(v.unitPrice) > 0) || (u === NOMI_NONALC_PRICE && !na)) return '';
    const drink = n(v.people) - na;
    if (!na) return `${yen(u)} × ${n(v.people)}人`;
    return (drink > 0 ? `${yen(u)} × ${drink}人 ＋ ` : '') + `ノンアル ${yen(NOMI_NONALC_PRICE)} × ${na}人`;
  }
  if (!isUnitEvent(v)) return '';
  const other = live(v.extras).filter(isOtherUnit), main = eventPeople(v) - otherUnitPeople(v);
  return [main || !other.length ? `${yen(v.unitPrice)} × ${main}人` : '', ...other.map(x => `${yen(x.unit)} × ${n(x.delta)}人`)].filter(Boolean).join(' ＋ ');
}

/** 入店のときの基本の金額。飲み放題＝人数×プラン（amount にプラン。なければ設定の料金）、イベント＝団体の合計（人数×単価。amount に合計）、常連＝人数×1人の料金（amount に1人の料金）、単品＝0円 */
export function baseAmount(kind, people, s, amount = 0) {
  if (kind === KIND_NOMI) return n(people) * (n(amount) > 0 ? n(amount) : n(s.nomiPrice));
  if (kind === KIND_REGULAR) return n(people) * n(amount);
  if (kind === KIND_EVENT) return n(amount);
  return 0;
}

/**
 * 追加（extras）と受け取り（pays）は、1件ごとにIDを持つ。消すときは配列から外さず、del の印を付ける
 * （GASは2台からの送信をIDごとに合わせるので、外すと、もう片方の端末の古い写しで復活してしまうため）
 */
export const live = arr => (arr || []).filter(x => x && !x.del);
export const liveExtras = v => live(v.extras);
export const livePays = v => live(v.pays);
/** 消す：印を付けた新しい配列 */
export const markDeleted = (arr, id) => (arr || []).map(x => (x.id === id ? { ...x, del: true } : x));
export const markAllDeleted = arr => (arr || []).map(x => ({ ...x, del: true }));

export const extrasTotal = v => liveExtras(v).reduce((a, x) => a + n(x.amount), 0);
/** 追加・延長だけの合計（ノンアルと、違う単価の人の差額は入れない。カードの「追加 ¥○」用） */
export const addsTotal = v => liveExtras(v).filter(x => x.type !== EXTRA_NONALC && x.type !== EXTRA_PEOPLE).reduce((a, x) => a + n(x.amount), 0);
export const total = v => n(v.base) + extrasTotal(v);
export const paidTotal = v => livePays(v).reduce((a, p) => a + n(p.amount), 0);
export const remaining = v => Math.max(0, total(v) - paidTotal(v));
export const overpaid = v => Math.max(0, paidTotal(v) - total(v));

/** 受け取りを支払い方法ごとに足す（スプシの列 現金・キャッシュレス・ポイント） */
export function methodSums(pays) {
  const sum = m => live(pays).filter(p => p.method === m).reduce((a, p) => a + n(p.amount), 0);
  return { cash: sum('現金'), cashless: sum('キャッシュレス'), point: sum('ポイント') };
}

/**
 * 受け取る。input が空なら残りの全額。
 * - 現金で残りより多ければ、残りだけ受け取ってお釣りを出す
 * - キャッシュレス・ポイントで残りより多い金額は受け付けない
 * - 残りが0円なら、受け取らずに退店（0円の組）
 * @returns {{ok: boolean, error?: string, pay?: {method: string, amount: number}|null, change?: number, finished?: boolean}}
 */
export function receive(v, method, input) {
  if (overpaid(v) > 0) return { ok: false, error: `受け取り済みが合計より ${yen(overpaid(v))} 多くなっています。受け取りを消して直してください。` };
  const rem = remaining(v);
  if (rem === 0) return { ok: true, pay: null, change: 0, finished: true };
  const raw = input === '' || input == null ? rem : Number(input);
  if (!isInt(raw) || raw <= 0) return { ok: false, error: '金額を入れてください。' };
  if (raw > rem && method !== '現金') return { ok: false, error: `残り（${yen(rem)}）より多い金額です。` };
  const amount = Math.min(raw, rem);
  return { ok: true, pay: { method, amount }, change: raw - amount, finished: amount >= rem };
}

/** 精算済みの組の支払いの表示：「キャッシュレス ¥7,000 ＋ 現金 ¥3,500」 */
export function payLabel(v) {
  const pays = livePays(v);
  return pays.length ? pays.map(p => `${p.method} ${yen(p.amount)}`).join(' ＋ ') : '0円';
}

/**
 * 延長：選んだ人数だけにかける。金額＝1人の延長料金×人数。卓の時間は、1人でも延長すれば延びる
 * 前の版の延長（人数の記録がない）は、卓の全員にかけた分
 */
export function extensionExtra(x, count) {
  const c = Math.max(1, Math.floor(n(count)));
  return { type: EXTRA_EXT, label: x.label, unit: n(x.price), count: c, amount: n(x.price) * c, minutes: n(x.minutes) };
}

/** 閉店の時刻（25時）。営業日の翌日の1時 */
export const closeAt = bizDate => {
  const [y, m, d] = bizDate.split('-').map(Number);
  return `${new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)}T01:00:00+09:00`;
};
/**
 * プランの延長。which：'close'＝閉店（25時）まで／'hour'＝閉店まで1時間以内（今の終わりか今の時刻の遅いほうから1時間。25時を越えない）
 * until：この時刻まで。minutes は、until を知らない前の版の端末のため（この延長で延びた分）
 */
export function planExtension(v, s, which, count, { now = new Date() } = {}) {
  const plan = planOf(v, s); // ノンアルの人も、卓のプランと同じ料金（2026-12-20 林）
  const end = Date.parse(v.inAt) + nomiMinutes(v, s) * 60e3, close = Date.parse(closeAt(v.bizDate));
  const until = which === 'hour' ? Math.max(end, Math.min(close, Math.max(end, now.getTime()) + 3600e3)) : Math.max(end, close);
  const label = `延長（${which === 'hour' ? '1時間以内' : '閉店まで'}）`;
  return { ...extensionExtra({ label, price: which === 'hour' ? plan.extHour : plan.ext, minutes: Math.ceil((until - end) / 60e3) }, count), until: new Date(until + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00' };
}

/** 追加の種類。前の版の追加（種類なし）・知らない種類は「その他」 */
export function orderKind(x) {
  return ORDER_ROWS.includes(x?.cat) ? x.cat : ORDER_OTHER;
}

/** その種類の金額のボタン（設定 orderPrices。GASが古くて設定がないときは、前の追加のボタン quickAdds） */
export function orderPrices(s, kind) {
  const p = s?.orderPrices?.[kind];
  if (Array.isArray(p)) return p;
  return Array.isArray(s?.quickAdds) ? s.quickAdds : ORDER_PRICES;
}

/** 卓に足す追加。名前は「その他」のときだけ（空なら名前なし＝明細は「その他」） */
export function orderExtra(kind, amount, name = '') {
  const cat = ORDER_KINDS.includes(kind) ? kind : ORDER_OTHER;
  const nm = cat === ORDER_OTHER ? String(name || '').trim().slice(0, 20) : '';
  return { type: EXTRA_ADD, cat, ...(nm ? { name: nm } : {}), amount: n(amount) };
}

/** 単品メニューの品を卓に足す記録（1杯分） */
export const menuExtra = item => ({ type: EXTRA_ADD, cat: ORDER_MENU, name: String(item.name || '').slice(0, 40), menuId: item.id, amount: n(item.price) });

/** 精算済みの組の単品メニューを、品ごとに数える（売上の多い順）：[{ id, name, amount, count }]。品名は新しい記録のもの */
export function menuSums(visits) {
  const map = new Map();
  (visits || []).filter(v => v.status === ST_OUT).forEach(v => liveExtras(v).forEach(x => {
    if (x.type !== EXTRA_ADD || x.cat !== ORDER_MENU) return;
    const id = x.menuId || x.name;
    const o = map.get(id) || { id, name: x.name, at: '', amount: 0, count: 0 };
    o.amount += n(x.amount);
    o.count += 1;
    if (String(x.at || '') >= o.at) { o.name = x.name; o.at = String(x.at || ''); }
    map.set(id, o);
  }));
  return [...map.values()].map(({ at, ...o }) => o).sort((a, b) => b.amount - a.amount || b.count - a.count);
}

/**
 * 単品メニューの品：はじめの品（menu/menu.json）に、店長が直した分（表 menu の行。同じIDで上書き・新しいIDは足した品）を重ねる
 * 写真：行の image が空なら、はじめの品の写真。'none' は写真なし（グラスの絵）。'data:' は店長が入れた写真
 * @returns {{id: string, label: string, label_en: string, items: object[], removed: object[]}[]} 分類ごと。消した品は removed
 */
export function buildMenu(base, rows) {
  const items = new Map();
  (base?.categories || []).forEach(c => (c.items || []).forEach((it, i) => items.set(it.id, {
    id: it.id, category: c.id, name: it.name, nameEn: it.name_en || '', price: n(it.price), order: (i + 1) * 10, status: '有効', firstPhoto: it.image ? `./menu/${it.image}` : ''
  })));
  (rows || []).forEach(r => {
    const cur = items.get(r.id) || { id: r.id, firstPhoto: '' };
    const has = k => r[k] !== undefined && r[k] !== null && r[k] !== '';
    const next = { ...cur, status: r.status || '有効' };
    ['category', 'name', 'order'].forEach(k => { if (has(k)) next[k] = r[k]; });
    if (r.nameEn != null) next.nameEn = r.nameEn;
    if (has('price')) next.price = n(r.price);
    next.image = r.image || '';
    items.set(r.id, next);
  });
  const all = [...items.values()].map(it => ({ ...it, photo: it.image === 'none' ? '' : (String(it.image || '').startsWith('data:image/') ? it.image : it.firstPhoto) }));
  const cats = base?.categories || [];
  const catOf = it => (cats.some(c => c.id === it.category) ? it.category : cats[cats.length - 1]?.id);
  return cats.map(c => {
    const mine = all.filter(it => catOf(it) === c.id).sort((a, b) => n(a.order) - n(b.order) || String(a.id).localeCompare(String(b.id)));
    return { id: c.id, label: c.label, label_en: c.label_en, items: mine.filter(it => it.status !== ST_DEL), removed: mine.filter(it => it.status === ST_DEL) };
  });
}

/** 精算済みの組の追加を、種類ごとに数える：{ 種類: { amount, count } }（取り消した追加は数えない） */
export function orderSums(visits) {
  const out = Object.fromEntries(ORDER_ROWS.map(k => [k, { amount: 0, count: 0 }]));
  (visits || []).filter(v => v.status === ST_OUT).forEach(v => liveExtras(v).forEach(x => {
    if (x.type !== EXTRA_ADD) return;
    const o = out[orderKind(x)];
    o.amount += n(x.amount);
    o.count += 1;
  }));
  return out;
}

/** 追加・延長の明細の名前：「ビール」「その他」「花束」（その他で名前を入れたとき）「延長2時間 ×3人」 */
export function extraLabel(x) {
  if (x.type === EXTRA_ADD) return [ORDER_OTHER, ORDER_MENU].includes(orderKind(x)) ? (x.name || orderKind(x)) : x.cat;
  if (x.type === EXTRA_NONALC) return `ノンアル ×${n(x.count)}人`;
  if (x.type === EXTRA_PEOPLE) return `人数の追加（1人 ${yen(x.unit)}） ×${n(x.delta)}人`;
  if (x.type !== EXTRA_EXT) return '追加';
  return `${x.label || '延長'}` + (n(x.count) > 0 ? ` ×${n(x.count)}人` : '');
}

/**
 * 足したものの表示：同じ追加（種類・名前・金額が同じ）は1行にまとめる（記録は1杯ずつのまま。月次の件数と2台の同時入力が狂わないように）
 * 延長と、違う単価で足した人は1件ずつ。人数（イベントの −／＋）とノンアルは出さない（金額の行に出す）。並びは最初に足した順
 * @returns {{key: string, x: object, items: object[], count: number, unit: number, amount: number, add: boolean}[]}
 */
export const extraKey = x => (x.type === EXTRA_ADD ? `追加|${orderKind(x)}|${extraLabel(x)}|${n(x.amount)}` : `id|${x.id}`);
export function groupExtras(v) {
  const map = new Map();
  for (const x of liveExtras(v)) {
    if ((x.type === EXTRA_PEOPLE && !isOtherUnit(x)) || x.type === EXTRA_NONALC) continue;
    const k = extraKey(x);
    const g = map.get(k) || { key: k, x, items: [], count: 0, unit: n(x.amount), amount: 0, add: x.type === EXTRA_ADD };
    g.items.push(x); g.count += 1; g.amount += n(x.amount);
    map.set(k, g);
  }
  return [...map.values()];
}
/**
 * お客さんに見せる明細：入店の金額（プラン・イベント）と、足したもの。店の中だけの言葉（「常連」など）は出さない
 * 合計は必ず total(v) と同じ。人数×料金で説明できない金額（前の版の記録など）は、内訳なしの1行にする
 * @returns {{name: string, unit?: number, count?: number, suffix?: string, amount: number}[]}
 */
export function billLines(v, s) {
  const row = (name, unit, count, suffix) => ({ name, unit, count, suffix, amount: unit * count });
  const people = n(v.people);
  let base = [], want = n(v.base), name = v.kind;
  if (v.kind === KIND_NOMI) {
    const u = nomiUnit(v, s), na = nonAlcCount(v);
    name = (PLANS.find(p => p.price === u) || {}).name || KIND_NOMI;
    want += liveExtras(v).filter(x => x.type === EXTRA_NONALC).reduce((a, x) => a + n(x.amount), 0);
    base = [row(name, u, people - na, '名'), row('ノンアルコール', NOMI_NONALC_PRICE, na, '名')];
  } else if (v.kind === KIND_REGULAR) {
    name = KIND_NOMI;
    base = [row(name, regularUnit(v), people, '名')];
  } else if (isUnitEvent(v)) {
    const other = liveExtras(v).filter(isOtherUnit);
    want += other.reduce((a, x) => a + n(x.amount), 0);
    base = [row(name, n(v.unitPrice), eventPeople(v) - otherUnitPeople(v), '名'), ...other.map(x => row(name, n(x.unit), n(x.delta), '名'))];
  }
  base = base.filter(l => l.count);
  if (base.some(l => l.count < 0) || base.reduce((a, l) => a + l.amount, 0) !== want) base = want ? [{ name, amount: want }] : [];
  const map = new Map(); // 同じ料金の延長は1行にまとめる
  groupExtras(v).filter(g => !isOtherUnit(g.x)).forEach(g => {
    const x = g.x;
    if (g.add) return map.set(g.key, { ...row(extraLabel(x), g.unit, g.count, '') });
    const nm = x.label || EXTRA_EXT;
    if (!(n(x.count) > 0) || n(x.unit) * n(x.count) !== n(x.amount)) return map.set(g.key, { name: nm, amount: g.amount });
    const k = `延長|${nm}|${n(x.unit)}`, cur = map.get(k);
    map.set(k, row(nm, n(x.unit), n(x.count) + (cur ? cur.count : 0), '名'));
  });
  return [...base, ...map.values()];
}
export const QTY_MAX = 15; // 個数の選択肢（1〜15個。それより多く足したときは、その数まで出す）

/** 飲み放題の時間（延長を足した合計・分） */
export function nomiMinutes(v, s) {
  const ext = liveExtras(v).filter(x => x.type === EXTRA_EXT);
  const base = n(s.nomiMinutes) + ext.filter(x => !x.until).reduce((a, x) => a + n(x.minutes), 0);
  return Math.max(base, ...ext.filter(x => x.until).map(x => Math.round((Date.parse(x.until) - Date.parse(v.inAt)) / 60e3))); // 時刻まで延ばした延長は、いちばん遅い時刻まで
}

/**
 * 時間の状態。kind: ok=余裕 / lo=ラストオーダー（イベントは終了まぎわ）/ over=超過 / single=単品
 * - 飲み放題：入店から（時間＋延長）まで
 * - イベント：終了の予定時刻まで
 * - 単品：経過時間だけ
 */
export function timeState(v, s, now = new Date()) {
  const t = now.getTime();
  if (v.kind === KIND_TANPIN || (v.kind === KIND_EVENT && !v.endAt)) {
    return { kind: 'single', elapsed: Math.max(0, Math.floor((t - Date.parse(v.inAt)) / 60e3)) };
  }
  const end = v.kind === KIND_EVENT ? Date.parse(v.endAt) : Date.parse(v.inAt) + nomiMinutes(v, s) * 60e3;
  const left = Math.floor((end - t) / 60e3);
  return { kind: left < 0 ? 'over' : left <= n(s.lastOrderMinutes) ? 'lo' : 'ok', left };
}

/** カードの大きな文字（雛形どおり） */
export function timeText(v, st) {
  if (st.kind === 'single') return `経過 ${st.elapsed}分`;
  if (st.kind === 'over') return `${-st.left}分超過`;
  return v.kind === KIND_EVENT ? `終了まで${st.left}分` : `あと${st.left}分`;
}

// ===== その日の合計 =====

/** 売上に数える金額。ポイントを売上に含めない設定なら、ポイントで受け取った分を引く */
export function countedAmount(v, s) {
  return total(v) - (s.pointCountsAsSales === false ? methodSums(v.pays).point : 0);
}

export function daySummary(visits, s) {
  const done = visits.filter(v => v.status === ST_OUT);
  const inStore = visits.filter(v => v.status === ST_IN);
  const sum = (arr, f) => arr.reduce((a, v) => a + f(v), 0);
  const sales = sum(done, v => countedAmount(v, s));
  const guests = sum(done, v => n(v.people));
  const byKind = k => sum(done.filter(v => v.kind === k), v => countedAmount(v, s));
  const ms = done.reduce((a, v) => { const m = methodSums(v.pays); a.cash += m.cash; a.cashless += m.cashless; a.point += m.point; return a; }, { cash: 0, cashless: 0, point: 0 });
  return {
    sales, guests, groups: done.length, avg: guests ? Math.round(sales / guests) : 0,
    ...ms,
    nomi: byKind(KIND_NOMI), tanpin: byKind(KIND_TANPIN), event: byKind(KIND_EVENT), regular: byKind(KIND_REGULAR),
    inStore: inStore.length, inStorePeople: sum(inStore, v => n(v.people)), expected: sum(inStore, total)
  };
}

/** 割合（0〜100の整数） */
export const pct = (part, whole) => (whole ? Math.round(part / whole * 100) : 0);

// ===== レジ =====

const active = moves => (moves || []).filter(m => m.status !== ST_DEL);

/** 出金の内訳。前の版の出金（内訳なし）は、全額が1行の仕入れ */
export function moveLines(m) {
  if (Array.isArray(m.lines)) return m.lines.filter(l => l && !l.del);
  if (m.type === MOVE_OUT) return [{ id: 'old', kind: LINE_BUY, category: m.category, note: m.note, amount: n(m.amount) }];
  return [];
}
const linesSum = (m, kind) => moveLines(m).filter(l => l.kind === kind).reduce((a, l) => a + n(l.amount), 0);

/** レジの現金が増える（＋）・減る（−）額 */
export function registerEffect(m) {
  if (m.type === MOVE_IN || m.type === MOVE_PETTY_BACK) return n(m.amount);
  if (m.type === MOVE_OUT) return -(n(m.amount) - linesSum(m, LINE_BACK));
  if (m.type === MOVE_COLLECT) return -n(m.amount);
  return 0; // 小口から払う
}

/** 小口現金が増える（＋）・減る（−）額 */
export function pettyEffect(m) {
  if (m.type === MOVE_OUT) return linesSum(m, LINE_PETTY);
  if (m.type === MOVE_PETTY_PAY || m.type === MOVE_PETTY_BACK) return -n(m.amount);
  return 0;
}

/** 小口の残高に数える出し入れ（消したものを除き、数え始める日 from（設定 pettyCashFrom。空なら全部）から） */
export const pettyMoves = (moves, from = '') => active(moves).filter(m => !from || String(m.bizDate || '') >= from);

/** 小口現金の残高 ＝ 最初の残高（設定。数え始める日の朝の金額。入れるまでは0）＋ その日から入った分 − 出た分 */
export function pettyBalance(moves, start = 0, from = '') {
  return n(start) + pettyMoves(moves, from).reduce((a, m) => a + pettyEffect(m), 0);
}

/** 内訳の1行の表示：「仕入れ（飲食物・酒屋）」「スタッフへの支払い（一日ママ）」「小口へ」「レジに戻す」 */
export function lineLabel(l) {
  if (l.kind === LINE_BUY) return `仕入れ（${l.category === 'その他' ? `その他・${l.note || ''}` : [l.category, l.note].filter(Boolean).join('・')}）`;
  if (l.kind === LINE_STAFF) return `スタッフへの支払い（${l.name || ''}）`;
  if (l.kind === LINE_PETTY) return '小口へ';
  if (l.kind === LINE_BACK) return 'レジに戻す';
  return String(l.kind || '');
}

/** 内訳の確かめ。出した額と内訳の合計が合い、各行が埋まっていれば ok。diff＝出した額 − 内訳の合計 */
export function checkLines(amount, lines) {
  const ls = (lines || []).filter(l => l && !l.del);
  const sum = ls.reduce((a, l) => a + n(l.amount), 0);
  const diff = n(amount) - sum;
  let error = '';
  if (!isInt(amount) || n(amount) <= 0) error = '出した額を入れてください。';
  else if (!ls.length) error = '内訳を足してください。';
  else {
    for (const l of ls) {
      if (!isInt(l.amount) || n(l.amount) <= 0) { error = `${lineLabel(l)}の金額を入れてください。`; break; }
      if (l.kind === LINE_BUY && !l.category) { error = '仕入れの科目を選んでください。'; break; }
      if (l.kind === LINE_BUY && l.category === 'その他' && !String(l.note || '').trim()) { error = '仕入れ（その他）の内容を入れてください。'; break; }
      if (l.kind === LINE_STAFF && !String(l.name || '').trim()) { error = 'スタッフへの支払いの名前を入れてください。'; break; }
    }
    if (!error && diff !== 0) error = diff > 0 ? `内訳があと ${yen(diff)} 足りません。` : `内訳が ${yen(-diff)} 多いです。`;
  }
  return { sum, diff, ok: !error, error };
}

/** 出し入れの表示：「レジから出した：仕入れ（飲食物）・小口へ」「入金・オーナーの補充」「オーナーが回収（メモ）」 */
export function moveLabel(m) {
  if (m.type === MOVE_COLLECT) return 'オーナーが回収' + (m.note ? `（${m.note}）` : '');
  if (m.type === MOVE_OUT) return Array.isArray(m.lines) ? 'レジから出した：' + moveLines(m).map(lineLabel).join('・') : `出金・${purchaseLabel(m.category, m.note)}`;
  if (m.type === MOVE_PETTY_PAY) return '小口から払う：' + moveLines(m).map(lineLabel).join('・');
  if (m.type === MOVE_PETTY_BACK) return '小口からレジに戻す';
  return `入金・${m.reason || ''}`;
}

export function purchaseLabel(category, note) {
  return category === 'その他' ? `その他（${note || ''}）` : String(category || '');
}

/** 出し入れの入力の確認。問題がなければ空文字 */
export function validateMove({ type, amount, category, note }) {
  if (!isInt(amount) || Number(amount) <= 0) return '金額を入れてください。';
  if (type === MOVE_COLLECT) return ''; // 回収は金額だけ（メモは任意）
  if (type === MOVE_OUT && !category) return '科目を選んでください。';
  if (type === MOVE_OUT && category === 'その他' && !String(note || '').trim()) return 'その他の内容を入れてください。';
  return '';
}

/**
 * その日のレジ
 * - 開店時の現金：その日に手で入れた値があればそれ。なければ前の締めの「数えた現金」に、
 *   その締めのあとの出し入れ（閉店後や休みの日の補充など）を足したもの。前の締めがなければ「まだない」
 * - 入金・出金：その日の出し入れ。閉店したあとに入れた分は次の営業日に回す（until を渡したとき）
 * @param {{day: string, closings: object[], moves: object[], dayRow?: object, cashSales: number, until?: string}} p
 */
export function registerCalc({ day, closings, moves, dayRow, cashSales, until }) {
  const act = active(moves);
  let openCash = null, openFrom = 'none', carried = [];
  if (dayRow && dayRow.openCash !== '' && dayRow.openCash != null) {
    openCash = n(dayRow.openCash);
    openFrom = 'manual';
  } else {
    const prev = (closings || []).filter(c => c.bizDate < day && c.countedCash !== '' && c.countedCash != null)
      .sort((a, b) => b.bizDate.localeCompare(a.bizDate))[0];
    if (prev) {
      const after = act.filter(m => (m.bizDate > prev.bizDate && m.bizDate < day) || (m.bizDate === prev.bizDate && String(m.at) > String(prev.closedAt)));
      carried = after; // 前の締めのあとに入れた分（閉店後・休みの日の入金・回収など）。開店時の現金に入っている
      openCash = n(prev.countedCash) + after.reduce((a, m) => a + registerEffect(m), 0);
      openFrom = 'carry';
    }
  }
  const today = act.filter(m => m.bizDate === day && (!until || String(m.at) <= String(until)));
  const cashIn = today.filter(m => m.type === MOVE_IN || m.type === MOVE_PETTY_BACK).reduce((a, m) => a + n(m.amount), 0);
  const cashOut = today.filter(m => m.type === MOVE_OUT).reduce((a, m) => a - registerEffect(m), 0); // 出した額 − レジに戻した分
  const collected = today.filter(m => m.type === MOVE_COLLECT).reduce((a, m) => a + n(m.amount), 0);
  return { openCash, openFrom, carried, cashIn, cashOut, collected, expected: n(openCash) + n(cashSales) + cashIn - cashOut - collected };
}

/** 締めたあとに会計が変わったか */
export function closingIsStale(closing, summary) {
  if (!closing) return false;
  return n(closing.sales) !== summary.sales || n(closing.cash) !== summary.cash || n(closing.groups) !== summary.groups || n(closing.guests) !== summary.guests;
}

// ===== 過ぎた日の売上を、店長があとから足す・直す・取り消す =====
// 直せる範囲は今月と先月まで。足す・直すと、その日の締めの売上の内訳は自動で計算し直す（数えた現金は変えない）。
// 現金売上の増減は「あとから直した分」(lateAdjust) に積み、差額 = 数えた現金 − 新しいあるはずの現金

export const LATE_VERSION = '0.21.0'; // 「あとから直した分」の列と、直せる範囲の判定を持つGASの版
export const LATE_REASONS = ['打ち忘れ', '金額の間違い', '人数の間違い', '支払い方法の間違い', '二重に入れた', 'その他'];

/** 直せる最初の日 ＝ 先月の1日（today は今日の営業日 YYYY-MM-DD） */
export function lateEditStart(today) {
  let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1;
  if (m < 1) { y -= 1; m += 12; }
  return `${y}-${String(m).padStart(2, '0')}-01`;
}
/** 過ぎた日で、先月の1日以降か */
export const inLateRange = (date, today) => !!date && date < today && date >= lateEditStart(today);

/** 組の内容を、操作履歴に残す短い形にする（いつ・どの日の何を・いくら） */
export function lateSnap(v) {
  return { bizDate: v.bizDate, ...(v.no != null && v.no !== '' ? { no: n(v.no) } : {}), name: v.name || '', kind: v.kind, people: n(v.people), total: total(v), pays: livePays(v).map(p => ({ method: p.method, amount: n(p.amount) })) };
}

/**
 * 過ぎた日の組を足す・直すときの保存内容を作る（足すとき v は null）
 * input：{ kind, name, people, unit, total, pays: [{method, amount}], inAt }
 * - 合計金額 = 基本の金額 + 追加・延長。追加・延長はそのまま残し、基本の金額を「合計 − 追加・延長」にする
 * - 受け取りの合計は、合計金額と合っていること（退店した組なので）
 * - 人数×単価と合計がずれていたら、単価は持たない（人数×単価の計算に上書きされないように）
 * @returns {{ok: boolean, error?: string, patch?: object}}
 */
export function lateVisitPatch(v, input, s, mkId, nowStamp) {
  const kind = v ? v.kind : input.kind;
  const unitEv = !!v && isUnitEvent(v);
  const people = Number(input.people);
  const tot = Number(input.total);
  const extras = v ? extrasTotal(v) : 0;
  if (!KINDS.includes(kind)) return { ok: false, error: '種類を選んでください。' };
  if (!Number.isInteger(people) || people < (unitEv ? 0 : 1)) return { ok: false, error: '人数を入れてください。' };
  if (input.total === '' || input.total == null || !Number.isInteger(tot) || tot < 0) return { ok: false, error: '合計金額を入れてください（0円以上）。' };
  if (tot < extras) return { ok: false, error: `合計金額が、追加・延長の合計（${yen(extras)}）より小さくなっています。` };
  const pays = (input.pays || []).filter(p => p && !(p.amount === '' || p.amount == null));
  for (const p of pays) {
    if (!METHODS.includes(p.method)) return { ok: false, error: '支払い方法を選んでください。' };
    if (!Number.isInteger(Number(p.amount)) || Number(p.amount) <= 0) return { ok: false, error: '受け取りの金額を入れてください。' };
  }
  const paid = pays.reduce((a, p) => a + Number(p.amount), 0);
  if (paid !== tot) return { ok: false, error: paid < tot ? `受け取りがあと ${yen(tot - paid)} 足りません。` : `受け取りが ${yen(paid - tot)} 多いです。` };
  const unit = Number(input.unit) || 0;
  const hasUnit = kind === KIND_REGULAR || kind === KIND_EVENT || kind === KIND_NOMI;
  if (v == null && kind === KIND_REGULAR && !(unit > 0)) return { ok: false, error: '常連は、1人の料金を選んでください。' };
  // イベントは、1人の単価がなければ合計の金額だけで入れる
  const rebased = unitEv && unit > 0 ? rebaseUnit(v.extras, unit) : null; // 単価を変えても、違う単価で足した人の金額は変えない
  const exTot = rebased ? extrasTotal({ extras: rebased }) : extras;
  const consistent = hasUnit && unit > 0 && tot === people * unit + exTot;
  const patch = { name: String(input.name || '').trim(), people, base: tot - extras, total: tot };
  if (consistent && exTot !== extras) patch.extras = rebased;
  if (kind === KIND_REGULAR || kind === KIND_NOMI) patch.unitPrice = consistent ? unit : ''; // 飲み放題はプランの料金（合わなければ持たない＝基本の金額÷人数で出す）
  if (kind === KIND_EVENT) {
    if (consistent) {
      const adj = unitEv ? eventPeople(v) - n(v.basePeople) : 0; // −／＋で足し引きした人数
      Object.assign(patch, { unitPrice: unit, basePeople: people - adj, people, base: people * unit });
    } else Object.assign(patch, { unitPrice: '', basePeople: '' });
  }
  // 受け取り：同じなら触らない。違えば、前の受け取りに消した印を付けて、新しい受け取りを足す
  const same = v && (() => {
    const a = livePays(v).map(p => `${p.method}:${n(p.amount)}`).sort().join(',');
    const b = pays.map(p => `${p.method}:${Number(p.amount)}`).sort().join(',');
    return a === b;
  })();
  if (!same) {
    const at = (v && v.outAt) || input.inAt || nowStamp;
    patch.pays = [...markAllDeleted(v ? v.pays : []), ...pays.map(p => ({ id: mkId(), method: p.method, amount: Number(p.amount), at }))];
  }
  const finalPays = patch.pays || (v ? v.pays : []);
  Object.assign(patch, methodSums(finalPays));
  return { ok: true, patch };
}

/**
 * 締めたあとに売上が変わったときの、締めの直し。売上の内訳を今の記録から計算し直し、
 * あるはずの現金を現金売上の増減だけ動かして、差額を出し直す（数えた現金は変えない）。変わらなければ null
 */
export function lateClosingPatch(closing, sum) {
  if (!closing) return null;
  const keys = ['sales', 'guests', 'groups', 'cash', 'cashless', 'point', 'nomi', 'tanpin', 'event', 'regular'];
  if (!keys.some(k => n(closing[k]) !== n(sum[k]))) return null;
  const dCash = n(sum.cash) - n(closing.cash);
  const expected = n(closing.expectedCash) + dCash;
  return {
    ...Object.fromEntries(keys.map(k => [k, n(sum[k])])),
    expectedCash: expected, diff: n(closing.countedCash) - expected, lateAdjust: n(closing.lateAdjust) + dCash
  };
}

// ===== 勤怠 =====
export const ATT_FIXED = '固定';
export const ATT_OTHER = '手打ち';

/** 6.5 → 6時間30分 */
export function fmtHours(h) {
  const v = Number(h) || 0;
  return `${Math.floor(v)}時間` + (v % 1 ? '30分' : '');
}

/** 人件費：固定のスタッフは 勤務時間×時給＋（押した日だけ）交通費、ほかは手打ちの金額 */
export function attendanceCost(a) {
  return a.kind === ATT_OTHER ? n(a.amount) : Math.round(n(a.hours) * n(a.wage)) + n(a.transport);
}

/** 月の勤怠の集計：固定のスタッフは1人ずつ、ほかは1つにまとめる（スプシの月次と同じ分け方） */
export function attendanceSummary(rows) {
  const live = rows.filter(r => r.status !== ST_DEL);
  const fixed = new Map();
  for (const r of live.filter(x => x.kind !== ATT_OTHER)) {
    const k = r.staffId || r.name;
    const s = fixed.get(k) || { name: r.name, days: 0, hours: 0, transport: 0, transportDays: 0, cost: 0 };
    s.days += 1; s.hours += n(r.hours); s.transport += n(r.transport); s.transportDays += n(r.transport) ? 1 : 0; s.cost += attendanceCost(r);
    fixed.set(k, s);
  }
  const others = live.filter(x => x.kind === ATT_OTHER);
  return {
    fixed: [...fixed.values()],
    others: { count: others.length, names: [...new Set(others.map(o => o.name))], cost: others.reduce((a, o) => a + attendanceCost(o), 0) },
    total: live.reduce((a, r) => a + attendanceCost(r), 0)
  };
}

// ===== 仕入れ =====
export const PURCHASE_CATS = ['飲食物', '備品', 'その他'];

export function validatePurchase({ amount, category, note }) {
  if (!isInt(amount) || Number(amount) <= 0) return '金額を入れてください。';
  if (!PURCHASE_CATS.includes(category)) return '科目を選んでください。';
  if (category === 'その他' && !String(note || '').trim()) return 'その他の内容を入れてください。';
  return '';
}

export function purchaseSummary(rows) {
  const live = rows.filter(r => r.status !== ST_DEL);
  const by = Object.fromEntries(PURCHASE_CATS.map(c => [c, { count: 0, amount: 0, notes: [] }]));
  for (const r of live) {
    const c = by[r.category] ? r.category : 'その他';
    by[c].count += 1; by[c].amount += n(r.amount);
    if (c === 'その他' && r.note && !by[c].notes.includes(r.note)) by[c].notes.push(r.note);
  }
  return { by, total: live.reduce((a, r) => a + n(r.amount), 0) };
}
