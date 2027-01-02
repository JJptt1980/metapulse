/* 設定 → 同步與匯入 → 「備案同步」小格：設同步密碼、轉信站清單、待送幾則 */
import { h, toast, tip, hm } from './common.js';
import { localDate } from '../points.js';
import { md } from '../records.js';
import { relayOn, relayEnable, relayDisable, relaySetHosts, relayHosts, relayPoll, relayFlush, pendingCount, onRelay, DEFAULT_HOSTS, eatsHosts, setEats, eatsInfo } from '../relay.js';

export function relayPart() {
  const sum = h('span');
  const body = h('div');
  const draw = () => {
    const n = pendingCount();
    sum.textContent = relayOn() ? (n ? n + ' 則待送' : '已開啟') : '未開啟';
    sum.style.color = relayOn() && n ? 'var(--warn)' : '';
    body.textContent = '';
    if (!relayOn()) {
      const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '同步密碼（至少 8 個字）', style: { width: '100%' } });
      const go = h('button.pri.full', { type: 'button', style: { marginTop: '8px' }, onclick: async () => {
        if ((pw.value || '').length < 8) { toast('密碼至少 8 個字', true); return; }
        go.disabled = true; go.textContent = '設定中…';
        try { await relayEnable(pw.value); pw.value = ''; toast('✓ 已開啟備案同步'); } catch (e) { toast('開啟失敗：' + (e.message || e), true); }
        draw();
      } }, '開啟備案同步');
      body.append(pw, go);
    } else {
      const hosts = h('textarea', { rows: 3, style: { width: '100%', fontSize: '13px' } });
      hosts.value = relayHosts().join('\n');
      const mine = eatsHosts().length > 0, ei = eatsInfo();
      const eat = h('input', { type: 'checkbox', checked: ei.on, style: { width: '22px', height: '22px', flex: '0 0 auto' }, onchange: () => { toast(eat.checked ? '已打開，開始傳給 Mac' : '已關閉，不再傳'); setEats(eat.checked); } });
      if (mine) body.append(h('label.row', { style: { gap: '10px', minHeight: '44px', alignItems: 'center', cursor: 'pointer' } }, eat, h('span.grow.one', '用餐時間傳給 Mac'),
        ei.on ? h('span.mu.small.num', { style: { flex: '0 0 auto' } }, ei.at ? '上次 ' + md(localDate(new Date(ei.at))) + ' ' + hm(ei.at) : '還沒傳到') : null),
        tip('只傳吃東西的時間和食物名稱，不傳熱量、照片、體重。先在手機上加密，只送到你自己的私人網路主機（網址結尾是 .ts.net），不經過公開轉信站。第一次傳最近 60 天，之後只傳新增、改過或刪掉的。Mac 沒開時會等下次再傳；關掉再打開，會全部重傳一次。'));
      body.append(
        h('div.grid2', h('button.ghost', { type: 'button', onclick: async () => { await relayFlush(); await relayPoll(); toast('已收送一次'); } }, '立即收送'),
          h('button.ghost', { type: 'button', onclick: () => { relayDisable(); toast('已關閉備案同步'); } }, '關閉')),
        h('div.small.mu', { style: { margin: '8px 0 4px' } }, '轉信站（一行一個，https 開頭）'), hosts,
        h('button.ghost.full', { type: 'button', style: { marginTop: '6px' }, onclick: () => {
          const l = hosts.value.split('\n').map(x => x.trim()).filter(x => /^https:\/\//.test(x));
          relaySetHosts(l.length ? l : DEFAULT_HOSTS); toast('已存轉信站'); } }, '存轉信站'));
    }
    body.append(tip('Google Drive 送不到（或沒連 Drive）時，改把「有改到的記錄」先在手機上加密，再送到轉信站；另一支手機設同一個同步密碼就收得到。轉信站只看得到亂碼，最多保留 12 小時。送不到的會排成「待送」，每 2 分鐘補送一次。',
      h('br'), '密碼不會存下來，也沒辦法找回；兩支手機要設一模一樣的密碼。關閉後，待送的也會清掉（資料還在手機裡）。'));
  };
  onRelay(() => { if (sum.isConnected || body.isConnected) draw(); });
  draw();
  return { sum, body: [body] };
}
