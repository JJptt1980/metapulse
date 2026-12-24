/* 新增／編輯一餐：拍照、文字、常用食物、完全手動，共用同一個草稿清單 */
import { S, L, commit, commitLocal, uid } from '../state.js';
import { h, pic, icon, toast, tip, openSheet, closeSheet, toLocalInput, fmtPts, tapOrHold } from './common.js';
import { itemCard, blankItem } from './mealEditor.js';
import { foodPicker, itemFromFood, markUsed, rememberFood } from './library.js';
import { itemTotals, mergeItems } from '../units.js';
import { analyzeMeal, shrinkImage } from '../gemini.js';
import { requestAdvice } from './advice.js';
import { frequentMeals, pastMeals, findByName } from '../foods.js';
const LOCAL = new Set(['library', 'past']);   // 不用 AI、不用網路的分頁
import { closeFastsForMeal, reopenFastsForMeal, pullFastEndForMeal, eatPending } from '../fasting.js';
import { gears } from './fx.js';
import { fastInfo } from './fasting.js';

const r1 = x => Math.round(x * 10) / 10;

/**
 * @param {{mode?:'photo'|'text'|'library', group?:string}} o  group 有值時為編輯既有一餐
 */
export function openAddMeal(o = {}) {
  const editing = o.group ? S.meals.filter(m => m.group === o.group) : null;
  const items = editing ? editing.map(m => ({
    name: m.name, per: { ...m.per }, servingGrams: m.servingGrams, fistsPerServing: m.fistsPerServing,
    unit: m.unit, qty: m.qty, slider: m.slider, source: m.source, foodId: m.foodId, aiRaw: m.aiRaw, _id: m.id, thumb: m.thumb,
  })) : [];
  let when = editing ? new Date(editing[0].at) : o.at ? new Date(o.at) : new Date();
  const wasPending = !!(editing && editing.some(m => m.pending));   // 編輯「先存、還沒吃」的一餐：時間選項改成「幾分鐘後」
  let whenSet = !!editing || !!o.at; // 沒改過時間：按「加入」的那一刻就是用餐時間（從記錄頁的空白補記會先帶入時間）
  let mode = o.mode || L.lastAddMode || 'photo';
  if (!o.mode && !L.geminiKey && !LOCAL.has(mode)) mode = 'library';   // 沒金鑰：一打開就是能用的「常用」，不先撞牆
  let thumb = editing ? (editing.find(m => m.thumb) || {}).thumb : undefined;
  let busy = null; // AbortController
  let lastImage = null; // 本次拍的照片（只在面板開著時留在記憶體，供重新辨識）
  let thumbFromPhoto = false; // thumb 是這次拍的照片做的（按 ✕ 時一起拿掉）
  let hintText = ''; // 照片的補充說明（重畫拍照區時保留）

  openSheet(sh => {
    sh.classList.add('tall');   // 固定高度：切分頁時內容長短不同，面板不會跟著上下跳
    sh.append(h('div.sheet-h', h('b', editing ? '編輯這一餐' : '記一餐'), h('button.link', { type: 'button', onclick: () => closeSheet() }, '關閉')));
    const inputArea = h('div');
    const tabs = h('div.seg');
    const TABS = [['photo', 'image', '照片'], ['text', 'text', '文字'], ['library', 'star', '常用'], ['past', '@past', '過去']];   // @ 開頭＝Gemini 畫的 PNG 圖示（pic）
    const drawTabs = () => {
      tabs.textContent = '';
      for (const [k, ic, t] of TABS) tabs.append(h('button' + (k === mode ? '.on' : ''), { type: 'button', style: !L.geminiKey && !LOCAL.has(k) && k !== mode ? { opacity: .45 } : null, title: !L.geminiKey && !LOCAL.has(k) ? '要先設定 AI 金鑰' : null, onclick: () => { mode = k; L.lastAddMode = k; commitLocal(); drawTabs(); drawInput(); } }, ic ? (ic[0] === '@' ? pic(ic.slice(1)) : icon(ic)) : '', t));
    };
    const status = h('div.small', { style: { marginTop: '8px' } });
    const itemsBox = h('div', { style: { marginTop: '12px' } });
    const whenIn = h('input', { type: 'datetime-local', value: toLocalInput(when), 'aria-label': '用餐時間' });
    // 已經跳出「現在吃／先存」後才改時間：收起舊選項、用新時間重新判斷（不然會記成按加入那一刻）
    const reChoose = () => { if (choice.parentNode) { choice.remove(); saveBtn.hidden = false; saveBtn.onclick(); } };
    whenIn.onchange = () => { const d = new Date(whenIn.value); if (!isNaN(d)) { when = d; whenSet = true; drawWhen(); reChoose(); } };
    // 用餐時間：一行下拉選單；預設「現在」＝按加入的那一刻
    const whenSel = h('select', { 'aria-label': '用餐時間', style: { flex: 1, minWidth: 0, padding: '8px 10px' } });
    const whenBox = h('div', { style: { display: 'none', marginTop: '8px' } }, whenIn);
    const OPTS = wasPending ? [['-15', '15 分鐘後'], ['-30', '30 分鐘後'], ['-60', '1 小時後'], ['custom', '自訂…']]
      : [['0', '現在（按加入的時間）'], ['30', '30 分鐘前'], ['60', '1 小時前'], ['120', '2 小時前'], ['custom', '自訂…']];
    function drawWhen() {
      whenSel.textContent = '';
      for (const [v, t] of OPTS) whenSel.append(h('option', { value: v }, t));
      if (whenSet) { whenSel.insertBefore(h('option', { value: 'set' }, toLocalInput(when).replace('T', ' ').slice(5)), whenSel.firstChild); whenSel.value = 'set'; }
      else whenSel.value = '0';
    }
    whenSel.onchange = () => {
      const v = whenSel.value;
      if (v === 'custom') { whenBox.style.display = ''; whenIn.value = toLocalInput(whenSet ? when : new Date()); return; }
      if (v === 'set') return;
      whenBox.style.display = 'none';
      when = new Date(Date.now() - +v * 60000); whenSet = +v !== 0; whenIn.value = toLocalInput(when); drawWhen(); reChoose();
    };
    const whenRow = h('div', { style: { margin: '-4px 0 12px' } },
      h('div.row', h('span.small.mu', { style: { whiteSpace: 'nowrap' } }, wasPending ? '預計幾點吃' : '用餐時間'), whenSel), whenBox);
    drawWhen();
    const saveBtn = h('button.pri.full', { type: 'button' });
    const totalTxt = h('div.mu.small.num', { style: { textAlign: 'center', marginTop: '6px' } });

    // 拍照區的元件（drawInput 建立）：辨識中把進度蓋在照片上，並鎖住拍照鈕
    let photoUI = null;
    const setBusy = (text) => {
      status.textContent = '';
      const ov = mode === 'photo' && photoUI && photoUI.overlay;
      if (photoUI) for (const b of photoUI.lock) b.disabled = !!text;
      if (ov) {
        ov.textContent = '';
        ov.hidden = !text;
        if (text) ov.append(h('span.spin'), h('span', text), h('button.link', { type: 'button', onclick: () => busy?.abort() }, '取消'));
        return;
      }
      if (text) status.append(h('span.spin'), ' ', text, ' ', h('button.link', { type: 'button', onclick: () => busy?.abort() }, '取消'));
    };
    const showErr = (e) => {
      setBusy('');
      const msg = e.name === 'AbortError' ? '已取消。' : '辨識失敗：' + (e.message || e);
      status.append(h('div.notice', msg, e.name === 'AbortError' ? '' : h('div.tiny.mu', { style: { marginTop: '4px' } }, '可以改用文字描述、常用食物，或下方「自己輸入一項」。')));
    };

    async function runAI({ replace, ...args }) {   // replace：成功後取代這次照片（_photo）辨識出的品項；手動、常用加的都留著
      if (!L.geminiKey) { status.textContent = ''; status.append(h('div.notice', '還沒設定 AI 的 API 金鑰。請到「設定」→「AI 辨識食物」輸入。', h('a', { href: 'apikey.html', style: { marginLeft: '6px', color: 'var(--ac-tx)', fontWeight: 600 } }, '怎麼申請 ›'))); return; }
      busy?.abort(); busy = new AbortController();
      const t0 = Date.now(), label = args.image ? '辨識照片中…' : '估算中…';
      setBusy(label);
      const me = busy, tick = setInterval(() => { if (busy !== me) return clearInterval(tick); setBusy(label + ' ' + Math.floor((Date.now() - t0) / 1000) + ' 秒'); }, 1000);
      try {
        const res = await analyzeMeal({ key: L.geminiKey, model: L.geminiModel, api: L.geminiApi, prefer: L.geminiApiOk, fast: L.geminiFast !== false, signal: busy.signal, ...args });
        busy = null; setBusy('');
        if (L.geminiApiOk !== res.api) { L.geminiApiOk = res.api; commitLocal(); }
        status.append(h('div.mu.tiny', '辨識花了 ' + (res.ms / 1000).toFixed(1) + ' 秒'));
        if (!res.items.length) { status.append(h('div.notice', '沒有辨識到食物。' + (res.note || ''))); return; }
        if (replace) for (let j = items.length - 1; j >= 0; j--) if (items[j]._photo) items.splice(j, 1);   // 先拿掉上一張照片辨識的
        const first = items.length;
        for (const x of res.items) items.push({
          name: x.name, per: x.per, servingGrams: x.servingGrams || 100, fistsPerServing: x.fistsPerServing,
          unit: 'serving', qty: x.servings, slider: 1, source: args.image ? 'ai-photo' : 'ai-text', foodId: '', aiRaw: res.raw,
          ...(args.image ? { _photo: true } : {}),
        });
        if (res.note) status.append(h('div.mu.tiny', 'AI 備註：' + res.note));
        drawItems();
        // 辨識好了：捲到結果，不用自己往下找
      } catch (e) {
        if (busy !== me) return;   // 已被新的辨識取代、或按了 ✕：不要蓋掉新的狀態
        busy = null; showErr(e);
      }
    }

    function drawInput() {
      inputArea.hidden = !L.geminiKey && !LOCAL.has(mode) && items.length > 0;
      if (!LOCAL.has(mode) && (!L.geminiKey || !navigator.onLine)) {
        inputArea.textContent = '';
        inputArea.append(h('div.small.one', { style: { marginTop: '12px', color: 'var(--mu)' } },
          !L.geminiKey ? '照片、文字要先設定 AI 金鑰・' : '現在沒有網路，AI 估算暫時不能用',
          !L.geminiKey ? h('a', { href: 'apikey.html', style: { color: 'var(--ac-tx)', fontWeight: 600 } }, '怎麼申請 ›') : ''));
        return;
      }
      inputArea.textContent = '';
      photoUI = null; redrawList = () => {};
      if (mode === 'photo') {
        const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
        const pick = h('input', { type: 'file', accept: 'image/*', hidden: true });
        const hint = h('input', { type: 'text', placeholder: '補充說明，例如只吃一半', value: hintText, style: { flex: 1, minWidth: 0 } });
        hint.oninput = () => { hintText = hint.value; };
        const onFile = async ev => {
          const f = ev.target.files && ev.target.files[0]; ev.target.value = '';
          if (!f) return;
          try {
            const img = await shrinkImage(f, L.geminiFast !== false ? 512 : 768);   // 速度優先：照片小一點，上傳比較快
            lastImage = img;
            // 從相簿選的照片：用餐時間改成照片的時間（48 小時內、且不是剛拍的）
            const lm = +f.lastModified || 0, age = Date.now() - lm;
            if (!editing && lm && age > 120000 && age < 48 * 3600000) {
              when = new Date(lm); whenIn.value = toLocalInput(when); whenSet = true; drawWhen();
              toast('用餐時間已改成照片的時間 ' + toLocalInput(when).slice(11));
            }
            if (L.keepThumbs) { try { thumb = (await shrinkImage(f, 200, 0.7, true)).dataUrl; thumbFromPhoto = true; } catch (e) { /* 縮圖失敗不影響 */ } }
            drawInput();
            runAI({ image: img, text: hintText.trim(), replace: true });   // 重拍：取代上一張照片辨識出的品項
          } catch (e) { showErr(e); }
        };
        cam.onchange = onFile; pick.onchange = onFile;
        const camBtn = h('button.pri', { type: 'button', onclick: () => cam.click() }, icon('camera'), lastImage ? ' 重拍' : ' 開相機');
        const pickBtn = h('button.ghost', { type: 'button', onclick: () => pick.click() }, icon('image'), lastImage ? ' 換一張' : ' 從相簿選');
        const lock = [camBtn, pickBtn];
        let box = null, overlay = null;
        if (lastImage) {
          overlay = h('div.photo-ov', { hidden: true, 'aria-live': 'polite' });
          // ✕：不要這張照片，連同它辨識出的品項一起拿掉
          const drop = h('button.photo-x', { type: 'button', 'aria-label': '不要這張照片', onclick: () => {
            busy?.abort(); busy = null;
            lastImage = null;
            for (let j = items.length - 1; j >= 0; j--) if (items[j]._photo) items.splice(j, 1);
            if (thumbFromPhoto) { thumb = undefined; thumbFromPhoto = false; }
            status.textContent = '';
            drawInput(); drawItems();
          } }, icon('x'));
          box = h('div.photobox', h('img.preview', { src: lastImage.dataUrl, alt: '餐點照片' }), overlay, drop);
          // 照片一直留著：辨識不對、補了說明、或食物被刪掉了，都可以從這張照片重來
          const again = h('button.ghost', { type: 'button', style: { flex: '0 0 auto' }, onclick: () => { if (lastImage) runAI({ image: lastImage, text: hintText.trim(), replace: true }); } }, '重新辨識');
          lock.push(again);
          hint.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); again.click(); } };
          inputArea.append(box, h('div.row', { style: { marginTop: '8px', gap: '8px' } }, hint, again));
        } else inputArea.append(h('div', { style: { marginTop: '12px' } }, hint));
        photoUI = { box, overlay, lock };
        inputArea.append(
          h('div.grid2', { style: { marginTop: '8px' } }, camBtn, pickBtn), cam, pick,
          h('div.mu.tiny.one', { style: { marginTop: '6px' } }, '照片只送到 Google Gemini 辨識，不存在 app 裡' + (L.keepThumbs ? '（只留小照片）' : '')));
        if (busy) setBusy('辨識照片中…');
      } else if (mode === 'text') {
        const ta = h('textarea', { rows: 2, placeholder: '例如：一碗牛肉麵加滷蛋、一杯無糖豆漿' });
        const go = h('button.pri.full', { type: 'button', onclick: () => { const t = ta.value.trim(); if (t) runAI({ text: t }); else ta.focus(); } }, '估算');
        inputArea.append(h('div', { style: { marginTop: '12px' } }, ta), go, h('div.mu.tiny', { style: { marginTop: '6px' } }, '只送出文字給 Google Gemini 估算。'));
      } else if (mode === 'past') {
        inputArea.append(pastPicker());
      } else {
        const p = foodPicker(f => { items.push(itemFromFood(f)); drawItems(); toast('已加入「' + f.name + '」'); }, { limit: 12, picks, onPack: it => { items.push(it); drawItems(); toast('已加入「' + it.name + '」，可以改克數'); } });
        p.style.marginTop = '12px'; redrawList = p.redraw;
        p.insertBefore(h('div.mu.tiny.one', { style: { marginTop: '6px' } }, '長按可以勾選多項，一次加入或合併成一份'), p.children[1]);
        if (freqRow) { freqRow.style.margin = '12px 0 0'; inputArea.append(freqRow); }
        inputArea.append(p);
      }
    }

    function drawItems() {
      itemsBox.textContent = '';
      if (!L.geminiKey && !LOCAL.has(mode)) inputArea.hidden = items.length > 0;   // 沒金鑰的提示：已經在編輯食物時收起，畫面不擠
      if (thumb) itemsBox.append(h('div.row', { style: { marginBottom: '8px' } }, h('img.thumb', { src: thumb, alt: '' }),
        h('button.link.small', { type: 'button', onclick: () => { thumb = undefined; drawItems(); } }, '不保留照片')));
      items.forEach((it, i) => {
        itemsBox.append(itemCard(it, {
          foldKey: 'meal-editor', onChange: updateTotal,
          onRemove: () => { items.splice(i, 1); drawItems(); },
          onReanalyze: (text, btn) => reanalyze(i, text, btn),
          openEditor: it.source === 'manual' && !it.name,
        }));
      });
      if (items.length > 1) itemsBox.append(mergeBox());
      updateTotal();
    }

    // 合併成一份：攪在一起吃的幾樣變成一項，取名後存進「常用」，下次點一下就好
    function mergeBox() {
      const box = h('div', { style: { marginTop: '8px' } });
      box.append(h('button.ghost.full', { type: 'button', style: { minHeight: '44px' }, onclick: () => {
        box.textContent = '';
        box.append(mergeForm(items, m => { items.splice(0, items.length, m); drawItems(); }, () => drawItems()));
      } }, '把這 ' + items.length + ' 樣合併成一份'));
      return box;
    }
    function mergeForm(list, done, cancel) {
      const name = h('input', { type: 'text', value: mergeItems(list).name, 'aria-label': '合併後的名稱', autocomplete: 'off' });
      const go = h('button.pri', { type: 'button' }, '合併並存到常用');
      name.oninput = () => { go.dataset.same = ''; go.textContent = '合併並存到常用'; };
      go.onclick = () => {
        const m = mergeItems(list); m.name = name.value.trim() || m.name;
        if (findByName(S.foodLibrary, m.name) && !go.dataset.same) { go.dataset.same = 1; go.textContent = '同名，再按更新'; return; }
        m.foodId = rememberFood(m).id;
        done(m); toast('已合併，下次在「常用」點「' + m.name + '」就好');
      };
      setTimeout(() => { if (name.isConnected) { name.focus(); name.select(); } }, 50);
      return h('div', h('div.small.one', { style: { fontWeight: 600, marginBottom: '6px' } }, '取個名字，下次點一下就好'), name,
        h('div.grid2', { style: { marginTop: '8px' } }, h('button.ghost', { type: 'button', onclick: cancel }, '取消'), go));
    }

    // 長按勾選多項（「過去」「常用」共用，換分頁、換關鍵字時勾選都留著）
    const picked = new Map();   // key → 那一列的品項
    let picking = false;
    const pickFoot = h('div.foot', { hidden: true });
    const picks = {
      on: () => picking,
      box: k => picking ? h('input', { type: 'checkbox', checked: picked.has(k), tabIndex: -1, style: { pointerEvents: 'none', flex: '0 0 auto' } }) : '',
      toggle: (k, its) => { picking = true; if (picked.has(k)) picked.delete(k); else picked.set(k, its); if (!picked.size) picking = false; drawPicks(); },
    };
    let redrawList = () => {};
    function endPicks() { picked.clear(); picking = false; drawPicks(); }
    function drawPicks() {
      redrawList();
      pickFoot.textContent = ''; pickFoot.hidden = !picking;
      updateTotal();
      if (!picking) return;
      const list = [...picked.values()].flat();
      const merge = h('button.pri', { type: 'button', disabled: list.length < 2 }, '合併成一份');
      merge.onclick = () => { pickFoot.textContent = ''; pickFoot.append(mergeForm(list, m => { items.push(m); drawItems(); endPicks(); }, drawPicks)); };
      pickFoot.append(
        h('div.row.between', { style: { marginBottom: '6px' } }, h('span.small.one', '已勾 ' + picked.size + ' 項・' + fmtPts(list.reduce((a, it) => a + itemTotals(it).points, 0)) + ' 點'),
          h('button.link.small', { type: 'button', onclick: endPicks }, '取消勾選')),
        h('div.grid2', h('button.ghost', { type: 'button', onclick: () => { items.push(...list); drawItems(); endPicks(); toast('已放進這一餐，按「加入這一餐」就記好了'); } }, '加進這一餐'), merge));
    }

    async function reanalyze(i, text, btn) {
      if (!L.geminiKey) { toast('還沒設定 AI 的 API 金鑰', true); return; }
      const it = items[i];
      const useImg = it.source === 'ai-photo' && lastImage;
      btn.disabled = true; btn.textContent = '辨識中…';
      try {
        const res = await analyzeMeal({ key: L.geminiKey, model: L.geminiModel, api: L.geminiApi, prefer: L.geminiApiOk, fast: L.geminiFast !== false,
          fix: { was: it.name || '未命名', text }, image: useImg ? lastImage : undefined });
        if (!res.items.length) { toast('沒有辨識到食物，請換個說法', true); btn.disabled = false; btn.textContent = '重新估算'; return; }
        items.splice(i, 1, ...res.items.map(x => ({
          name: x.name, per: x.per, servingGrams: x.servingGrams || 100, fistsPerServing: x.fistsPerServing,
          unit: 'serving', qty: x.servings, slider: 1, source: useImg ? 'ai-photo' : 'ai-text', foodId: '', aiRaw: res.raw,
          ...(useImg ? { _photo: true } : {}),
        })));
        drawItems();
        toast('已重新辨識（' + (res.ms / 1000).toFixed(1) + ' 秒）');
      } catch (e) { btn.disabled = false; btn.textContent = '重新辨識'; toast('重新辨識失敗：' + (e.message || e), true); }
    }

    function updateTotal() {
      const ts = items.map(itemTotals);
      const pts = ts.reduce((a, t) => a + t.points, 0), 大卡 = ts.reduce((a, t) => a + t.kcal, 0), pro = ts.reduce((a, t) => a + t.protein, 0);
      if (choice.parentNode) { choice.remove(); saveBtn.hidden = false; }   // 內容變了：收起「現在吃／先存」選項
      saveBtn.disabled = !items.length;
      saveBtn.parentNode && (saveBtn.parentNode.hidden = picking || (!items.length && !editing));   // 還沒選東西：不放按不了的假按鈕
      saveBtn.textContent = items.length ? (editing ? '儲存變更' : '加入這一餐') + '（' + fmtPts(pts) + ' 點）' : (L.geminiKey ? '先拍照、描述或選擇食物' : '先從「常用」選，或自己輸入一項');
      totalTxt.textContent = items.length ? '本餐點數 ' + fmtPts(pts) + ' 點 · ' + Math.round(大卡) + ' 大卡 · 蛋白質 ' + r1(pro) + ' g' : '';
    }

    // 新的一餐按儲存：一律先問「現在吃」或「先存，等一下吃」（一定要選預計時間，斷食和窗口都不變）
    // 補記過去的一餐、而且落在斷食中：問要不要把斷食算到那個時間
    const choice = h('div');
    const fmtAt = d => toLocalInput(d).slice(11);
    function showChoice(at, past) {
      choice.textContent = '';
      const fi = fastInfo();
      if (past) {
        choice.append(
          h('button.pri.full', { type: 'button', style: { background: 'var(--warn)', color: 'var(--on-warn)' }, onclick: () => save({ at, eatNow: true }) }, '吃了，斷食算到 ' + fmtAt(new Date(at))),
          h('button.ghost.full', { type: 'button', style: { marginTop: '8px' }, onclick: () => save({ at }) }, '只補記這一餐，斷食照算'),
          h('button.link.small', { type: 'button', onclick: () => { choice.remove(); saveBtn.hidden = false; } }, '返回'));
        saveBtn.hidden = true; saveBtn.after(choice);
        return;
      }
      const later = h('div', { style: { marginTop: '8px' } });
      const pickLater = () => {
        later.textContent = '';
        const cIn = h('input', { type: 'datetime-local', value: toLocalInput(new Date(Date.now() + 60 * 60000)), 'aria-label': '預計幾點吃' });
        const go = d => { if (!(d instanceof Date) || isNaN(d)) { toast('請選預計時間', true); return; } save({ at: d.toISOString(), pending: true }); };
        later.append(h('div.small.one', { style: { fontWeight: 600, marginBottom: '6px' } }, '預計幾點吃？選了才會存'),
          h('div.grid3', ...[[15, '15 分鐘後'], [30, '30 分鐘後'], [60, '1 小時後']].map(([m, t]) =>
            h('button.ghost', { type: 'button', onclick: () => go(new Date(Date.now() + m * 60000)) }, t))),
          h('div.row', { style: { marginTop: '8px' } }, cIn, h('button.ghost', { type: 'button', style: { flex: '0 0 auto' }, onclick: () => go(new Date(cIn.value)) }, '用這個時間')));
      };
      choice.append(
        h('button.pri.full', { type: 'button', style: fi.fasting ? { background: 'var(--warn)', color: 'var(--on-warn)' } : null, onclick: () => save({ at, eatNow: true }) }, fi.fasting ? '現在吃，結束斷食' : '現在吃'),
        h('button.ghost.full', { type: 'button', style: { marginTop: '8px' }, onclick: pickLater }, '先存，等一下吃'),
        later,
        h('button.link.small', { type: 'button', onclick: () => { choice.remove(); saveBtn.hidden = false; } }, '返回'));
      saveBtn.hidden = true; saveBtn.after(choice);
    }

    saveBtn.onclick = () => {
      if (!items.length) return;
      const at = (whenSet ? when : new Date()).toISOString();
      if (wasPending) return save({ at, pending: true });   // 改「先存」那一餐：還是先存，等你按「結束斷食」
      const t = new Date(at).getTime(), fi = fastInfo();
      // 這一餐的時間落在進行中的斷食裡（忘了按結束斷食）：斷食自動在這一餐的時間結束（使用者要的）
      const inFast = fi.fasting && t >= fi.start && t <= Date.now() + 60000;
      if (editing) return save({ at, autoEnd: inFast });
      if (Math.abs(Date.now() - t) < 10 * 60000) return showChoice(at, false);        // 現在：問現在吃還是先存
      if (inFast) return save({ at, autoEnd: true });                                 // 補記斷食中的一餐
      if (fi.fasting && t >= fi.start) return showChoice(at, true);                  // 預計之後吃
      save({ at });
    };

    function save({ at, pending = false, eatNow = false, autoEnd = false }) {
      const group = editing ? o.group : uid('g');
      if (editing) S.meals = S.meals.filter(m => m.group !== o.group);
      items.forEach((it, i) => {
        const t = itemTotals(it);
        if (!editing) markUsed(it);
        S.meals.push({
          id: it._id || uid('m'), group, at, name: (it.name || '').trim() || '未命名',
          unit: it.unit, qty: it.qty, slider: it.slider, servingGrams: it.servingGrams, fistsPerServing: it.fistsPerServing,
          per: { ...it.per }, kcal: t.kcal, protein: t.protein, carb: t.carb, fat: t.fat, fiber: t.fiber, points: t.points,
          source: it.source, foodId: it.foodId || '', ...(it.aiRaw ? { aiRaw: it.aiRaw } : {}), ...(i === 0 && thumb ? { thumb } : {}),
          ...(pending ? { pending: true } : {}),
          ...(editing && editing.some(m => m.notDup) ? { notDup: true } : {}),
        });
      });
      // 只有選了「現在吃，結束斷食」才結束斷食（記下是這一餐結束的，刪掉這一餐時會接回來）；其他情況都不動斷食
      if (eatNow) { closeFastsForMeal(S.fasts, at, group); eatPending(S.meals, S.fasts, at); }   // 之前先存的也一起算這一刻吃的
      else if (autoEnd) closeFastsForMeal(S.fasts, at, group);   // 補記的一餐：斷食算到這一餐（刪掉這一餐會接回來）
      else if (!pending) {
        if (editing) for (const x of S.fasts) if (x.endedBy === group && x.prevEnd) { x.end = x.prevEnd; delete x.prevEnd; delete x.endedBy; }   // 改時間：先還原，再照新時間判斷
        pullFastEndForMeal(S.fasts, at, group);
      }   // 補記的一餐落在剛結束的斷食裡：斷食結束時間拉到這一餐（使用者要的）
      S.meals.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
      const ok = commit();
      closeSheet();
      if (ok) requestAdvice(group);
      const pts = fmtPts(items.reduce((a, it) => a + itemTotals(it).points, 0));
      toast(!ok ? '儲存失敗：手機空間不夠' : pending ? '已先存，預計 ' + fmtAt(new Date(at)) + ' 吃；要吃時按「結束斷食」'
        : (editing ? '已更新這一餐' : '已加入，' + pts + ' 點') + (autoEnd ? '；斷食自動在 ' + fmtAt(new Date(at)) + ' 結束' : ''), !ok);
      if (ok && eatNow) gears();   // 跟「結束斷食」按鈕一樣的特效和音效
    }

    // 常吃：最常吃、最近吃的組合，點一下放進這一餐（不用 AI、不用網路）
    const freq = editing ? [] : frequentMeals(S.meals);
    const freqRow = freq.length ? h('div.pills', { style: { display: 'flex', gap: '6px', margin: '0 0 12px' } },
      h('span.small.mu', { style: { alignSelf: 'center', flex: '0 0 auto' } }, '常吃'),
      ...freq.map(f => h('button.ghost.small', { type: 'button', style: { maxWidth: '62vw' }, title: f.label, onclick: () => {
        for (const m of f.items) items.push({ name: m.name, per: { ...m.per }, servingGrams: m.servingGrams, fistsPerServing: m.fistsPerServing,
          unit: m.unit, qty: m.qty, slider: m.slider, source: m.source, foodId: m.foodId });
        drawItems(); toast('已放進這一餐，按「加入這一餐」就記好了');
      } }, f.label + '・' + fmtPts(f.points) + ' 點'))) : '';

    // 過去：所有吃過的餐（一樣的只留最近一次），搜尋、點一下放進這一餐（不用 AI、不用網路，不用先存成常用）
    function pastPicker() {
      const box = h('div', { style: { marginTop: '12px' } });
      const q = h('input', { type: 'search', placeholder: '搜尋吃過的…', autocomplete: 'off', 'aria-label': '搜尋吃過的' });
      const list = h('div.list', { style: { marginTop: '6px' } });
      const LIMIT = 30;
      const draw = () => {
        list.textContent = '';
        const hits = pastMeals(S.meals, q.value);
        if (!hits.length) { list.append(h('div.empty', q.value ? '找不到「' + q.value + '」' : '還沒有記過的餐。')); return; }
        for (const f of hits.slice(0, LIMIT)) {
          const d = new Date(f.last);
          const copy = () => f.items.map(m => ({ name: m.name, per: { ...m.per }, servingGrams: m.servingGrams, fistsPerServing: m.fistsPerServing,
            unit: m.unit, qty: m.qty, slider: m.slider, source: m.source, foodId: m.foodId }));
          const toggle = () => picks.toggle('p|' + f.key, copy());
          list.append(tapOrHold(h('div.it', picks.box('p|' + f.key),
            h('div.grow', h('div.one', f.label), h('div.mu.tiny.one', (d.getMonth() + 1) + '/' + d.getDate() + (f.count > 1 ? '・吃過 ' + f.count + ' 次' : ''))),
            h('span.pts.num', fmtPts(f.points) + ' 點')),
          () => { if (picking) { toggle(); return; } items.push(...copy()); drawItems(); toast('已放進這一餐，按「加入這一餐」就記好了'); }, toggle));
        }
        if (hits.length > LIMIT) list.append(h('div.mu.tiny', { style: { textAlign: 'center', padding: '8px 0' } }, '還有 ' + (hits.length - LIMIT) + ' 筆，輸入關鍵字縮小範圍'));
      };
      q.oninput = draw; redrawList = draw;
      box.append(q, h('div.mu.tiny.one', { style: { marginTop: '6px' } }, '長按可以勾選多項，一次加入或合併成一份'), list);
      draw();
      return box;
    }

    drawTabs();
    sh.append(whenRow, tabs, inputArea, status, itemsBox,
      h('button.ghost.full', { type: 'button', style: { minHeight: '48px', marginTop: '12px' }, onclick: () => { items.push(blankItem()); drawItems(); } }, icon('plus'), ' 自己輸入一項'),
      h('div.foot', saveBtn, totalTxt), pickFoot);
    if (editing) {
      const del = h('button.danger.full', { type: 'button' }, icon('trash'), ' 刪除這一餐');
      del.onclick = () => {
        if (!del.dataset.c) { del.dataset.c = 1; del.textContent = '再按一次確認刪除'; setTimeout(() => { del.dataset.c = ''; del.textContent = '刪除這一餐'; }, 3000); return; }
        S.meals = S.meals.filter(m => m.group !== o.group);
        const back = reopenFastsForMeal(S.fasts, o.group);
        commit(); closeSheet(); toast(back ? '已刪除這一餐，斷食接回來了' : '已刪除這一餐');
      };
      sh.append(del);
      mode = 'library';
      drawTabs();
    }
    drawInput();
    drawItems();
  }, () => { busy?.abort(); if (o.onDone) setTimeout(o.onDone, 350); });
}
