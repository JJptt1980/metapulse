/* 飲食分頁：固定三張卡，從上到下是 ① 現在（斷食中／進食中）② 今天（存摺、記一餐、今天的時間軸）③ 以前（近 7 天、每天的餐點與斷食）。
 * 該吃藥、該注射只有當下要做時才排在最上面。 */
import { S, L, plan, commitLocal } from '../state.js';
import { backupReminder } from '../sync.js';
import { connect, linked } from '../drive.js';
import { h, icon, hm, fmtPts, fold, startClosed, tip, stone } from './common.js';
import { localDate } from '../points.js';
import { ledger, allActivity } from '../ledger.js';
import { exerciseCard, openExercise } from './exercise.js';
import { nextDose, dn, fromDn } from '../records.js';
import { plateauCompare, plateauText } from '../plateau.js';
import { askPlateau, aiName } from './aishare.js';
import { medCard } from './meds.js';
import { weeklyCard } from './weekly.js';
import { openAddMeal } from './addMeal.js';
import { latestAdviceCard } from './advice.js';
import { fastingCard, longTermCard, fastInfo, openGuessSheet, openJournal } from './fasting.js';
import { guessFasts } from '../fasting.js';
import { lowProteinMeal } from '../safety.js';
import { paceTip, tdeeSwitchCard, lowBudgetCard, calmTip } from './pace.js';
import { recipeButton } from './recipe.js';

const r1 = x => Math.round(x * 10) / 10;

function ring(frac, over) {
  const R = 50, C = 2 * Math.PI * R, f = Math.max(0, Math.min(1, frac));
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 118 118');
  const mk = (stroke, dash) => {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', 59); c.setAttribute('cy', 59); c.setAttribute('r', R); c.setAttribute('fill', 'none');
    c.setAttribute('stroke', stroke); c.setAttribute('stroke-width', 10); c.setAttribute('stroke-linecap', 'round');
    if (dash != null) c.setAttribute('stroke-dasharray', dash + ' ' + C);
    return c;
  };
  s.append(mk('var(--soft)'));
  if (f > 0) s.append(mk(over ? 'var(--warn)' : 'var(--ac)', f * C));
  return s;
}

function metric(label, cur, target, unit, note, warn) {
  const pct = target > 0 ? Math.min(100, cur / target * 100) : 0;
  return h('div.metric',
    h('div.row.between', h('span', label), h('span.num', h('b', unit === '點' ? fmtPts(cur) : Math.round(cur)), h('span.mu', ' / ' + (unit === '點' ? fmtPts(target) : Math.round(target)) + ' ' + unit))),
    h('div.bar' + (warn ? '.warn' : ''), h('i', { style: { width: pct + '%' } })),
    note ? h('div.mu.tiny', note) : null);
}

/** 依 group 合併成「一餐」 */
function groupMeals(meals) {
  const g = new Map();
  for (const m of meals) {
    const k = m.group || m.id;
    if (!g.has(k)) g.set(k, { group: k, at: m.at, items: [], points: 0, kcal: 0, protein: 0, thumb: null });
    const x = g.get(k); x.items.push(m); x.points += m.points; x.kcal += m.kcal; x.protein += m.protein; if (m.thumb) x.thumb = m.thumb; if (m.pending) x.pending = true;
  }
  return [...g.values()].sort((a, b) => a.at < b.at ? 1 : -1);
}

function mealRow(m) {
  return h('div.it', { onclick: () => openAddMeal({ group: m.group }) },
    m.thumb ? h('img.thumb', { src: m.thumb, alt: '' }) : null,
    h('div.grow',
      h('div', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, m.items.map(i => i.name).join('、')),
      h('div.mu.tiny.num.one', (m.pending ? '預計 ' + hm(m.at) + ' 吃' : hm(m.at)) + '・' + Math.round(m.kcal) + ' 大卡・',
        // 一餐蛋白質少於 20 g 標橘色（用藥期間食量小，每餐吃夠比較能保住肌肉）
        h('span', !m.pending && lowProteinMeal(m.protein) ? { style: { color: 'var(--warn)', fontWeight: 650 } } : null, '蛋白 ' + Math.round(m.protein) + 'g'))),
    h('span.pts.num', fmtPts(m.points), h('span.mu.tiny', ' 點')));
}

let showAllMeals = false;
export function renderToday(root) {
  root.textContent = '';
  const todayStr = localDate(new Date());
  const b = plan();

  /* ---- 太久沒備份的提醒 ---- */
  const br = backupReminder(S, L, Date.now(), todayStr);
  if (br.show) {
    // 一行細條：點文字去連線，✕ 今天不再提醒（存檔文字在「設定」→「備份與匯入」）
    root.append(h('div.card.row', { style: { borderColor: 'var(--warn)', padding: '0 4px 0 12px', minHeight: '44px', gap: '4px' } },
      h('button.link.small.grow.one', { type: 'button', style: { textAlign: 'left', color: 'var(--tx)', minHeight: '44px' }, onclick: () => connect(true) },
        (br.never ? '還沒備份，資料只在這支手機' : br.days + ' 天沒備份') + '・點此' + (linked() ? '重新登入' : '連線')),
      h('button.link', { type: 'button', 'aria-label': '今天不再提醒', style: { minWidth: '44px', minHeight: '44px', color: 'var(--mu)' }, onclick: () => { L.bkHide = todayStr; commitLocal(); renderToday(root); } }, icon('x'))));
  }

  /* ---- 停滯期：最近 4 週體重沒在掉，一行細條；✕ 7 天內不再提醒 ---- */
  if (!(L.plateauHide && L.plateauHide > todayStr) && plateauCompare(S, todayStr, 4).plateau) {
    root.append(h('div.card.row', { style: { borderColor: 'var(--ac)', padding: '0 4px 0 12px', minHeight: '44px', gap: '4px' } },
      h('button.link.small.grow.one', { type: 'button', style: { textAlign: 'left', color: 'var(--tx)', minHeight: '44px' }, onclick: () => askPlateau(plateauText(S, todayStr, 4)) },
        '最近 4 週體重沒在掉・問 ' + aiName() + ' 怎麼突破'),
      h('button.link', { type: 'button', 'aria-label': '7 天內不再提醒', style: { minWidth: '44px', minHeight: '44px', color: 'var(--mu)' }, onclick: () => { L.plateauHide = fromDn(dn(todayStr) + 7); commitLocal(); renderToday(root); } }, icon('x'))));
  }

  /* ---- 要馬上做的事：該吃藥、該注射（平常不佔位置） ---- */
  const mc = medCard();
  const nd = nextDose(S.entries, todayStr);
  if (mc && mc.urgent) root.append(mc.card);
  if (nd && nd.left <= 0) root.append(h('div.card', { style: { borderColor: 'var(--c1)', borderWidth: '2px', cursor: 'pointer' }, onclick: () => document.querySelector('nav.tabs button[data-t="log"]').click() },
    h('div.row.between', h('b.one', nd.left === 0 ? '今天要注射・' + nd.site : '注射已逾期 ' + (-nd.left) + ' 天・' + nd.site), h('span', { style: { color: 'var(--c1)', fontWeight: 650, flex: '0 0 auto' } }, '去記錄 ›'))));

  /* ---- ① 現在：斷食中／進食中 ---- */
  const fi = fastInfo();
  { const sw = tdeeSwitchCard(() => renderToday(root)); if (sw) root.append(sw); }
  { const lw = lowBudgetCard(() => renderToday(root)); if (lw) root.append(lw); }
  root.append(fastingCard());
  const lt = longTermCard();
  // 「熱量長期偏低」和點數卡裡「每天額度偏低」講的都是吃太少：兩個都有時合成點數卡裡一行（評審團 12-22）
  const pt0 = !fi.fasting && b.ok ? paceTip({ marginTop: '2px' }) : null;
  const ptLow = pt0 && pt0.querySelector('summary').style.color.includes('warn');
  if (lt && !ptLow) root.append(lt);

  /* ---- ② 今天：存摺、今日剩餘、記一餐／記運動、今天的時間軸 ---- */
  const groups = groupMeals(S.meals);
  const top = h('div.card.tight');
  if (!b.ok) {
    // 沒填個人資料也能直接記（12-22 使用者：什麼都不設也要能簡單記錄）；只留一行提示
    top.append(h('button.link.small.one', { type: 'button', style: { display: 'block', width: '100%', textAlign: 'left', minHeight: '44px', color: 'var(--ac-tx)', fontWeight: 600 }, onclick: () => document.querySelector('nav.tabs button[data-t="set"]').click() }, '填身高體重，就能算每天可以吃多少 ›'),
      h('div.cta-row', h('button.pri.cta', { type: 'button', onclick: () => openAddMeal() }, icon('camera'), '記一餐'), h('button.ghost.cta', { type: 'button', onclick: () => openExercise() }, icon('run'), '記運動')));
  } else {
    const mode = S.prefs.weekStart || 'roll';
    const lg = ledger(S.meals, allActivity(S), b.dailyPoints, todayStr, mode, null, S.fasts);
    const td = lg.today, bal = lg.balance, total = lg.total;
    const label = mode === 'roll' ? '7 天存摺' : '本週存摺';
    const over = td.left < 0;
    if (fi.fasting) {
      // 斷食中：存摺縮成兩行，畫面留給斷食
      top.append(h('div.small.num.one', { style: { fontWeight: 650 } }, '今日剩餘 ' + fmtPts(td.left) + ' 點・' + label + ' ' + fmtPts(bal)),
        h('div.mu.tiny.num.one', '今日 ' + Math.round(td.kcal) + ' 大卡・' + (b.proteinTarget - td.protein > 0 ? '蛋白質還差 ' + Math.round(b.proteinTarget - td.protein) + ' g' : '蛋白質已達標')));
      { const calm = calmTip(td); if (calm) top.append(calm); }
    } else {
      // 今日剩餘放最大；蛋白質也寫「還差多少」，跟點數一樣看剩下的
      const pGap = Math.round(b.proteinTarget - td.protein);
      top.append(h('div.hero',
        h('div',
          h('div.tiny.one', { style: { color: over ? 'var(--ac-tx)' : 'var(--mu)', fontWeight: over ? 650 : 400 } }, over ? '今天已吃・超出預算 ' + fmtPts(-td.left) + ' 點' : '今天已吃・還剩 ' + fmtPts(td.left) + ' 點'),
          h('div.one', { style: { whiteSpace: 'nowrap' } }, h('b.num.big', stone(fmtPts(td.eaten), { max: 88, rest: 72 })), h('span.mu.small.num', ' / ' + fmtPts(td.budget) + ' 點')),
          h('div.bar', h('i', { style: { width: Math.min(100, td.budget > 0 ? td.eaten / td.budget * 100 : 0) + '%' } })),
          h('div.small.num.one', { style: { marginTop: '6px' } }, pGap > 0 ? '蛋白質還差 ' + pGap + ' g' : '蛋白質已達標 ✓', h('span.mu.tiny', '（目標 ' + Math.round(b.proteinTarget) + ' g）')),
          h('div.bar', h('i', { style: { width: (b.proteinTarget > 0 ? Math.min(100, td.protein / b.proteinTarget * 100) : 0) + '%' } }))),
        h('div.ring', ring(total ? Math.max(0, bal) / total : 0, bal < 0),
          h('div.c', h('span.mu.tiny.one', bal < 0 ? '存摺透支' : label), h('b.num', fmtPts(Math.abs(bal))), h('span.mu.tiny.num', '/ ' + fmtPts(total))))));
      const calm = calmTip(td, { marginTop: '6px' });
      if (calm) top.append(calm);
      const low = !calm && new Date().getHours() >= 20 && td.eaten > 0 && td.eaten < b.floorPoints;
      top.append(h('div.mu.tiny.num.one', { style: { marginTop: '6px', color: low ? 'var(--warn)' : '' } },
        low ? '今天只吃 ' + fmtPts(td.eaten) + ' 點，少於基本需要的 ' + b.floorPoints + ' 點，記得吃夠'
          : '今日 ' + Math.round(td.kcal) + ' 大卡' + (td.refund ? '・運動 +' + fmtPts(td.refund) : '') + '・存摺只算有記錄的日子'));
      if (lt && ptLow) {
        const goSet = () => document.querySelector('nav.tabs button[data-t="set"]').click();
        top.append(h('details.tip', { style: { marginTop: '6px' } },
          h('summary', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--warn)', fontWeight: 600 } }, 'ⓘ 最近吃太少了，多吃一點才不會卡關'),
          h('div', pt0.querySelector('div'), Object.assign(lt, { style: 'border:0;padding:0;margin:6px 0 0;background:transparent;box-shadow:none' }), h('button.ghost.full', { type: 'button', style: { marginTop: '8px', minHeight: '44px' }, onclick: goSet }, '去調整每日預算'))));
      } else if (pt0) top.append(pt0);
    }
    const ctaRow = h('div.cta-row.three' + (fi.fasting ? '.sm' : ''),
      h('button.pri.cta', { type: 'button', onclick: () => openAddMeal() }, icon('camera'), '記一餐'),
      h('button.ghost.cta', { type: 'button', onclick: () => openExercise() }, icon('run'), '記運動'),
      recipeButton());
    top.append(ctaRow);
    stickyMeal(ctaRow);
  }
  // 今天吃了：只列食物（斷食在「斷食與飲食記錄」裡）
  const todays = groups.filter(g => !g.pending && localDate(g.at) === todayStr).reverse();
  // 收成一行「今天吃了・2 餐・12.5 點」，點了才展開（每次打開 app 都先收起來）
  const tl = h('div', { style: { marginTop: '8px', borderTop: '1px solid var(--ln)', paddingTop: '2px' } });
  if (todays.length) {
    const LIMIT = 5, shown = showAllMeals ? todays : todays.slice(-LIMIT);
    const body = [];
    if (!showAllMeals && todays.length > LIMIT) body.push(h('button.link.small', { type: 'button', onclick: () => { showAllMeals = true; renderToday(root); } }, '顯示今天全部（還有 ' + (todays.length - LIMIT) + ' 餐）'));
    const l = h('div.list.meals'); shown.forEach(g => l.append(mealRow(g))); body.push(l);
    if (todays.some(g => lowProteinMeal(g.protein))) body.push(tip('蛋白質少於 20 g 的那一餐標橘色。用藥期間食量小，每一餐吃到 20～30 g 蛋白質，比較能保住肌肉。'));
    startClosed('today-meals');
    tl.append(fold('today-meals', h('div.row.between.grow', h('b.small', '今天吃了'), h('span.mu.small.num.one', todays.length + ' 餐・' + fmtPts(todays.reduce((a, g) => a + g.points, 0)) + ' 點')), body));
  } else tl.append(h('div.row.between', h('b.small', '今天吃了'), h('span.mu.small.one', '還沒有記錄，拍了可以先存')));
  if (!S.meals.length) tl.append(h('a.small.one', { href: 'quickstart.html', style: { display: 'block', marginTop: '8px', color: 'var(--ac-tx)', fontWeight: 600 } }, '第一次用？看快速入手教學 ›'));   // 還沒記過任何一餐才出現
  top.append(tl);
  if (b.ok) top.append(exerciseCard(true));
  const adv = latestAdviceCard(true);
  if (adv) top.append(adv);
  root.append(top);
  if (mc && !mc.urgent) root.append(h('div.card.tight.medcard', mc.card));   // 不急的藥：自己一張小卡，不擠在點數卡底部（評審團 12-22）

  /* ---- ③ 記錄：近 7 天一行＋「斷食與飲食記錄」入口（以前的列表不放在這頁） ---- */
  const past = h('div.card.tight');
  const wk = weeklyCard(true);
  if (wk) past.append(wk);
  if (!S.prefs.fastGuessDone) {
    const cands = guessFasts(S.meals, S.fasts);
    if (cands.length) past.append(h('div.notice', { style: { marginTop: '6px', cursor: 'pointer' }, onclick: () => openGuessSheet(cands) },
      h('div.small.one', { style: { fontWeight: 600 } }, '以前有 ' + cands.length + ' 段斷食是猜的，點這裡勾選 ›')));
  }
  if (past.children.length) root.append(past);   // 「斷食與飲食記錄」連結只放在斷食卡上，這裡不重複
  showAllMeals = false; // 下次重畫回到只顯示最近幾筆
}

/* 「記一餐」捲出畫面時，在底部分頁列上方出現一顆貼底的大按鈕（評審團 12-22）；在畫面內就不出現，不重複 */
let mealObs = null;
function stickyMeal(row) {
  let bar = document.getElementById('meal-fab');
  if (!bar) {
    bar = h('button.pri.cta', { id: 'meal-fab', type: 'button', onclick: () => openAddMeal() }, icon('camera'), '記一餐');
    document.body.append(bar);
  }
  if (mealObs) mealObs.disconnect();
  bar.hidden = true;
  if (!('IntersectionObserver' in window)) return;
  mealObs = new IntersectionObserver(([e]) => {
    const onToday = row.isConnected && row.offsetParent !== null;
    bar.hidden = e.isIntersecting || !onToday;
  });
  mealObs.observe(row);
}
