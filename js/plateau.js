/* 停滯期：最近 N 週和前 N 週並排比較，給 AI 找「最近變了什麼」（純函數） */
import { dn, fromDn } from './records.js';
import { dailyFood, dailyFast } from './summary.js';
import { allActivity } from './ledger.js';
import { STRENGTH } from './config.js';
import { SYMPTOMS } from './safety.js';

const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r1 = n => (n == null ? null : Math.round(n * 10) / 10);
const r0 = n => (n == null ? null : Math.round(n));
const half = n => (n == null ? null : Math.round(n * 2) / 2);

function period(S, from, to, food, fast) {
  const days = dn(to) - dn(from) + 1;
  const inP = d => d >= from && d <= to;
  // 體重：平均、段內變化（最後 7 天平均 − 最前 7 天平均）
  const ws = (S.entries || []).filter(e => e.wt > 0 && inP(e.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const head = ws.filter(e => dn(e.date) < dn(from) + 7).map(e => e.wt);
  const tail = ws.filter(e => dn(e.date) > dn(to) - 7).map(e => e.wt);
  const change = head.length && tail.length && dn(to) - dn(from) >= 13 ? r1(avg(tail) - avg(head)) : null;
  // 飲食：只算有記錄的天
  const fd = Object.keys(food).filter(inP).map(d => food[d]);
  const fm = k => avg(fd.map(x => x[k]));
  // 斷食
  const fh = Object.keys(fast).filter(inP).map(d => fast[d]);
  // 運動
  const act = allActivity(S).filter(x => inP(x.date));
  const strength = (S.exercise || []).filter(x => inP(x.date) && STRENGTH.includes(x.type)).length;
  // 劑量
  const doses = (S.entries || []).filter(e => e.dose > 0 && inP(e.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  // 副作用
  const sx = (S.symptoms || []).filter(x => x && inP(x.date));
  const symptoms = {};
  for (const [k] of SYMPTOMS) symptoms[k] = sx.length ? r1(avg(sx.map(x => +x[k] || 0))) : null;
  return {
    from, to, days,
    weight: { avg: r1(avg(ws.map(e => e.wt))), change, count: ws.length },
    food: { loggedDays: fd.length, kcal: r0(fm('kcal')), points: half(fm('points')), protein: r0(fm('protein')), carb: r0(fm('carb')), fat: r0(fm('fat')), fiber: r0(fm('fiber')), meals: r1(fm('meals')) },
    fast: { days: fh.length, hours: r1(avg(fh)) },
    exercise: { kcalPerDay: r0(act.reduce((a, x) => a + (+x.kcal || 0), 0) / days), strength },
    dose: { last: doses.length ? doses[doses.length - 1].dose : null, count: doses.length },
    symptoms: sx.length ? symptoms : null,
  };
}

/** 最近 weeks 週（含今天）和前 weeks 週 */
export function plateauCompare(S, today, weeks = 4) {
  const n = weeks * 7, T = dn(today);
  const food = dailyFood(S.meals), fast = dailyFast(S.meals, S.fasts);
  const recent = period(S, fromDn(T - n + 1), today, food, fast);
  const prev = period(S, fromDn(T - 2 * n + 1), fromDn(T - n), food, fast);
  const doseChanged = recent.dose.last != null && prev.dose.last != null && recent.dose.last !== prev.dose.last;
  return { recent, prev, doseChanged, plateau: recent.weight.change != null && recent.weight.change > -0.3 };
}

const v = (x, unit = '') => (x == null ? '沒記錄' : x + unit);
const sg = x => (x == null ? '沒記錄' : (x > 0 ? '+' : '') + x + ' kg');

/** 給 AI 的文字：說明＋兩段對照 */
export function plateauText(S, today, weeks = 4) {
  const c = plateauCompare(S, today, weeks), a = c.recent, b = c.prev, W = weeks + ' 週';
  const pf = S.profile || {};
  const row = (name, x, y) => '- ' + name + '：最近 ' + W + ' ' + x + '｜前 ' + W + ' ' + y;
  const L = [
    '我最近體重停滯，請只看下面「最近 ' + W + '」和「前 ' + W + '」的比較，找出可能的原因，給我 3～5 個這週就能做的具體調整（吃什麼、吃多少、斷食、運動），每個說明理由。不要重複講我整體已經減了多少。這不是醫療建議，用藥、劑量相關的請提醒我問醫師。',
    '',
    '【停滯期比較】今天 ' + today + '。最近 ' + W + '：' + a.from + '～' + a.to + '；前 ' + W + '：' + b.from + '～' + b.to + '。',
  ];
  if (pf.height || pf.targetWeight) L.push('身高 ' + v(+pf.height || null, ' cm') + '，目標體重 ' + v(+pf.targetWeight || null, ' kg') + '。');
  L.push('',
    '體重',
    row('平均', v(a.weight.avg, ' kg'), v(b.weight.avg, ' kg')),
    row('這段期間變化（最後 7 天平均 − 最前 7 天平均）', sg(a.weight.change), sg(b.weight.change)),
    row('量體重次數', a.weight.count + ' 次', b.weight.count + ' 次'),
    '',
    '飲食（只算有記錄的天）',
    row('有記錄的天數', a.food.loggedDays + ' 天', b.food.loggedDays + ' 天'),
    row('每天熱量', v(a.food.kcal, ' 大卡'), v(b.food.kcal, ' 大卡')),
    row('每天點數', v(a.food.points, ' 點'), v(b.food.points, ' 點')),
    row('每天蛋白質', v(a.food.protein, ' g'), v(b.food.protein, ' g')),
    row('每天碳水', v(a.food.carb, ' g'), v(b.food.carb, ' g')),
    row('每天脂肪', v(a.food.fat, ' g'), v(b.food.fat, ' g')),
    row('每天纖維', v(a.food.fiber, ' g'), v(b.food.fiber, ' g')),
    row('每天幾餐', v(a.food.meals, ' 餐'), v(b.food.meals, ' 餐')),
    '',
    '斷食',
    row('有斷食記錄的天數', a.fast.days + ' 天', b.fast.days + ' 天'),
    row('平均斷食時數', v(a.fast.hours, ' 小時'), v(b.fast.hours, ' 小時')),
    '',
    '運動',
    row('每天平均運動消耗', v(a.exercise.kcalPerDay, ' 大卡'), v(b.exercise.kcalPerDay, ' 大卡')),
    row('肌力訓練', a.exercise.strength + ' 次', b.exercise.strength + ' 次'),
    '',
    '用藥',
    row('最後一次劑量', v(a.dose.last, ' mg'), v(b.dose.last, ' mg')),
    row('注射次數', a.dose.count + ' 次', b.dose.count + ' 次'));
  if (c.doseChanged) L.push('（兩段期間劑量不同）');
  if (a.symptoms || b.symptoms) {
    L.push('', '副作用（每天平均，0＝沒有、3＝很嚴重）');
    for (const [k, name] of SYMPTOMS) L.push(row(name, v(a.symptoms && a.symptoms[k]), v(b.symptoms && b.symptoms[k])));
  }
  return L.join('\n');
}
