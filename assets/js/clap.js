/* 拍手ボタン。2027年1月1日 0:00（日本時間）に現れる。
   押した回数は2秒ごとにまとめて Apps Script に送り、スプレッドシートに日別で記録する。
   画面に出すのは、その人がこのブラウザで押した回数だけ（合計は出さない）。 */
(function () {
  'use strict';
  var API = (window.SVARAC_CLAP && window.SVARAC_CLAP.api) || '';
  var LAUNCH = Date.parse('2027-01-01T00:00:00+09:00');
  var root = document.getElementById('clap');
  if (!root) return;
  var btn = root.querySelector('.clap__btn');
  var num = root.querySelector('.clap__num');
  var live = document.getElementById('clap-live');

  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  var cid = store('svarac_clap_cid');
  if (!cid || !/^[A-Za-z0-9_-]{8,64}$/.test(cid)) {
    cid = ''; var abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (var i = 0; i < 24; i++) cid += abc.charAt(Math.floor(Math.random() * abc.length));
    store('svarac_clap_cid', cid);
  }
  var count = parseInt(store('svarac_clap_n') || '0', 10) || 0;
  var pending = 0, bump = false, upAt = 0, keyT = 0, idleT = 0, liveT = 0;

  function show() {
    root.hidden = false;
    render(false);
    live.textContent = 'あなたの拍手 ' + count + '回';
  }
  function render(animate) {
    num.textContent = String(count);
    num.classList.toggle('is-big', count >= 1000);
    num.classList.remove('bump-a', 'bump-b', 'bump-c', 'bump-d');
    if (animate) { bump = !bump; num.classList.add(count >= 100 ? (bump ? 'bump-c' : 'bump-d') : (bump ? 'bump-a' : 'bump-b')); }
  }

  // ---- 送信（まとめて送る。ページを閉じるときも送る）
  function send(beacon) {
    if (!API || pending <= 0) return;
    var n = pending; pending = 0;
    var body = JSON.stringify({ cid: cid, n: n });
    if (beacon && navigator.sendBeacon) {
      if (navigator.sendBeacon(API, new Blob([body], { type: 'text/plain;charset=utf-8' }))) return;
    }
    fetch(API, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body })
      .catch(function () { pending += n; });
  }
  setInterval(function () { send(false); }, 2000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') send(true); });
  window.addEventListener('pagehide', function () { send(true); });

  // ---- 押した感じ：指が触れたら沈み、離したら戻る。数えるのは click（キーボードでも押せる）
  btn.addEventListener('pointerdown', function () { clearTimeout(keyT); btn.classList.add('is-down'); });
  btn.addEventListener('pointerup', function () { upAt = Date.now(); btn.classList.remove('is-down'); });
  btn.addEventListener('pointercancel', function () { btn.classList.remove('is-down'); });
  btn.addEventListener('pointerleave', function () { btn.classList.remove('is-down'); });
  btn.addEventListener('click', function () {
    if (Date.now() < LAUNCH) return;
    count += 1; pending += 1;
    store('svarac_clap_n', String(count));
    render(true);
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) {} }
    if (Date.now() - upAt > 300) {                      // キーボード・読み上げで押したとき
      btn.classList.add('is-down'); clearTimeout(keyT);
      keyT = setTimeout(function () { btn.classList.remove('is-down'); }, 90);
    }
    btn.classList.remove('is-idle'); clearTimeout(idleT);
    idleT = setTimeout(function () { btn.classList.add('is-idle'); }, 8000);
    clearTimeout(liveT);
    liveT = setTimeout(function () { live.textContent = 'あなたの拍手 ' + count + '回'; }, 700);
  });

  // ---- 1月1日 0:00 に表示（それまでは隠したまま。ページを開いたまま年をまたいでも出る）
  var wait = LAUNCH - Date.now();
  if (wait <= 0) show();
  else if (wait < 2147483647) setTimeout(show, wait);
})();
