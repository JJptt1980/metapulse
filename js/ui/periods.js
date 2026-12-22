/* 身體頁：性別選「女」才有的「經期」卡。記開始日、看估算表；體重圖背景會塗粉紅（charts.js） */
import { S, commit } from '../state.js';
import { h, fold, tip, toast } from './common.js';
import { localDate } from '../points.js';
import { normalizePeriod, newPeriodId, periodStats, predictNext } from '../periods.js';

const md = d => +d.slice(5, 7) + '/' + +d.slice(8);
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/** 內容＋一行摘要（自己重畫） */
function periodBody() {
  const wrap = h('div'), sumEl = h('div.small.num.one', { style: { marginTop: '2px' } });
  const draw = () => {
    S.periods = S.periods || [];
    const today = localDate(new Date());
    const st = periodStats(S.periods), next = predictNext(S.periods, today, 3);
    const dateIn = h('input', { type: 'date', value: today, max: today });
    const daysIn = h('input.num', { type: 'number', inputmode: 'numeric', min: '1', max: '15', value: String(st.days), style: { width: '64px' } });
    const add = h('button.pri', { type: 'button', onclick: () => {
      const d = dateIn.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return toast('日期不對', true);
      if (st.list.some(p => p.date === d)) return toast(md(d) + ' 已經記過了');
      S.periods.push(normalizePeriod({ id: newPeriodId(d), date: d, days: +daysIn.value }));
      commit(); toast('已記 ' + md(d) + ' 開始'); draw();
    } }, '記這天開始');
    const rows = st.list.slice(-6).reverse().map(p => {
      const del = h('button.link', { type: 'button', 'aria-label': '刪除 ' + md(p.date) }, '刪除');
      del.onclick = () => {
        if (del.dataset.armed) { S.periods = S.periods.filter(x => x.date !== p.date); commit(); toast('已刪除 ' + md(p.date)); draw(); return; }
        del.dataset.armed = '1'; del.textContent = '再按一次'; del.style.color = 'var(--bad, #c33)';
        setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = '刪除'; del.style.color = ''; } }, 3000);
      };
      return h('div.row', { style: { alignItems: 'center', padding: '4px 0' } },
        h('div.grow.num.one', md(p.date) + ' 開始・' + (p.days || st.days) + ' 天' + (p.days ? '' : '（平均）')), del);
    });
    const table = next.map(p => h('div.num.one', { style: { padding: '2px 0' } }, '約 ' + md(p.date) + '～' + md(addDays(p.date, p.days - 1))));
    sumEl.textContent = next.length ? '下次約 ' + md(next[0].date) + '・點開記錄' : '還沒記過・點開記錄';
    wrap.textContent = '';
    wrap.append(
      h('div.row', { style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        dateIn, h('span.small.mu', '來'), daysIn, h('span.small.mu', '天'), add),
      rows.length ? h('div', { style: { marginTop: '8px' } }, h('div.small.mu', '最近幾次'), ...rows) : h('div.small.mu', { style: { marginTop: '8px' } }, '還沒記過；來的那天按「記這天開始」。'),
      next.length ? h('div', { style: { marginTop: '8px' } }, h('div.small.mu.one', '估算下 3 次（每 ' + st.cycle + ' 天、' + st.days + ' 天）'), ...table) : null,
      tip('估算＝用你記的最近幾次算平均週期；記不到 2 次先用 28 天、每次 5 天。隔超過 45 天的那次（可能漏記）不算進平均。週期不規律時會差很多，只是參考，不是醫療判斷。',
        h('br'), '圖表頁體重圖的背景：粉紅＝經期，淡粉紅＝經前一週和預估。經前體重常因水分多 0.5～2 kg，看趨勢線就好。'),
    );
  };
  draw();
  return { wrap, sumEl, draw };
}

/** 身體頁的經期卡：跟體重計、注射卡一樣，點整行展開 */
export function periodCard() {
  const { wrap, sumEl, draw } = periodBody();
  // 右邊「記今天」：今天來就按一下（天數用平均）；記錯了點開刪掉（評審團 12-22）
  const today = localDate(new Date());
  const btn = h('button.link', { type: 'button', style: { whiteSpace: 'nowrap', flexShrink: 0, minWidth: '72px', minHeight: '44px', padding: '0 14px', border: '1.5px solid currentColor', borderRadius: '22px' },
    onclick: ev => {
      ev.preventDefault(); ev.stopPropagation();
      S.periods = S.periods || [];
      if (S.periods.some(p => p.date === today)) return toast('今天已經記過了');
      S.periods.push(normalizePeriod({ id: newPeriodId(today), date: today, days: periodStats(S.periods).days }));
      commit(); toast('已記今天開始・記錯了點開可以刪'); draw();
    } }, '記今天');
  const head = h('div.row.grow', h('div.grow', h('h2', { style: { margin: 0 } }, '經期'), sumEl), btn);
  return h('div.card', fold('dev-period', head, [h('div', { style: { marginTop: '8px' } }, wrap)], { open: false, cls: 'dev' }));
}
