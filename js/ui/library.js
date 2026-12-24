/* 常用食物庫：記住、搜尋清單、管理 */
import { S, commit, uid } from '../state.js';
import { h, icon, toast, openSheet, closeSheet, tapOrHold } from './common.js';
import { searchFoods, findByName } from '../foods.js';
import { pointsOf, scale } from '../points.js';
import { describe } from '../units.js';
import { searchPack, packItem, loadPack, installPack, removePack, PACK_SIZE } from '../foodpack.js';

const copyPer = p => ({ kcal: +p.kcal || 0, protein: +p.protein || 0, carb: +p.carb || 0, fat: +p.fat || 0, fiber: +p.fiber || 0 });

/** 把目前的品項存進食物庫（同名或同 id 就更新） */
export function rememberFood(item) {
  const name = (item.name || '').trim() || '未命名';
  let f = (item.foodId && S.foodLibrary.find(x => x.id === item.foodId)) || findByName(S.foodLibrary, name);
  if (!f) { f = { id: uid('f'), uses: 0, lastUsed: 0 }; S.foodLibrary.push(f); }
  Object.assign(f, {
    name, per: copyPer(item.per), servingGrams: +item.servingGrams || 0,
    fistsPerServing: +item.fistsPerServing > 0 ? +item.fistsPerServing : null,
    lastUnit: item.unit, lastQty: item.qty,
  });
  commit();
  return f;
}

/** 從食物庫產生草稿品項，沿用上次的單位與數量 */
export function itemFromFood(f) {
  return {
    name: f.name, per: copyPer(f.per), servingGrams: f.servingGrams, fistsPerServing: f.fistsPerServing,
    unit: f.lastUnit || 'serving', qty: f.lastQty || 1, slider: 1, source: 'library', foodId: f.id,
  };
}

/** 加入餐點後更新使用次數與單位 */
export function markUsed(item) {
  const f = item.foodId && S.foodLibrary.find(x => x.id === item.foodId);
  if (!f) return;
  f.uses = (f.uses || 0) + 1; f.lastUsed = Date.now();
  f.lastUnit = item.unit; f.lastQty = item.qty;
}

const perLine = f => describe(f) + ' · ' + Math.round(f.per.kcal) + ' 大卡 · ' + pointsOf(scale(f.per, 1)) + ' 點／份';

/** 搜尋框 + 即時篩選清單；選了就呼叫 onPick(food)。picks＝長按勾選多項（記一餐用） */
export function foodPicker(onPick, { limit = 30, manage = false, onPack = null, picks = null } = {}) {
  const box = h('div');
  const q = h('input', { type: 'search', placeholder: onPack ? '搜尋食物（例如：白飯、雞蛋）…' : '搜尋常用食物…', autocomplete: 'off', 'aria-label': '搜尋常用食物' });
  const list = h('div.list', { style: { marginTop: '6px' } });
  const packBox = h('div');
  const draw = () => {
    list.textContent = '';
    if (onPack) drawPack(packBox, q.value, onPack, draw);   // 內建食物庫（安裝包）的結果接在自己的常用後面
    const hits = searchFoods(S.foodLibrary, q.value);
    if (!S.foodLibrary.length) { list.append(h('div.empty', onPack ? '還沒有自己的常用食物。可以搜尋下面的內建食物庫，或按「自己輸入一項」，記一餐時按「記住這個食物」就會出現在這裡。' : '還沒有常用食物。記一餐時點開「檢視與微調營養素」，按「記住這個食物」，下次就能直接從這裡加入。')); return; }
    if (!hits.length) { list.append(h('div.empty', '常用裡找不到「' + q.value + '」')); return; }
    for (const f of hits.slice(0, limit)) {
      const it = h('div.it', picks ? picks.box('f|' + f.id) : '',
        h('div.grow', h('div', f.name), h('div.mu.tiny', perLine(f))),
        manage ? icon('edit') : picks && picks.on() ? '' : h('span.pts', { style: { color: 'var(--ac-tx)' } }, icon('plus')));
      const toggle = () => picks.toggle('f|' + f.id, [itemFromFood(f)]);
      if (picks) tapOrHold(it, () => (picks.on() ? toggle() : onPick(f)), toggle);
      else it.onclick = () => onPick(f);
      list.append(it);
    }
    if (hits.length > limit) list.append(h('div.mu.tiny', { style: { textAlign: 'center', padding: '8px 0' } }, '還有 ' + (hits.length - limit) + ' 項，請輸入關鍵字縮小範圍'));
  };
  q.oninput = draw;
  box.append(q, list, ...(onPack ? [packBox] : []));
  draw();
  box.focusSearch = () => q.focus();
  box.redraw = draw;
  return box;
}

/** 設定頁：管理食物庫（編輯、刪除） */
export function libraryManager(itemCard) {
  const wrap = h('div');
  const picker = foodPicker(f => editFood(f), { limit: 50, manage: true });
  wrap.append(h('div.mu.small', '共 ' + S.foodLibrary.length + ' 項。點一下可編輯或刪除。'), picker);

  function editFood(f) {
    const draft = itemFromFood(f);
    openSheet(sh => {
      sh.append(h('div.sheet-h', h('b', '編輯常用食物'), h('button.link', { type: 'button', onclick: () => closeSheet() }, '關閉')));
      sh.append(itemCard(draft, { libraryMode: true }));
      const del = h('button.danger.full', { type: 'button' }, icon('trash'), ' 從食物庫刪除');
      del.onclick = () => {
        if (!del.dataset.c) { del.dataset.c = 1; del.textContent = '再按一次確認刪除'; setTimeout(() => { del.dataset.c = ''; del.textContent = '從食物庫刪除'; }, 3000); return; }
        S.foodLibrary = S.foodLibrary.filter(x => x.id !== f.id); commit(); closeSheet(); toast('已刪除「' + f.name + '」');
      };
      sh.append(
        h('button.pri.full', { type: 'button', onclick: () => { draft.foodId = f.id; rememberFood(draft); closeSheet(); toast('已更新「' + draft.name + '」'); } }, '儲存'),
        del,
        h('div.mu.tiny', { style: { marginTop: '8px' } }, '修改食物庫不會改動已記錄的餐點。'),
      );
    }, () => picker.redraw());
  }
  return wrap;
}

/* ---------- 內建食物庫（安裝包）：沒裝時一行下載；裝了就跟著搜尋 ---------- */
let packState = null;   // null＝還沒讀、false＝沒裝、物件＝已裝
const packLine = r => '每 100 g・' + Math.round(r[4]) + ' 大卡・' + pointsOf(scale({ kcal: r[4], protein: r[5], carb: r[6], fat: r[7], fiber: r[8] }, 1)) + ' 點' + (r[9] > 0 ? '・一個約 ' + r[9] + ' g' : '');
function drawPack(box, query, onPick, redraw) {
  box.textContent = '';
  if (packState === null) { loadPack().then(p => { packState = p || false; if (box.isConnected) redraw(); }); return; }
  if (!packState) {
    const btn = h('button.ghost.full', { type: 'button', style: { minHeight: '44px', marginTop: '10px' } }, icon('plus'), ' 下載內建食物庫（' + PACK_SIZE + '）');
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = '下載中…';
      try { packState = await installPack(window.APP_VERSION || ''); toast('食物庫裝好了，共 ' + packState.rows.length + ' 種'); redraw(); }
      catch (e) { btn.disabled = false; btn.textContent = '下載失敗，再按一次'; toast('下載失敗：' + (e.message || e), true); }
    };
    box.append(h('div', { style: { marginTop: '14px', borderTop: '1px solid var(--ln)', paddingTop: '10px' } },
      h('div.small.one', { style: { fontWeight: 650 } }, '內建食物庫・2 千多種食材'),
      h('div.mu.tiny', '衛福部食藥署的營養成分資料，下載一次就能離線搜尋；不想用就不用下載。'), btn));
    return;
  }
  if (!query.trim()) { box.append(h('div.mu.tiny.one', { style: { marginTop: '10px' } }, '已裝內建食物庫（' + packState.rows.length + ' 種）・輸入名稱就會一起找')); return; }
  const hits = searchPack(packState, query, 12);
  box.append(h('div.small.one', { style: { marginTop: '12px', fontWeight: 650 } }, '內建食物庫'));
  if (!hits.length) { box.append(h('div.empty', '內建食物庫也找不到，試試別的說法，或按「自己輸入一項」')); return; }
  const l = h('div.list');
  for (const r of hits) l.append(h('div.it', { onclick: () => onPick(packItem(r)) },
    h('div.grow', h('div.one', r[0] + (r[3] ? '（' + r[3] + '）' : '')), h('div.mu.tiny.one', packLine(r))),
    h('span.pts', { style: { color: 'var(--ac-tx)' } }, icon('plus'))));
  box.append(l, h('div.mu.tiny.one', { style: { marginTop: '4px' } }, '資料來源：衛福部食藥署（估算）'));
}

/** 設定頁「常用食物庫」裡的一行：內建食物庫狀態、移除 */
export function packManager() {
  const row = h('div.row.between', { style: { marginTop: '10px', gap: '8px' } });
  const draw = p => {
    row.textContent = '';
    row.append(h('div.grow', h('div.small.one', { style: { fontWeight: 650 } }, '內建食物庫'),
      h('div.mu.tiny.one', p ? p.rows.length + ' 種・' + p.version + '・存在這支手機' : '還沒下載・在記一餐的「常用」可以下載')));
    if (p) {
      const del = h('button.link.small', { type: 'button', style: { flex: '0 0 auto' } }, '移除');
      del.onclick = async () => { if (!del.dataset.c) { del.dataset.c = 1; del.textContent = '再按一次'; return; } await removePack(); packState = false; toast('已移除內建食物庫'); draw(null); };
      row.append(del);
    }
  };
  loadPack().then(draw);
  return row;
}
