// 分析（店長だけ）
// - 月次：GASが計算した数字（スプシの「月次」タブと同じ）。つながっているときだけ
// - 傾向：期間（今日・今週・今月・指定）の来客から、端末で計算する（雛形どおり）
import { h, put, toast, yen } from '../util.js';
import { addDays, dowOf } from '../bizday.js';
import { KINDS, ST_OUT, ST_DEL, total, pct, nomiMinutes, fmtHours, ORDER_ROWS, orderSums, menuSums } from '../calc.js';
import { seg } from '../ui.js';
import { fmtMD, monthLabel, monthNav, monthRange } from './common.js';

const JST_MS = 9 * 3600e3;
const hourOf = iso => { let x = new Date(Date.parse(iso) + JST_MS).getUTCHours(); if (x < 12) x += 24; return x; };
/** 卓の追加の種類ごとの売上と件数（月次と傾向で同じ形）。orders が null なら note を出す */
function ordersCard(orders, note) {
  const sec = h('section', { class: 'dcard' }, h('h2', {}, '卓の追加（種類ごと）'));
  if (!orders) { sec.append(h('div', { class: 'small muted2' }, note)); return sec; }
  const rows = ORDER_ROWS.map(k => [k, orders[k] || { amount: 0, count: 0 }]);
  const sum = rows.reduce((a, [, o]) => a + o.amount, 0), cnt = rows.reduce((a, [, o]) => a + o.count, 0);
  sec.append(
    h('div', { class: 'small muted2' }, `店内で卓に足した注文。合計 ${yen(sum)}・${cnt}件。延長と、入店のときの金額（飲み放題など）は入りません。前の版の追加（種類なし）は「その他」に数えます。`),
    ...rows.map(([k, o]) => h('div', { class: 'brow' },
      h('div', { class: 'brow-top' }, h('span', { class: 'grow' }, k), h('span', { class: 'pct' }, `${o.count}件`), h('b', { class: 'num amt' }, yen(o.amount))),
      h('div', { class: 'bar' }, h('div', { class: 'bar-in', style: { width: pct(o.amount, sum) + '%' } })))));
  return sec;
}

/** 単品メニューの品ごとの杯数と売上（月次と傾向で同じ形）。menu がないとき（古いGAS）は note を出す */
function menuCard(menu, note) {
  const sec = h('section', { class: 'dcard' }, h('h2', {}, '単品メニュー（品ごと）'));
  if (!menu || !menu.length) { sec.append(h('div', { class: 'small muted2' }, menu ? 'この期間の単品メニューは、まだありません。' : note)); return sec; }
  const sum = menu.reduce((a, o) => a + o.amount, 0), cnt = menu.reduce((a, o) => a + o.count, 0);
  sec.append(h('div', { class: 'small muted2' }, `合計 ${cnt}杯・${yen(sum)}。売上の多い順。`),
    ...menu.map(o => h('div', { class: 'brow' },
      h('div', { class: 'brow-top' }, h('span', { class: 'grow' }, o.name), h('span', { class: 'pct' }, `${o.count}杯`), h('b', { class: 'num amt' }, yen(o.amount))),
      h('div', { class: 'bar' }, h('div', { class: 'bar-in', style: { width: pct(o.amount, sum) + '%' } })))));
  return sec;
}

const signedPct = (a, b) => (b ? `${a >= b ? '+' : '−'}${Math.abs(Math.round((a - b) / b * 100))}%` : '—');

export function renderAna(root, app) {
  const today = app.bizDate();
  const st = { tab: '月次', month: today.slice(0, 7), period: '今月', from: today, to: today, data: null, err: '', loading: false, visits: [] };
  const head = h('div', { class: 'ana-head' });
  const body = h('div', { class: 'col-gap' });
  root.append(h('section', { class: 'page wide' }, head, body));

  function paintHead() {
    put(head,
      h('h1', { class: 'page-title' }, '分析'),
      seg(['月次', '傾向'], st.tab, t => { st.tab = t; paintHead(); st.tab === '月次' ? loadMonthly() : loadTrend(); }),
      h('span', { class: 'grow' }),
      st.tab === '月次'
        ? monthNav(st.month, m => { st.month = m; paintHead(); loadMonthly(); }, { max: today.slice(0, 7) })
        : seg(['今日', '今週', '今月', '指定'], st.period, p => { st.period = p; setPeriod(); paintHead(); loadTrend(); }));
    if (st.tab === '傾向' && st.period === '指定') {
      head.append(h('div', { class: 'inline-add range' },
        h('input', { class: 'input', type: 'date', value: st.from, onchange: e => { st.from = e.target.value; loadTrend(); } }),
        h('span', {}, '〜'),
        h('input', { class: 'input', type: 'date', value: st.to, onchange: e => { st.to = e.target.value; loadTrend(); } })));
    }
  }

  // ===== 月次 =====
  async function loadMonthly() {
    put(body, h('div', { class: 'empty' }, '読み込んでいます…（GASから月次を計算します）'));
    try {
      const r = await app.post('monthly', { month: st.month });
      paintMonthly(r.summary, r.prev);
    } catch (e) {
      put(body, h('div', { class: 'empty' }, '月次を読めませんでした。', h('div', { class: 'small' }, app.errorText(e)),
        h('button', { class: 'btn', onclick: loadMonthly }, 'もう一度')));
    }
  }

  // 目標までの残り：目標 − その月の確定した売上。見込み（まだ来ていない日のイベント）を入れた場合も小さく出す
  function goalLeft(s, t) {
    const left = t.monthlySales - s.sales;
    if (left <= 0) return h('div', { class: 'goal-left ok' }, left === 0 ? '目標に届きました' : `目標を ${yen(-left)} 上回りました`);
    const pend = Number(s.pendingExpected) || 0;
    return h('div', { class: 'goal-left' },
      h('div', { class: 'goal-big num' }, `目標まで あと ${yen(left)}`),
      pend > 0 ? h('div', { class: 'small muted2' }, left - pend > 0 ? `見込みを入れると あと ${yen(left - pend)}` : `見込みを入れると 目標を ${yen(pend - left)} 上回ります`) : null);
  }

  function paintMonthly(s, p) {
    const row = (k, v, cls = '') => h('div', { class: 'crow ' + cls }, h('span', {}, k), h('span', { class: 'num' }, v));
    const bars = (items, whole) => items.map(([k, v]) => h('div', { class: 'brow' },
      h('div', { class: 'brow-top' }, h('span', { class: 'grow' }, k), h('span', { class: 'pct' }, pct(v, whole) + '%'), h('b', { class: 'num amt' }, yen(v))),
      h('div', { class: 'bar' }, h('div', { class: 'bar-in', style: { width: pct(v, whole) + '%' } }))));
    const t = s.target;
    const noGuests = s.legacy || p.legacy; // 管理シートの月には来客数・組数の記録がない
    // 月の途中：売上はその日まで、固定費と店長報酬は1か月分
    const thisMonth = st.month === today.slice(0, 7);
    const upto = s.legacy ? Number((String(s.importedUntil || '').split('〜').pop() || '').slice(8, 10)) : Number(today.slice(8, 10));
    const partial = thisMonth && upto > 0 && upto < Number(monthRange(st.month)[1].slice(8, 10));
    const payItems = [['現金', s.cash], ['キャッシュレス', s.cashless], ['ポイント', s.point]];
    // 管理シートの団体売上は、支払い方法が分からない。アプリの月も、管理シートの形（月のタブ・突き合わせ）にそろえて、イベントは別に数える
    if (s.event) payItems.push([s.legacy ? '団体（支払い方法の記録なし）' : 'イベント（上の3つには含めません）', s.event]);
    const payWhole = payItems.reduce((a, [, v]) => a + v, 0);
    put(body,
      s.legacy ? h('div', { class: 'note' }, 'この月は、管理シートから取り込んだ数字です（「過去の月次」タブ）。') : null,
      h('div', { class: 'dash-top' },
        h('div', { class: 'dcard hero' },
          h('div', { class: 'hero-lab' }, `${monthLabel(s.month)}の売上`),
          h('div', { class: 'hero-big num' }, yen(s.sales)),
          h('div', { class: 'hero-sub' }, s.legacy ? '来客数・組数：記録なし' : `${s.groups}組・${s.guests}名` + (s.guests ? `　客単価 ${yen(s.avgPerGuest)}` : '')),
          h('div', { class: 'hero-note' }, `前月比 ${signedPct(s.sales, p.sales)}（前月 ${yen(p.sales)}）`)),
        h('div', { class: 'dcard' },
          h('div', { class: 'lab' }, '目標'),
          t.monthlySales ? [h('div', { class: 'small' }, `月の売上 ${yen(t.monthlySales)} の ${t.salesRate}%`),
            h('div', { class: 'bar' }, h('div', { class: 'bar-in', style: { width: Math.min(100, t.salesRate) + '%' } })),
            goalLeft(s, t)] : null,
          h('div', { class: 'small' }, s.legacy ? `1日の来客：記録なし（目標 ${t.dailyGuests}名）` : `1日の来客 平均 ${t.avgGuestsPerDay}名（目標 ${t.dailyGuests}名）`),
          h('div', { class: 'small' }, `団体・イベント ${t.events}組` + (t.monthlyEvents ? `（目標 ${t.monthlyEvents}件）` : '') + (s.plannedEvents ? `・予定 ${s.plannedEvents}件` : ''))),
        h('div', { class: 'dcard' },
          h('div', { class: 'lab' }, '差し引き'),
          h('div', { class: 'big30 num ' + (s.profit < 0 ? 'neg' : '') }, s.profit == null ? 'GASを0.7.0に' : yen(s.profit)), // 古いGASのときは、貼り替えを促す
          h('div', { class: 'small muted2' }, `売上 ${yen(s.sales)} − 支出 ${yen(s.expenses)}`),
          h('div', { class: 'small muted2' }, '支出に店長報酬を含みます'),
          partial ? h('div', { class: 'small warn' }, `${upto}日までの売上。固定費と店長報酬は1か月分`) : null)),
      h('div', { class: 'dash-two' },
        h('section', { class: 'dcard' }, h('h2', {}, '支払い方法'),
          h('div', { class: 'small muted2' }, '割合は、売上全体に対するものです。' + (s.legacy ? '' : 'イベントの支払い方法は、今日の画面で見られます。')),
          bars(payItems, payWhole)),
        h('section', { class: 'dcard' }, h('h2', {}, '種類'), s.legacy ? h('div', { class: 'small muted2' }, '管理シートには種類の内訳がありません（イベントのみ）。') : null,
          bars(KINDS.map(k => [k, s[{ '飲み放題': 'nomi', '常連': 'regular', '単品': 'tanpin', 'イベント': 'event' }[k]] || 0]).filter(([k, v]) => k !== '常連' || v), s.sales),
          s.regularGroups ? row('常連', `${s.regularGroups}組・${s.regularGuests}名・${yen(s.regular || 0)}`, 'strong') : null,
          s.regularGroups ? h('div', { class: 'small muted2' }, '常連の売上も、支払い方法（現金・キャッシュレス・ポイント）の中に入っています。入店の「常連」は2026年12月になくしました。') : null)),
      ordersCard(s.orders, s.legacy ? '管理シートには、追加の種類の内訳がありません。' : 'GASを0.23.0に貼り替えると出ます。'),
      s.legacy ? null : menuCard(s.menu, 'GASを0.24.0に貼り替えると出ます。'),
      h('div', { class: 'dash-two' },
        h('section', { class: 'dcard' }, h('h2', {}, '支出の内訳'),
          row('仕入れ', yen(s.purchaseTotal), 'strong'),
          Object.entries(s.purchases).map(([k, v]) => row('　' + k + (k === 'その他' && s.otherNotes.length ? `（${s.otherNotes.join('・')}）` : ''), yen(v))),
          row('固定費', yen(s.fixedTotal), 'strong'),
          Object.entries(s.fixed).map(([k, v]) => row('　' + k, yen(v))),
          row('人件費', yen(s.laborTotal), 'strong'),
          s.laborFixed.map(x => row(`　${x.name}` + (x.days ? `（${x.days}日・${fmtHours(x.hours)}${x.transport ? '・交通費' + yen(x.transport) : ''}）` : ''), yen(x.cost))),
          row('　人件費（その他）' + (s.laborOthers.names.length ? `（${s.laborOthers.names.join('・')}）` : ''), yen(s.laborOthers.cost)),
          row('店長報酬', yen(s.mgrFee || 0), 'strong'),
          row('支出の合計', yen(s.expenses), 'strong')),
        h('section', { class: 'dcard' }, h('h2', {}, '率と日数'),
          row('人件費率', s.laborRate + '%'),
          row('原価率（飲食物）', s.costRate + '%'),
          row('通常営業の1日平均（イベントを除く）', yen(s.normalDailyAvg)),
          row('営業日数', s.openDays + '日'),
          row('前月比（来客）', noGuests ? '記録なし' : signedPct(s.guests, p.guests)))),
      h('div', { class: 'row-between' },
        h('span', { class: 'small muted2' }, '運用開始日より前（試運転）の記録は数えていません。'),
        h('button', {
          class: 'btn', onclick: async e => {
            e.target.disabled = true;
            try { const r = await app.post('buildMonthlySheet'); toast(`スプシの「月次」を作り直しました（${r.months[0]}〜${r.months[r.months.length - 1]}）`); }
            catch (err) { toast(app.errorText(err), 'err'); }
            e.target.disabled = false;
          }
        }, 'スプシの「月次」を作り直す')));
  }

  // ===== 傾向 =====
  function setPeriod() {
    if (st.period === '今日') { st.from = st.to = today; }
    if (st.period === '今週') { const dow = new Date(today + 'T00:00:00Z').getUTCDay(); st.from = addDays(today, -((dow + 6) % 7)); st.to = today; }
    if (st.period === '今月') { st.from = monthRange(today.slice(0, 7))[0]; st.to = today; }
  }

  async function loadTrend() {
    if (st.from > st.to) [st.from, st.to] = [st.to, st.from];
    st.visits = await app.store.listRows('visits', st.from, st.to);
    paintTrend();
    app.sync.pull('visits', st.from, st.to).then(async () => { st.visits = await app.store.listRows('visits', st.from, st.to); if (st.tab === '傾向') paintTrend(); }).catch(() => {});
  }

  function paintTrend() {
    const s = app.settings;
    const done = st.visits.filter(v => v.status === ST_OUT);
    const all = st.visits.filter(v => v.status !== ST_DEL);
    const sales = done.reduce((a, v) => a + total(v), 0);
    const people = done.reduce((a, v) => a + (Number(v.people) || 0), 0);
    const stay = done.filter(v => v.outAt).map(v => (Date.parse(v.outAt) - Date.parse(v.inAt)) / 60e3);
    const over = done.filter(v => v.kind === '飲み放題' && v.outAt && (Date.parse(v.outAt) - Date.parse(v.inAt)) / 60e3 > nomiMinutes(v, s)).length;
    const hours = [18, 19, 20, 21, 22, 23, 24, 25];
    const hc = hours.map(x => all.filter(v => v.inAt && hourOf(v.inAt) === x).length);
    const hmax = Math.max(1, ...hc);
    const kinds = KINDS.map(k => [k, done.filter(v => v.kind === k).reduce((a, v) => a + total(v), 0)]).filter(([k, v]) => k !== '常連' || v);
    const byDay = {};
    done.forEach(v => { byDay[v.bizDate] = (byDay[v.bizDate] || 0) + total(v); });
    const dows = ['月', '火', '水', '木', '金', '土', '日'].map(w => {
      const days = Object.keys(byDay).filter(d => dowOf(d) === w);
      return [w, days.length ? Math.round(days.reduce((a, d) => a + byDay[d], 0) / days.length) : 0, days.length];
    });
    const dmax = Math.max(1, ...dows.map(x => x[1]));
    const tile = (label, value, note) => h('div', { class: 'dcard' }, h('div', { class: 'lab' }, label), h('div', { class: 'big30 num' }, value), h('div', { class: 'small muted2' }, note || ''));
    put(body,
      h('div', { class: 'small muted2' }, `${fmtMD(st.from)}〜${fmtMD(st.to)}・精算済みの組から計算${all.some(v => v.trial) ? '（試運転の記録も含みます）' : ''}`),
      h('div', { class: 'grid4' },
        tile('売上', yen(sales), `${done.length}組・${people}名`),
        tile('客単価', people ? yen(sales / people) : '—', '売上÷来客数'),
        tile('1組の平均人数', done.length ? (people / done.length).toFixed(1) + '名' : '—', stay.length ? `平均の滞在 ${Math.round(stay.reduce((a, b) => a + b, 0) / stay.length)}分` : ''),
        tile('飲み放題の時間超過', over + '組', '時間（延長を含む）を過ぎて退店した組')),
      h('div', { class: 'dash-two' },
        h('section', { class: 'dcard' }, h('h2', {}, '時間帯別の入店（組）'), h('div', { class: 'small muted2' }, '何時台に客が来ているか'),
          h('div', { class: 'hbars' }, hours.map((x, i) => h('div', { class: 'hbar' },
            h('b', { class: 'small' }, String(hc[i])),
            h('div', { class: 'hbar-in' + (hc[i] ? '' : ' zero'), style: { height: Math.max(4, Math.round(hc[i] / hmax * 120)) + 'px' } }),
            h('span', { class: 'small muted2' }, (x >= 24 ? x - 24 : x) + '時'))))),
        h('section', { class: 'dcard' }, h('h2', {}, '売上の内訳'),
          kinds.map(([k, v]) => h('div', { class: 'brow' },
            h('div', { class: 'brow-top' }, h('span', { class: 'grow' }, k), h('b', { class: 'num amt' }, yen(v))),
            h('div', { class: 'bar' }, h('div', { class: 'bar-in', style: { width: pct(v, sales) + '%' } })))))),
      ordersCard(orderSums(done)),
      menuCard(menuSums(done)),
      h('section', { class: 'dcard' }, h('h2', {}, '曜日別の平均（1日の売上）'),
        h('div', { class: 'hbars' }, dows.map(([w, v, n]) => h('div', { class: 'hbar' },
          h('b', { class: 'small' }, v ? yen(v) : ''),
          h('div', { class: 'hbar-in' + (v ? '' : ' zero'), style: { height: Math.max(4, Math.round(v / dmax * 120)) + 'px' } }),
          h('span', { class: 'small muted2' }, `${w}（${n}日）`))))),
      h('div', { class: 'small muted2' }, 'あとで足すもの：イベント別の売上、前年比。'));
  }

  setPeriod();
  paintHead();
  loadMonthly();
}
