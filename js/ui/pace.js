/* 點數低於保底的警告＋依體重速度的建議：一行，點了展開說明（飲食運動、設定、身體、週報共用） */
import { S, L, plan, commit, commitLocal, currentWeight } from '../state.js';
import { h, pic, tip, fmtPts, toast } from './common.js';
import { localDate, budget, notReallyOver } from '../points.js';
import { paceAdvice, moveAdvice } from '../safety.js';

export function paceTip(style = {}) {
  const p = paceAdvice(plan(), S.entries, localDate(new Date()));
  if (!p) return null;
  const warn = p.low || p.level === 'fast' || p.level === 'slow';
  return h('details.tip', { style: { marginTop: '6px', ...style } },
    h('summary', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', color: warn ? 'var(--warn)' : 'var(--ac-tx)', fontWeight: 600 } }, 'ⓘ ' + p.line),
    h('div', ...p.advice.map(t => h('p', { style: { margin: '0 0 4px' } }, t))));
}

/** 肌力訓練提醒：近 7 天不到 2 次就顯示一行（走路、打球不會長肌肉），點了展開 */
export function moveTip(style = {}) {
  const m = moveAdvice(S.exercise, localDate(new Date()));
  if (!m) return null;
  return h('details.tip', { style: { marginTop: '4px', ...style } },
    h('summary', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--warn)', fontWeight: 600 } }, m.line),
    h('div', ...m.advice.map(t => h('p', { style: { margin: '0 0 4px' } }, t))));
}

/**
 * 「每天消耗」從公式換成依記錄（或換回公式）時，在飲食運動頁跳一次白話說明，按「知道了」就不再出現
 * L.tdeeSeen 記住使用者已經看過的是哪一種
 */
export function tdeeSwitchCard(rerender) {
  const b = plan();
  if (!b.ok) return null;
  const src = b.tdeeSource, seen = L.tdeeSeen || 'formula';
  if (src === seen) return null;
  const b0 = budget({ ...S.profile, weight: currentWeight() });   // 公式算的
  const ok = () => { L.tdeeSeen = src; commitLocal(); rerender && rerender(); };
  const kids = [];
  if (src === 'adaptive') {
    const more = b.tdee >= b0.tdee;
    kids.push(h('b', pic('chart'), '點數加入你自己的記錄來算了'),
      h('p.small', { style: { margin: '6px 0 0' } }, '你已經記了夠多天的吃東西和體重。App 看了你最近這幾週吃了多少、體重掉了多少，再跟公式各算一半，算出你一天大約用掉 ', h('b', b.tdee + ' 大卡'), '（只用公式猜的是 ' + b0.tdee + ' 大卡）。'),
      h('p.small', { style: { margin: '6px 0 0' } }, '所以你每天可以吃的點數，從 ', h('b', b0.dailyPoints + ' 點'), ' 變成 ', h('b', b.dailyPoints + ' 點'), '。'),
      h('p.small', { style: { margin: '6px 0 0' } }, more
        ? '簡單說：你吃了這麼多，體重還是照樣掉，代表你的身體用掉的比公式猜的多，所以可以吃多一點。'
        : '簡單說：你吃了這麼多，體重掉得比預期慢，代表你的身體用掉的比公式猜的少，所以點數會少一點。如果有東西忘了記，數字會偏低，記得都記下來。'),
      h('p.small.mu', { style: { margin: '6px 0 0' } }, '之後每天都會照最近 4 週重新算，數字會小小變動。想改回原本的算法：設定 → 個人資料與每日預算 → 每天消耗用 →「公式估算」。'));
  } else {
    kids.push(h('b', pic('chart'), '點數先改回用公式算'),
      h('p.small', { style: { margin: '6px 0 0' } }, '最近 4 週的記錄天數不夠了（吃東西或量體重少記了幾天），沒辦法算準你一天用掉多少，所以先用公式猜：一天 ' + b.tdee + ' 大卡、每天 ' + b.dailyPoints + ' 點。'),
      h('p.small.mu', { style: { margin: '6px 0 0' } }, '記錄夠了會自動換回用你的記錄算。'));
  }
  kids.push(h('button.pri.full', { type: 'button', style: { marginTop: '8px' }, onclick: ok }, '知道了'));
  return h('div.card', { style: { borderColor: 'var(--ac)', borderWidth: '2px' } }, ...kids);
}

/** 選「改吃最低熱量」或「維持原設定」；設定頁也用這個改選 */
export function setLowChoice(v) {
  const low = plan().low;
  S.profile.lowChoice = v;
  S.profile.lowKeepPts = v === 'keep' && low ? low.daily : 0;
  commit();
}

/** 照設定算出來的點數低於最低熱量：講清楚達不到、有危險，讓使用者自己選。選過就不再出現（除非又低了 3 點以上） */
export function lowBudgetCard(rerender) {
  const b = plan(), low = b.ok && b.low;
  if (!low || low.choice) return null;
  const pick = v => { setLowChoice(v); toast(v === 'min' ? '每天改成 ' + fmtPts(low.minPoints) + ' 點' : '維持每天 ' + fmtPts(low.daily) + ' 點'); rerender && rerender(); };
  const wk = +S.profile.targetWeeks, goal = '減到 ' + S.profile.targetWeight + ' 公斤', n = x => Math.round(x).toLocaleString();
  const who = S.profile.sex === 'F' ? '女生' : '男生', cut = b.deficitKcal / 7;
  const glucose = ((S.prefs || {}).meds || []).some(m => m && m.name && m.glucose);
  const p = (...k) => h('p.small', { style: { margin: '6px 0 0' } }, ...k);
  const by = b.capped ? '就算放慢到每週瘦體重的 1%' : wk > 0 ? '想在 ' + wk + ' 週內' + goal : '照每週瘦 ' + (Math.round(b.weeklyLossKg * 100) / 100) + ' 公斤的速度';
  return h('div.card', { style: { borderColor: 'var(--warn)', borderWidth: '2px' } },
    h('b', '⚠ 老實說，你的目標太急了'),
    p('你的基礎代謝大約 ' + n(b.bmr) + ' 大卡（躺著不動也會用掉），加上活動，一天大約用掉 ' + n(b.tdee) + ' 大卡。'),
    p(by + '，每天要少吃 ' + n(cut) + ' 大卡，只剩 ', h('b', fmtPts(low.daily) + ' 點'), '（' + n(low.kcal) + ' 大卡）。'),
    p('但一般減重建議，' + who + '每天至少要吃 ' + n(low.minKcal) + ' 大卡。長期吃得更少，容易頭暈、掉肌肉、掉頭髮。' + (glucose ? '你有吃降血糖的藥，還可能低血糖，請先問醫師。' : '')),
    p('所以建議你每天吃 ', h('b', fmtPts(low.minPoints) + ' 點'), '。' + (low.weeks
      ? (wk > 0 && low.weeks > wk ? '這樣 ' + wk + ' 週到不了目標，' : '') + '大約要 ' + low.weeks + ' 週，慢一點，但比較安全。'
      : '照目前的估算，這樣體重不太會變，到不了目標；要先多動一點。')),
    h('button.pri.full', { type: 'button', style: { marginTop: '10px', minHeight: '44px' }, onclick: () => pick('min') }, '改成每天 ' + fmtPts(low.minPoints) + ' 點（建議）'),
    h('button.ghost.full', { type: 'button', style: { marginTop: '8px', minHeight: '44px' }, onclick: () => pick('keep') }, '我知道風險，維持 ' + fmtPts(low.daily) + ' 點'),
    tip('以上都是估算，1 點約 40 大卡。一天用掉多少，是' + (b.tdeeSource === 'adaptive' ? '公式算的 ' + n(b.tdeeFormula) + ' 大卡和你的記錄各算一半。' : '用公式算的。') + '想吃得比最低還少，要由醫師看著做。'),
    h('p.tiny.mu', { style: { margin: '6px 0 0' } }, '之後可以在「設定」的「個人資料與每日預算」改。'));
}

/** 點數卡：超出額度但其實沒吃太多（額度是目標太急才這麼低）→ 一行安心話，點了展開說明 */
export function calmTip(td, style = {}) {
  const low = plan().low, gap = notReallyOver(low, td.eaten, td.budget);
  if (gap === null) return null;
  const left = gap > 0 ? '還少 ' + fmtPts(gap) + ' 點' : '剛剛好';
  return h('details.tip', { style: { marginTop: '4px', ...style } },
    h('summary', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--ac-tx)', fontWeight: 600 } }, 'ⓘ 不算吃太多，' + (gap > 0 ? '離最低建議' + left : '剛好是最低建議')),
    h('div', '不用緊張。你的目標設得比較急，算出來的額度才只有 ' + fmtPts(td.budget) + ' 點。一般減重建議每天至少吃 ' + fmtPts(low.minPoints) + ' 點，你今天吃了 ' + fmtPts(td.eaten) + ' 點，' + left + '。'));
}
