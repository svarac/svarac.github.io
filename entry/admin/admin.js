/* SVARAC 提出管理 — guests, submission status, review, downloads, proxy entry and X contact shortcuts. */
(function () {
  'use strict';
  const SV = window.SV, $ = SV.$, $$ = SV.$$, esc = SV.esc;
  const app = $('#app');
  const KEY = 'svarac_admin_pw';
  const local = SV.local;
  const STATUS = ['', '新着', '再提出', '不備あり', 'OK'];
  const ST_LABEL = { '': '未提出', '新着': '未確認', '再提出': '再提出', '不備あり': '不備あり', 'OK': 'OK' };
  const ST_CLASS = { '': 'st-none', '新着': 'st-new', '再提出': 'st-re', '不備あり': 'st-ng', 'OK': 'st-ok' };
  const ST_ORDER = { '再提出': 0, '新着': 1, '不備あり': 2, '': 3, 'OK': 4 };
  const TPL = [['request', '依頼'], ['remind', 'リマインド'], ['ng', '不備連絡'], ['ok', '確認OK']];
  const KEYS = ['a', 'b', 'c', 'd'];
  const ICON_MAX = 10 * 1024 * 1024;
  const NEW_TYPE = 'D';   // 新しく登録するゲストの種類（しばらくはドパヅメ。クイズ大会をやるときは 'A' に戻す）

  let pw = SV.store.get(KEY) || local.get(KEY) || '';
  let D = null;                 // { guests, settings, links }
  const details = {};           // guestId -> guestDetail
  const blobs = {};             // fileId -> Promise<Blob>
  const filter = { status: 'all', date: 'all', q: '' };

  function A(action, data, opt) {
    return SV.api(action, Object.assign({ pw: pw }, data || {}), opt).catch(function (err) {
      if (/パスワードが違います/.test(err.message)) logout();
      throw err;
    });
  }
  function load() { return A('adminData').then(function (r) { D = r; return r; }); }
  function guestOf(id) { return (D.guests || []).filter(function (g) { return g.id === id; })[0]; }
  function asFlowGuest(g) {
    const s = g.sum || {};
    return { id: g.id, name: String(g.name), yomi: String(g.yomi), type: g.type, done: { quiz: !!s.quizAt, intro: !!s.intro, quizAudio: !!s.quizAudio, cm: !!s.cm, dopa: !!s.dopa, icon: !!g.icon, giga: !!s.giga } };
  }
  function logout() {
    pw = ''; D = null;
    SV.store.del(KEY); local.del(KEY);
    if (location.hash) location.hash = ''; else route();
  }
  function shortAt(at) { return at ? String(at).slice(5, 16) : ''; }
  function typeLabel(t) { return t === 'B' ? 'B ボイメのみ' : t === 'C' ? 'C CMのみ' : t === 'D' ? 'D ドパヅメ' : t === 'Z' ? 'Z スタッフ' : 'A クイズ案＋ボイメ'; }
  function asksQuiz(g) { return g.type !== 'B' && g.type !== 'C' && g.type !== 'D' && g.type !== 'Z'; }
  const DOPA_SEC = 20;   // ドパヅメの音声の長さ（これを超えたら ⚠。配信では20秒で切る）
  function overDopa(f) { return Number(f && f.dur) > DOPA_SEC + 0.4; }
  /* adopted quiz questions: [1], [2] or [1, 2] (none: []) */
  function adoptNos(g) {
    if (!g.adoptQuiz) return [];
    return String(g.adoptNos || '').split(/[^0-9]+/).map(Number).filter(function (n, i, a) { return (n === 1 || n === 2) && a.indexOf(n) === i; }).sort();
  }
  function adoptLabel(nos) { return nos.length === 2 ? '2問とも' : nos.length ? '第' + nos[0] + '問' : ''; }
  /* the audio fields a guest is asked for, plus any other kind they happen to have handed in (staff: only what was handed in) */
  function audioSlots(g) {
    const s = g.sum || {};
    const all = [['intro', '自己紹介', s.intro], ['quizAudio', 'クイズ', s.quizAudio], ['cm', 'CM', s.cm], ['dopa', 'ドパヅメ', s.dopa]];
    const want = g.type === 'C' ? ['cm'] : g.type === 'D' ? ['dopa'] : g.type === 'Z' ? [] : ['intro', 'quizAudio'];
    return all.filter(function (x) { return x[2] || want.indexOf(x[0]) >= 0; });
  }
  function stBadge(s) {
    s = s || '';
    if (!(s in ST_LABEL)) return '<span class="st st-none">' + esc(s) + '</span>';   // typed by hand in the sheet
    return '<span class="st ' + ST_CLASS[s] + '">' + ST_LABEL[s] + '</span>';
  }
  function stOrder(g) {
    if (g.type === 'Z' && !g.status) return 5;   // staff with nothing to check go last
    const o = ST_ORDER[g.status || ''];
    return o === undefined ? 3 : o;
  }
  /* ---------- icons ---------- */
  function iconFile(g) { return g.iconName || (SV.safeName(g.name) + '_アイコン.jpg'); }
  function avatar(g, big) {
    const cls = 'ava' + (big ? ' ava--lg' : '');
    if (g.icon && g.iconThumb) return '<span class="' + cls + '"><img src="' + esc(g.iconThumb) + '" alt=""></span>';
    if (g.icon) return '<span class="' + cls + '" title="アイコン登録済み">' + SV.icon.image + '</span>';
    // first letter or digit of the name (names may start with an emoji or symbols)
    const m = String(g.name || '').match(/[\p{Lu}\p{Ll}\p{Lt}\p{Lo}\p{Nd}]/u);
    return '<span class="' + cls + ' ava--none" title="アイコン未登録">' + esc(m ? m[0] : '?') + '</span>';
  }
  const makeThumb = SV.makeThumb, isIconFile = SV.isIconFile;   // shared with the public ドパヅメ form (common.js)
  const copy = SV.copy;
  function save(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  }
  function getBlob(fileId) {
    if (!blobs[fileId]) {
      blobs[fileId] = A('fileData', { fileId: fileId }, { timeout: 330000 }).then(function (r) {
        const bin = atob(r.data), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Blob([bytes], { type: r.mime || 'application/octet-stream' });
      }).catch(function (err) { delete blobs[fileId]; throw err; });
    }
    return blobs[fileId];
  }
  /* one file at a time, so a big set doesn't hit Google with many large downloads at once */
  function zipFiles(parts, zipName, btn) {
    if (!window.JSZip) return Promise.reject(new Error('ZIPの部品を読み込めませんでした。ページを再読み込みしてください'));
    let got = 0;
    const label = btn.innerHTML;
    const step = function () { btn.innerHTML = '<span class="spin"></span>ZIPを作っています…（' + got + '/' + parts.length + '）'; };
    btn.disabled = true; step();
    return parts.reduce(function (chain, f) {
      return chain.then(function (list) {
        return getBlob(f.id).then(function (b) { got++; step(); return list.concat([b]); });
      });
    }, Promise.resolve([])).then(function (list) {
      const zip = new window.JSZip();
      list.forEach(function (blob, i) { zip.file(parts[i].dl, blob); });
      return zip.generateAsync({ type: 'blob', compression: 'STORE' });
    }).then(function (z) { save(z, zipName); }).finally(function () { btn.disabled = false; btn.innerHTML = label; });
  }
  /* 名前_自己紹介.wav / 名前_クイズ1.wav, 名前_クイズ2.wav … (numbered only when there are several) */
  function dlName(g, label, fileName, no, count) {
    return SV.safeName(g.name) + '_' + label + (count > 1 ? no : '') + (SV.ext(fileName) ? '.' + SV.ext(fileName) : '');
  }
  function slotFiles(g, label, sl) {
    const files = (sl && sl.files) || [];
    return files.map(function (f, i) {
      return { id: f.id, name: f.name, size: f.size, dur: f.dur, label: label + (files.length > 1 ? (i + 1) : ''), dl: dlName(g, label, f.name, i + 1, files.length) };
    });
  }

  /* ---------- shell ---------- */
  function shell(opt, body) {
    const back = opt.back !== undefined
      ? '<a class="bar__back" href="' + opt.back + '">' + SV.icon.back + (opt.backLabel || '一覧') + '</a>'
      : '<img class="bar__logo" src="../assets/img/logo_svarac_mono-white.svg" alt="SVARAC" width="72" height="22">';
    app.innerHTML =
      '<header class="bar adm-bar">' + back + '<h1 class="bar__title">' + esc(opt.title || '提出管理') + '</h1>' +
        '<nav class="adm-bar__nav">' + (opt.hideJingle ? '' : '<a class="btn btn--ghost btn--sm" href="#jingle">ジングル</a>') + (opt.hideSettings ? '' : '<a class="btn btn--ghost btn--sm" href="#settings">設定</a>') + '</nav>' +
      '</header>' +
      '<main class="wrap wrap--wide page">' + body + '</main>';
    window.scrollTo(0, 0);
  }
  function renderLoading() { shell({}, '<div class="loading"><span class="spin"></span>読み込んでいます…</div>'); }
  function renderError(err) {
    shell({}, '<p class="notice notice--err">' + esc(err.message) + '</p><div class="actions"><button class="btn btn--line btn--lg" id="retry">もう一度読み込む</button></div>');
    $('#retry').addEventListener('click', function () { D = null; route(); });
  }

  /* ---------- login ---------- */
  function renderLogin(msg) {
    app.innerHTML =
      '<main class="wrap adm-login">' +
        '<img src="../assets/img/logo_full.svg" alt="SVARAC" width="1309" height="507">' +
        '<h1>提出管理</h1>' +
        (SV.ready ? '' : '<p class="notice notice--err">config.js に受け皿のURLがまだ入っていません。</p>') +
        '<form class="card" novalidate>' +
          '<div class="field"><label for="pw">パスワード</label><input class="input" type="password" id="pw" autocomplete="current-password" required></div>' +
          '<label class="check"><input type="checkbox" id="keep">このブラウザでログインを保持する</label>' +
          '<p class="err" id="login-err">' + esc(msg || '') + '</p>' +
          '<button class="btn btn--red btn--lg btn--block" type="submit">ログイン</button>' +
        '</form>' +
      '</main>';
    const form = $('form', app), input = $('#pw'), err = $('#login-err');
    input.focus();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      const val = input.value;
      if (!val) { err.textContent = 'パスワードを入力してください'; return; }
      const btn = $('button[type=submit]', form);
      btn.disabled = true; btn.innerHTML = '<span class="spin"></span>確認中…';
      SV.api('login', { pw: val }).then(function () {
        pw = val;
        SV.store.set(KEY, val);
        if ($('#keep').checked) local.set(KEY, val);
        route();
      }, function (e2) {
        btn.disabled = false; btn.textContent = 'ログイン';
        err.textContent = e2.message;
      });
    });
  }

  /* ---------- list ---------- */
  function progChips(g) {
    const s = g.sum || {}, out = [];
    const chip = function (label, st) {
      const cls = st === 'ok' ? 'pc--ok' : st === 'giga' ? 'pc--giga' : st === 'adopt' ? 'pc--adopt' : 'pc--no';
      const mark = st === 'ok' ? '✓' : st === 'giga' ? 'ギガ' : st === 'adopt' ? '★' : '−';
      return '<span class="pc ' + cls + '">' + mark + ' ' + label + '</span>';
    };
    const an = adoptNos(g);
    if (an.length) out.push(chip('クイズ採用（' + adoptLabel(an) + '）', 'adopt'));
    else if (asksQuiz(g) || s.quizAt) out.push(chip('クイズ案', s.quizAt ? 'ok' : 'no'));
    const n = function (sl) { return sl && sl.files && sl.files.length > 1 ? ' ×' + sl.files.length : ''; };
    audioSlots(g).forEach(function (x) {
      const name = x[0] === 'quizAudio' ? 'クイズ音源' : x[0] === 'cm' ? 'CM音源' : x[0] === 'dopa' ? 'ドパヅメ音声' : x[1];
      const over = x[0] === 'dopa' && x[2] && x[2].files.some(overDopa) ? ' ⚠' + DOPA_SEC + '秒超え' : '';
      out.push(chip(name + n(x[2]) + over, x[2] ? 'ok' : s.giga ? 'giga' : 'no'));
    });
    if (g.type === 'D') out.push(chip('アイコン', g.icon ? 'ok' : 'no'));
    return out.join('');
  }
  function matches(g) {
    const st = g.status || '';
    if (filter.status === 'todo' && !(st === '新着' || st === '再提出')) return false;
    if (filter.status === 'staff' && g.type !== 'Z') return false;
    if (filter.status === '' && (st || g.type === 'Z')) return false;   // 「未提出」にスタッフは入れない
    if ((filter.status === '不備あり' || filter.status === 'OK') && st !== filter.status) return false;
    if (filter.date !== 'all' && String(g.date) !== filter.date) return false;
    if (filter.q) {
      const q = SV.kana(filter.q);
      if (SV.kana(g.name).indexOf(q) < 0 && SV.kana(g.yomi).indexOf(q) < 0 && SV.kana(g.x).indexOf(q) < 0) return false;
    }
    return true;
  }
  function renderList() {
    const all = D.guests.slice().sort(function (a, b) {
      const d = stOrder(a) - stOrder(b);
      return d || (a.yomi < b.yomi ? -1 : a.yomi > b.yomi ? 1 : 0);
    });
    const dates = all.map(function (g) { return String(g.date); }).filter(function (d, i, arr) { return d && arr.indexOf(d) === i; }).sort();
    if (filter.date !== 'all' && dates.indexOf(filter.date) < 0) filter.date = 'all';
    const inDate = all.filter(function (g) { return filter.date === 'all' || String(g.date) === filter.date; });
    const count = function (fn) { return inDate.filter(fn).length; };
    const chips = [
      ['all', 'すべて', inDate.length],
      ['todo', '要確認', count(function (g) { return g.status === '新着' || g.status === '再提出'; })],
      ['不備あり', '不備あり', count(function (g) { return g.status === '不備あり'; })],
      ['', '未提出', count(function (g) { return !g.status && g.type !== 'Z'; })],
      ['OK', 'OK', count(function (g) { return g.status === 'OK'; })],
    ];
    const staff = count(function (g) { return g.type === 'Z'; });
    if (staff) chips.push(['staff', 'スタッフ', staff]);
    else if (filter.status === 'staff') filter.status = 'all';
    const errs = D.errors || [];
    shell({},
      (errs.length ? '<p class="notice notice--err" style="margin-bottom:16px">直近7日で、受け皿に想定外のエラーが' + errs.length + '件ありました（最新：' + esc(errs[0].at.slice(5, 16)) + '）。送れなかったゲストがいないか確認してください。くわしくはスプレッドシートの「エラー記録」シートにあります。</p>' : '') +
      '<div class="adm-head"><h2 class="adm-h">ゲスト一覧<small>' + all.length + '人</small></h2><div class="adm-head__btns">' +
        '<button type="button" class="btn btn--line" id="icons-zip" hidden></button><a class="btn btn--gold" href="#new">＋ ゲストを登録</a></div></div>' +
      (all.length ? '<div class="adm-filters">' +
        '<div class="chips">' + chips.map(function (c) {
          return '<button type="button" class="chip" data-st="' + esc(c[0]) + '" aria-pressed="' + (filter.status === c[0]) + '">' + c[1] + ' <b>' + c[2] + '</b></button>';
        }).join('') + '</div>' +
        '<div class="adm-filter-row">' +
          '<select class="select" id="f-date" aria-label="回で絞り込み"><option value="all">すべての回</option>' + dates.map(function (d) {
            return '<option value="' + esc(d) + '"' + (filter.date === d ? ' selected' : '') + '>回 ' + esc(d) + '</option>';
          }).join('') + '</select>' +
          '<input class="input" type="search" id="f-q" placeholder="名前・読み・XのIDで探す" value="' + esc(filter.q) + '" aria-label="ゲストを探す">' +
        '</div></div>' +
        '<ul class="glist" id="glist"></ul>'
      : '<div class="empty-state"><p>まだゲストが登録されていません。</p><a class="btn btn--gold btn--lg" href="#new">＋ 最初のゲストを登録</a></div>'));
    if (!all.length) return;
    const listEl = $('#glist'), iconsBtn = $('#icons-zip');
    let iconRows = [];
    function draw() {
      const rows = all.filter(matches);
      iconRows = rows.filter(function (g) { return !!g.icon; });
      iconsBtn.hidden = !iconRows.length;
      iconsBtn.textContent = 'アイコンをZIPでDL（' + iconRows.length + '人）';
      listEl.innerHTML = rows.length ? rows.map(function (g) {
        const s = g.sum || {};
        return '<li><a class="grow" href="#g/' + esc(g.id) + '">' + avatar(g) +
          '<div class="grow__main">' +
            '<div class="grow__name">' + esc(g.name) + '<small>' + esc(g.yomi) + '</small></div>' +
            '<div class="grow__tags"><span class="pill pill--type">' + typeLabel(g.type) + '</span>' + (g.date ? '<span class="pill">回 ' + esc(g.date) + '</span>' : '') +
              (g.open === false || String(g.open).toUpperCase() === 'FALSE' ? '<span class="pill pill--warn">受付停止</span>' : '') + '</div>' +
            '<div class="prog">' + progChips(g) + '</div>' +
          '</div>' +
          '<div class="grow__side">' + (g.type === 'Z' && !g.status ? '' : stBadge(g.status)) + (s.lastAt ? '<span class="grow__at">最終 ' + esc(shortAt(s.lastAt)) + '</span>' : '') + '</div>' +
        '</a></li>';
      }).join('') : '<li class="empty-state">該当するゲストはいません</li>';
    }
    draw();
    $$('.chip[data-st]').forEach(function (b) {
      b.addEventListener('click', function () {
        filter.status = b.getAttribute('data-st');
        $$('.chip[data-st]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        draw();
      });
    });
    iconsBtn.addEventListener('click', function () {
      // the icons of the guests shown right now (filters apply)
      const tag = filter.date !== 'all' ? filter.date : dates.length === 1 ? dates[0] : 'すべて';
      const parts = iconRows.map(function (g) { return { id: String(g.icon), dl: iconFile(g) }; });
      zipFiles(parts, 'アイコン_' + SV.safeName(tag) + '.zip', iconsBtn).catch(function (err) { SV.toast(err.message); });
    });
    $('#f-date').addEventListener('change', function (e) { filter.date = e.target.value; renderList(); });
    $('#f-q').addEventListener('input', function (e) { filter.q = e.target.value.trim(); draw(); });
  }

  /* ---------- detail ---------- */
  function fillTpl(key, g, memo) {
    const tpl = D.settings['tpl_' + key] || '';
    return tpl.replace(/\{名前\}/g, g.name)
      .replace(/\{URL\}/g, D.settings.url || '')
      .replace(/\{内容\}/g, g.type === 'B' || g.type === 'Z' ? 'ボイメ' : g.type === 'C' ? 'CMの音源' : g.type === 'D' ? 'ドパヅメの音声（20秒）とアイコン画像' : 'クイズ案（2問）とボイメ')
      .replace(/\{メモ\}/g, memo || '（ここに修正してほしい内容）');
  }
  function defaultTpl(status) { return !status ? 'request' : status === '不備あり' ? 'ng' : status === 'OK' ? 'ok' : 'ok'; }

  function quizBlock(r, adopted) {
    return [1, 2].map(function (n) {
      const p = 'q' + n, ans = r[p + 'ans'], on = !!adopted && adopted.indexOf(n) >= 0;
      return '<div class="qv' + (on ? ' qv--adopt' : '') + '"><div class="qv__h"><span class="no">Q' + n + '</span>第' + n + '問' + (on ? '<span class="adopt-pill">採用</span>' : '') + '</div>' +
        '<p class="qv__text">' + esc(r[p]) + '</p>' +
        '<ul class="opts">' + KEYS.map(function (k) {
          const q = { ans: ans };
          KEYS.forEach(function (x) { q[x] = r[p + x]; });
          return SV.quizOptHtml(q, k);
        }).join('') + '</ul></div>';
    }).join('') + (r.note ? '<div class="qnote"><b>備考・メッセージ</b>' + esc(r.note) + '</div>' : '');
  }
  function quizText(g, r) {
    return g.name + '\n' + [1, 2].map(function (n) {
      const p = 'q' + n;
      return '【第' + n + '問】' + r[p] + '\n' + KEYS.filter(function (k) { return !SV.isBlankChoice(r[p + k]); }).map(function (k) { return k.toUpperCase() + '. ' + r[p + k]; }).join('\n') + '\n正解：' + r[p + 'ans'];
    }).join('\n\n') + (r.note ? '\n\n備考：' + r.note : '');
  }
  function audioSlot(g, label, sl) {
    if (!sl) return '<div class="arow arow--none"><span class="arow__h">' + label + '</span><span class="empty">未提出</span></div>';
    return slotFiles(g, label, sl).map(function (f) {
      return '<div class="arow" data-file="' + esc(f.id) + '" data-name="' + esc(f.dl) + '">' +
        '<div class="arow__top"><span class="arow__h">' + esc(f.label) + '</span><span class="arow__info">' + esc([SV.dur(f.dur), SV.bytes(f.size), '提出 ' + shortAt(sl.at)].filter(Boolean).join('・')) + '</span>' +
          (label === 'ドパヅメ' && overDopa(f) ? '<span class="pill pill--warn">⚠ ' + esc((Math.round(Number(f.dur) * 10) / 10) + '秒') + '（' + DOPA_SEC + '秒超え・配信では' + DOPA_SEC + '秒で切る）</span>' : '') + '</div>' +
        '<div class="arow__file">' + esc(f.name) + (sl.by === '管理者' ? '（代理入力）' : '') + '</div>' +
        '<div class="arow__player"></div>' +
        '<div class="arow__btns"><button type="button" class="btn btn--line btn--sm" data-act="play">▶ 試聴</button>' +
          '<button type="button" class="btn btn--line btn--sm" data-act="dl">DL（' + esc(f.dl) + '）</button>' +
          '<a class="btn btn--ghost btn--sm" href="https://drive.google.com/file/d/' + encodeURIComponent(f.id) + '/view" target="_blank" rel="noopener">ドライブで開く</a></div>' +
      '</div>';
    }).join('');
  }
  function histFiles(g, label, files) {
    return slotFiles(g, label, { files: files || [] }).map(function (f) {
      return '<div class="arow" data-file="' + esc(f.id) + '" data-name="' + esc(f.dl) + '"><div class="arow__top"><span class="arow__h">' + esc(f.label) + '</span></div>' +
        '<div class="arow__file">' + esc(f.name) + '</div><div class="arow__player"></div>' +
        '<div class="arow__btns"><button type="button" class="btn btn--line btn--sm" data-act="play">▶ 試聴</button><button type="button" class="btn btn--line btn--sm" data-act="dl">DL</button></div></div>';
    }).join('');
  }

  function renderDetail(id) {
    const g = guestOf(id);
    if (!g) { shell({ back: '#' }, '<p class="notice notice--err">このゲストは見つかりませんでした（削除された可能性があります）。</p>'); return; }
    const s = g.sum || {};
    const zipName = SV.safeName(g.name) + '_' + (g.date || D.settings.date) + '.zip';
    shell({ back: '#', title: g.name },
      '<section class="card"><div class="d-head"><div class="d-who"><span id="d-ava">' + avatar(g, true) + '</span><div><h2 class="d-name">' + esc(g.name) + '</h2><p class="d-yomi">' + esc(g.yomi) + '</p></div></div>' +
        '<a class="btn btn--line btn--sm" href="#edit/' + esc(g.id) + '">編集</a></div>' +
        '<div class="d-tags"><span class="pill pill--type">' + typeLabel(g.type) + '</span>' + (g.date ? '<span class="pill">回 ' + esc(g.date) + '</span>' : '') +
          (g.open === false || String(g.open).toUpperCase() === 'FALSE' ? '<span class="pill pill--warn">受付停止中（候補に出ません）</span>' : '') + '</div>' +
        '<div class="prog" id="d-prog" style="margin-top:10px">' + progChips(g) + '</div>' +
      '</section>' +

      '<section class="card" id="icon-card"><h2 class="card__h">アイコン画像</h2><div id="icon-body"></div></section>' +

      '<section class="card" id="st-card"><h2 class="card__h">ステータス</h2>' +
        '<div class="seg seg--status" role="radiogroup" aria-label="ステータス">' + STATUS.map(function (k) {
          return '<label><input type="radio" name="st" value="' + esc(k) + '"' + ((g.status || '') === k ? ' checked' : '') + '><span>' + ST_LABEL[k] + '</span></label>';
        }).join('') + '</div>' +
        '<div class="field" style="margin-top:16px"><label for="memo">不備の内容・メモ <span class="tag tag--opt">任意</span></label>' +
          '<textarea class="textarea textarea--sm" id="memo" maxlength="2000">' + esc(g.memo) + '</textarea>' +
          '<p class="hint">「不備連絡」の文面の {メモ} にここが入ります。ゲストには見えません。</p></div>' +
        '<button type="button" class="btn btn--gold" id="st-save">ステータスとメモを保存</button>' +
      '</section>' +

      '<section class="card"><h2 class="card__h">X連絡</h2>' +
        (g.x ? '<p class="xline"><a href="https://x.com/' + encodeURIComponent(g.x) + '" target="_blank" rel="noopener">@' + esc(g.x) + '</a><span class="muted">プロフィールの「メッセージ」ボタンからDMできます</span></p>'
          : '<p class="notice">XのIDが未登録です。「編集」から登録するとXを開くボタンが使えます。</p>') +
        '<div class="tpl-btns">' + TPL.map(function (t) { return '<button type="button" class="chip" data-tpl="' + t[0] + '" aria-pressed="false">' + t[1] + '</button>'; }).join('') + '</div>' +
        '<textarea class="textarea" id="tpl-text" rows="9" aria-label="送る文面（編集できます）"></textarea>' +
        '<div class="row"><button type="button" class="btn btn--line" id="tpl-copy">文面をコピー</button>' +
          (g.x ? '<button type="button" class="btn btn--red" id="tpl-copyx">コピーしてXを開く</button>' : '') + '</div>' +
      '</section>' +

      '<section class="card" id="quiz-card"' + (!asksQuiz(g) && !s.quizAt ? ' hidden' : '') + '><div class="card__top"><h2 class="card__h">クイズ案</h2>' +
        '<a class="btn btn--line btn--sm" href="#proxy-quiz/' + esc(g.id) + '">代理入力・修正</a></div><div id="quiz-body"><div class="loading"><span class="spin"></span>読み込んでいます…</div></div></section>' +

      '<section class="card" id="voice-card"><div class="card__top"><h2 class="card__h">' + (g.type === 'D' ? 'ドパヅメの音声' : 'ボイメ') + '</h2>' +
        '<a class="btn btn--line btn--sm" href="#proxy-voice/' + esc(g.id) + '">代理入力</a></div>' +
        audioSlots(g).map(function (x) { return audioSlot(g, x[1], x[2]); }).join('') +
        (s.giga ? '<div class="arow arow--giga"><div class="arow__top"><span class="arow__h">ギガファイル便</span><span class="arow__info">提出 ' + esc(shortAt(s.giga.at)) + '</span></div>' +
          '<p style="margin-top:6px"><a href="' + esc(s.giga.url) + '" target="_blank" rel="noopener">' + esc(s.giga.url) + '</a></p>' +
          '<p class="hint">ZIPには入りません。DLした音源を「代理入力」から入れると、ZIPに含められます。</p></div>' : '') +
        '<div id="voice-note"></div>' +
        '<div class="actions"><button type="button" class="btn btn--gold btn--lg btn--block" id="zip"' + (s.intro || s.quizAudio || s.cm || s.dopa || g.icon ? '' : ' disabled') + '>ZIPでまとめてDL（' + esc(zipName) + '）</button>' +
          '<p class="hint" id="zip-hint"' + (g.icon ? '' : ' hidden') + '>アイコン画像も一緒に入ります。</p></div>' +
        '<div id="voice-hist"></div>' +
      '</section>');

    // status
    $('#st-save').addEventListener('click', function () {
      const btn = this;
      const status = ($('input[name=st]:checked') || {}).value || '';
      const memo = $('#memo').value.trim();
      btn.disabled = true;
      A('setStatus', { id: g.id, status: status, memo: memo }).then(function () {
        g.status = status; g.memo = memo;
        SV.toast('保存しました（' + ST_LABEL[status] + '）');
        if (!tplDirty) pickTpl(defaultTpl(status));
      }, function (err) { SV.toast(err.message); }).finally(function () { btn.disabled = false; });
    });

    // X templates
    const tplText = $('#tpl-text');
    let tplKey = '', tplDirty = false;
    function pickTpl(key) {
      tplKey = key; tplDirty = false;
      $$('[data-tpl]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-tpl') === key)); });
      tplText.value = fillTpl(key, g, $('#memo').value.trim());
    }
    $$('[data-tpl]').forEach(function (b) { b.addEventListener('click', function () { pickTpl(b.getAttribute('data-tpl')); }); });
    tplText.addEventListener('input', function () { tplDirty = true; });
    $('#memo').addEventListener('input', function () { if (tplKey === 'ng' && !tplDirty) tplText.value = fillTpl('ng', g, this.value.trim()); });
    pickTpl(defaultTpl(g.status));
    $('#tpl-copy').addEventListener('click', function () {
      copy(tplText.value).then(function () { SV.toast('コピーしました'); }, function () { SV.toast('コピーできませんでした。文面を長押ししてコピーしてください'); });
    });
    if ($('#tpl-copyx')) {
      $('#tpl-copyx').addEventListener('click', function () {
        // copy first (needs the page focused), then open X in a new tab within the same tap
        const done = copy(tplText.value);
        const a = document.createElement('a');
        a.href = 'https://x.com/' + encodeURIComponent(g.x);
        a.target = '_blank';
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        done.then(function () { SV.toast('コピーしました。Xのメッセージに貼り付けてください'); }, function () { SV.toast('コピーできませんでした。文面を長押ししてコピーしてください'); });
      });
    }

    // audio play / download / zip
    $('#voice-card').addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const row = btn.closest('[data-file]');
      const fileId = row.getAttribute('data-file'), name = row.getAttribute('data-name');
      const label = btn.innerHTML;
      btn.disabled = true; btn.innerHTML = '<span class="spin"></span>読み込み中…';
      getBlob(fileId).then(function (blob) {
        if (btn.getAttribute('data-act') === 'play') {
          const box = $('.arow__player', row);
          box.innerHTML = '<audio controls autoplay></audio>';
          $('audio', box).src = URL.createObjectURL(blob);
          btn.hidden = true;
        } else {
          save(blob, name);
        }
      }, function (err) { SV.toast(err.message); }).finally(function () { btn.disabled = false; btn.innerHTML = label; });
    });
    $('#zip').addEventListener('click', function () {
      const parts = slotFiles(g, '自己紹介', s.intro).concat(slotFiles(g, 'クイズ', s.quizAudio), slotFiles(g, 'CM', s.cm), slotFiles(g, 'ドパヅメ', s.dopa));
      if (g.icon) parts.push({ id: String(g.icon), dl: iconFile(g) });
      zipFiles(parts, zipName, this).then(function () {
        if (audioSlots(g).some(function (x) { return !x[2]; })) SV.toast('揃っている音源だけでZIPにしました');
      }, function (err) { SV.toast(err.message); });
    });

    iconCard(g);

    // submissions & history
    (details[id] ? Promise.resolve(details[id]) : A('guestDetail', { id: id }).then(function (r) { details[id] = r; return r; }))
      .then(function (det) {
        if (location.hash !== '#g/' + id) return;
        const qz = det.quizzes;
        const quizBody = $('#quiz-body');
        let adopting = false;
        function drawQuiz() {
          if (!qz.length) { quizBody.innerHTML = '<p class="empty">まだ提出されていません。</p>'; return; }
          const nos = adoptNos(g), latest = qz[0];
          const from = nos.length ? qz.filter(function (r) { return r.id === g.adoptQuiz; })[0] : null;
          const onLatest = !!from && from.id === latest.id;
          const same = function (a) { return onLatest && a.join() === nos.join(); };
          quizBody.innerHTML =
            '<p class="meta">提出 ' + esc(latest.at) + '（' + esc(latest.by) + '）' + (qz.length > 1 ? '・' + qz.length + '回目の提出' : '') + '</p>' +
            (from && !onLatest ? '<p class="notice">採用中：' + esc(shortAt(from.at)) + ' 提出分の' + adoptLabel(nos) + '（下の「過去の提出」に印があります）</p>' : '') +
            quizBlock(latest, onLatest ? nos : null) +
            '<div class="adopt">' +
              '<p class="adopt__h">' + (onLatest ? '採用中：<b>' + adoptLabel(nos) + '</b>' + (g.adoptAt ? '<span class="muted">（' + esc(shortAt(g.adoptAt)) + '）</span>' : '') : 'このクイズ案を採用する') + '</p>' +
              '<div class="adopt__btns">' + [[[1], '第1問を採用'], [[2], '第2問を採用'], [[1, 2], '2問とも採用']].map(function (b) {
                return '<button type="button" class="btn btn--sm ' + (same(b[0]) ? 'btn--gold' : 'btn--line') + '" data-adopt="' + b[0].join(',') + '" aria-pressed="' + same(b[0]) + '">' + b[1] + '</button>';
              }).join('') + '</div>' +
              (nos.length ? '<button type="button" class="linkbtn" data-adopt="">採用を取り消す</button>' : '') +
              '<p class="hint">採用すると、このゲストのクイズ案の提出は締め切られ、提出ページ（クイズ案・ボイメの画面）に採用した問題が表示されます。</p>' +
            '</div>' +
            '<div class="row"><button type="button" class="btn btn--line btn--sm" data-act="quiz-copy">テキストでコピー</button></div>' +
            (qz.length > 1 ? '<details class="hist"' + (from && !onLatest ? ' open' : '') + '><summary>過去の提出（' + (qz.length - 1) + '件）</summary>' + qz.slice(1).map(function (r) {
              return '<div class="hist__item"><p class="meta">提出 ' + esc(r.at) + '（' + esc(r.by) + '）' + (from && r.id === from.id ? '・<b class="adopt-mark">採用中</b>' : '') + '</p>' + quizBlock(r, from && r.id === from.id ? nos : null) + '</div>';
            }).join('') + '</details>' : '');
        }
        quizBody.addEventListener('click', function (e) {
          if (e.target.closest('[data-act="quiz-copy"]')) {
            copy(quizText(g, qz[0])).then(function () { SV.toast('クイズ案をコピーしました'); });
            return;
          }
          const btn = e.target.closest('[data-adopt]');
          if (!btn || adopting || btn.getAttribute('aria-pressed') === 'true') return;
          const nos = btn.getAttribute('data-adopt').split(',').filter(Boolean).map(Number);
          if (!nos.length && !window.confirm('採用を取り消しますか？\nゲストはまたクイズ案を提出できるようになります。')) return;
          adopting = true;
          $$('[data-adopt]', quizBody).forEach(function (b) { b.disabled = true; });
          const label = btn.innerHTML;
          btn.innerHTML = '<span class="spin"></span>' + label;
          A('adoptQuiz', { id: g.id, quizId: qz[0].id, nos: nos }).then(function (r) {
            ['adoptQuiz', 'adoptNos', 'adoptAt'].forEach(function (k) { g[k] = r.guest[k]; });
            $('#d-prog').innerHTML = progChips(g);
            SV.toast(nos.length ? adoptLabel(adoptNos(g)) + 'を採用しました' : '採用を取り消しました');
          }, function (err) { SV.toast(err.message); }).finally(function () { adopting = false; drawQuiz(); });
        });
        drawQuiz();
        const vs = det.voices;
        $('#voice-note').innerHTML = vs.length && vs[0].note ? '<div class="qnote"><b>備考・メッセージ（' + esc(shortAt(vs[0].at)) + '）</b>' + esc(vs[0].note) + '</div>' : '';
        $('#voice-hist').innerHTML = vs.length
          ? '<details class="hist"><summary>' + (g.type === 'D' ? '提出履歴' : 'ボイメの提出履歴') + '（' + vs.length + '件）</summary>' + vs.map(function (r) {
            return '<div class="hist__item"><p class="meta">提出 ' + esc(r.at) + '（' + esc(r.by) + '）</p>' +
              histFiles(g, '自己紹介', r.files && r.files.intro) + histFiles(g, 'クイズ', r.files && r.files.quiz) + histFiles(g, 'CM', r.files && r.files.cm) + histFiles(g, 'ドパヅメ', r.files && r.files.dopa) +
              (r.dopaIcon ? '<p class="meta" style="margin-top:8px">アイコン画像も提出：' + esc(r.dopaIcon) + '</p>' : '') +
              (r.giga ? '<p style="margin-top:8px">ギガファイル便：<a href="' + esc(r.giga) + '" target="_blank" rel="noopener">' + esc(r.giga) + '</a></p>' : '') +
              (r.note ? '<div class="qnote"><b>備考・メッセージ</b>' + esc(r.note) + '</div>' : '') + '</div>';
          }).join('') + '</details>'
          : (s.intro || s.quizAudio || s.cm || s.dopa || s.giga ? '' : '<p class="empty" style="margin-top:12px">まだ提出されていません。</p>');
      }, function (err) {
        $('#quiz-body').innerHTML = '<p class="notice notice--err">' + esc(err.message) + '</p>';
      });
  }

  /* ---------- icon card (guest page) ---------- */
  function iconCard(g) {
    const body = $('#icon-body'), card = $('#icon-card');
    let busy = false;
    function draw(localUrl) {
      const has = !!g.icon;
      body.innerHTML =
        '<div class="icon-box">' +
          '<div class="icon-prev" id="icon-prev">' + (localUrl ? '<img src="' + esc(localUrl) + '" alt="">' : has
            ? (g.iconThumb ? '<img src="' + esc(g.iconThumb) + '" alt="">' : '') + '<span class="spin"></span>'
            : '<span class="empty">未登録</span>') + '</div>' +
          '<div class="icon-side">' +
            (has ? '<p class="icon-name">' + esc(iconFile(g)) + '</p><p class="hint" id="icon-info">' + esc(['登録 ' + shortAt(g.iconAt), SV.bytes(g.iconSize)].filter(Boolean).join('・')) + '</p>'
              : '<p class="icon-name muted">まだ登録されていません</p>') +
            '<div class="arow__btns">' +
              '<button type="button" class="btn btn--' + (has ? 'line' : 'gold') + ' btn--sm" data-act="pick">' + (has ? '画像を差し替える' : '画像を選ぶ') + '</button>' +
              (has ? '<button type="button" class="btn btn--line btn--sm" data-act="dl">DL（' + esc(iconFile(g)) + '）</button>' +
                '<a class="btn btn--ghost btn--sm" href="https://drive.google.com/file/d/' + encodeURIComponent(g.icon) + '/view" target="_blank" rel="noopener">ドライブで開く</a>' : '') +
            '</div>' +
            '<input type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" hidden>' +
            '<p class="hint">JPG・PNG（10MBまで）。この枠に画像をドラッグしても登録できます。<br>ドライブのゲストのフォルダに「' + esc(SV.safeName(g.name)) + '_アイコン」の名前で保存されます。' +
              (has ? '差し替えると、前の画像は「_旧_日時」を付けて残ります。' : '') + '</p>' +
            (has ? '<p style="margin-top:8px"><button type="button" class="linkbtn danger-link" data-act="rm">アイコンを外す</button></p>' : '') +
            '<p class="notice notice--err" id="icon-err" hidden></p>' +
          '</div>' +
        '</div>';
      $('#d-ava').innerHTML = avatar(g, true);
      $('#zip-hint').hidden = !g.icon;
      const z = $('#zip'), s = g.sum || {};
      if (z) z.disabled = !(s.intro || s.quizAudio || s.cm || s.dopa || g.icon);
      if (has && !localUrl) {
        // the real image (not just the square preview), so a non-square picture shows whole
        getBlob(String(g.icon)).then(function (blob) {
          const box = $('#icon-prev');
          if (!box || location.hash !== '#g/' + g.id) return;
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = function () {
            box.innerHTML = ''; box.appendChild(img);
            const info = $('#icon-info');
            if (info) info.textContent = ['登録 ' + shortAt(g.iconAt), SV.bytes(g.iconSize || blob.size), img.naturalWidth + '×' + img.naturalHeight + 'px'].filter(Boolean).join('・');
          };
          img.onerror = function () { $('.spin', box) && $('.spin', box).remove(); };
          img.alt = '';
          img.src = url;
        }, function (err) {
          const box = $('#icon-prev');
          if (!box) return;
          const sp = $('.spin', box); if (sp) sp.remove();
          showErr(err.message);
        });
      }
    }
    function showErr(msg) { const e = $('#icon-err'); if (e) { e.hidden = !msg; e.textContent = msg || ''; } }
    function upload(file) {
      if (busy || !file) return;
      showErr('');
      if (!isIconFile(file)) { showErr('JPGかPNGの画像を選んでください（' + (file.name || 'このファイル') + 'は使えません）'); return; }
      if (file.size > ICON_MAX) { showErr('画像は10MBまでにしてください（' + SV.bytes(file.size) + '）'); return; }
      busy = true;
      const localUrl = URL.createObjectURL(file);
      makeThumb(file).then(function (t) {
        if (!t) throw new Error('画像を読み込めませんでした。JPGかPNGの画像を選んでください');
        draw(localUrl);
        const box = $('#icon-prev');
        box.classList.add('is-busy');
        box.insertAdjacentHTML('beforeend', '<span class="spin"></span>');
        $$('[data-act]', body).forEach(function (b) { b.disabled = true; });
        return SV.readBase64(file).then(function (b64) {
          return A('uploadIcon', { id: g.id, sid: SV.sid('i'), fileName: file.name, mime: file.type || '', data: b64, thumb: t.thumb }, { timeout: 300000 });
        }).then(function (r) {
          ['icon', 'iconName', 'iconSize', 'iconAt', 'iconThumb', 'folder'].forEach(function (k) { g[k] = r.guest[k]; });
          blobs[String(g.icon)] = Promise.resolve(file);
          busy = false;
          draw();
          SV.toast('登録しました：' + iconFile(g));
        });
      }).catch(function (err) {
        busy = false;
        URL.revokeObjectURL(localUrl);
        draw();
        showErr(err.message);
      });
    }
    body.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn || busy) return;
      const act = btn.getAttribute('data-act');
      if (act === 'pick') { $('input[type=file]', body).click(); return; }
      if (act === 'dl') {
        const label = btn.innerHTML;
        btn.disabled = true; btn.innerHTML = '<span class="spin"></span>読み込み中…';
        getBlob(String(g.icon)).then(function (blob) { save(blob, iconFile(g)); }, function (err) { SV.toast(err.message); })
          .finally(function () { btn.disabled = false; btn.innerHTML = label; });
        return;
      }
      if (act === 'rm') {
        if (!window.confirm('アイコンを外しますか？\n画像はドライブのゲストのフォルダに「_旧_日時」付きの名前で残ります。')) return;
        busy = true; btn.disabled = true;
        A('removeIcon', { id: g.id }).then(function (r) {
          ['icon', 'iconName', 'iconSize', 'iconAt', 'iconThumb'].forEach(function (k) { g[k] = r.guest[k]; });
          SV.toast('アイコンを外しました');
        }, function (err) { SV.toast(err.message); }).finally(function () { busy = false; draw(); });
      }
    });
    body.addEventListener('change', function (e) {
      if (e.target.type !== 'file') return;
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      upload(f);
    });
    // drag an image onto the card
    let depth = 0;
    card.addEventListener('dragenter', function (e) { e.preventDefault(); depth++; card.classList.add('is-over'); });
    card.addEventListener('dragover', function (e) { e.preventDefault(); });
    card.addEventListener('dragleave', function () { depth = Math.max(0, depth - 1); if (!depth) card.classList.remove('is-over'); });
    card.addEventListener('drop', function (e) {
      e.preventDefault(); depth = 0; card.classList.remove('is-over');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) upload(f);
    });
    draw();
  }

  /* ---------- guest editor ---------- */
  function renderEditor(id) {
    const g = id ? guestOf(id) : null;
    if (id && !g) { location.hash = '#'; return; }
    const v = g || { name: '', yomi: '', x: '', type: NEW_TYPE, date: D.settings.date, open: true };
    const isOpen = !(v.open === false || String(v.open).toUpperCase() === 'FALSE');
    shell({ back: g ? '#g/' + g.id : '#', backLabel: g ? '戻る' : '一覧', title: g ? 'ゲストを編集' : 'ゲストを登録' },
      '<form class="card" novalidate id="ed">' +
        '<div class="field"><label for="ed-name">名前（正式表記） <span class="tag tag--req">必須</span></label><input class="input" id="ed-name" maxlength="60" value="' + esc(v.name) + '"><p class="err"></p></div>' +
        '<div class="field"><label for="ed-yomi">読み <span class="tag tag--req">必須</span></label><input class="input" id="ed-yomi" maxlength="60" value="' + esc(v.yomi) + '" placeholder="ひらがなで（例：やまだはなこ）"><p class="hint">公開ページでは、この読みの1文字目から候補が出ます。</p><p class="err"></p></div>' +
        '<div class="field"><label for="ed-x">XのID <span class="tag tag--opt">任意</span></label><input class="input" id="ed-x" maxlength="200" value="' + esc(v.x) + '" placeholder="@なしで（プロフィールURLを貼ってもOK）" autocapitalize="off" autocomplete="off" spellcheck="false"></div>' +
        '<fieldset class="field"><legend>ゲスト内容 <span class="tag tag--req">必須</span></legend><div class="seg seg--ab">' +
          '<label><input type="radio" name="ed-type" value="A"' + (['B', 'C', 'D', 'Z'].indexOf(v.type) < 0 ? ' checked' : '') + '><span>A<br>クイズ案＋ボイメ</span></label>' +
          '<label><input type="radio" name="ed-type" value="B"' + (v.type === 'B' ? ' checked' : '') + '><span>B<br>ボイメのみ</span></label>' +
          '<label><input type="radio" name="ed-type" value="C"' + (v.type === 'C' ? ' checked' : '') + '><span>C<br>CMのみ</span></label>' +
          '<label><input type="radio" name="ed-type" value="D"' + (v.type === 'D' ? ' checked' : '') + '><span>D<br>ドパヅメ</span></label>' +
          '<label><input type="radio" name="ed-type" value="Z"' + (v.type === 'Z' ? ' checked' : '') + '><span>Z<br>スタッフ</span></label>' +
        '</div><p class="hint" id="ed-z-hint"' + (v.type === 'Z' ? '' : ' hidden') + '>スタッフは公開ページの名前候補には出ません。音源などは、このあとゲストのページの「代理入力」から入れられます。</p>' +
          '<p class="hint" id="ed-d-hint"' + (v.type === 'D' ? '' : ' hidden') + '>ドパヅメ出場者は、公開ページで名前を選ぶとドパヅメの提出画面（20秒の音声とアイコン画像）に進みます。</p></fieldset>' +
        '<div class="field"><label for="ed-date">回</label><input class="input" id="ed-date" maxlength="20" value="' + esc(v.date) + '" placeholder="例：#2" autocomplete="off"><p class="hint">「#1」「#2」の形です（「2」と入れても #2 になります）。ZIPの名前（ゲスト名_#2.zip）とドライブのフォルダ名（#2_ゲスト名）に使います。</p></div>' +
        '<label class="check" id="ed-open-row"' + (v.type === 'Z' ? ' hidden' : '') + '><input type="checkbox" id="ed-open"' + (isOpen ? ' checked' : '') + '>受付中（公開ページの名前候補に出す）</label>' +
        '<p class="notice notice--err" id="ed-err" hidden></p>' +
        '<div class="actions">' + (g
          ? '<button type="submit" class="btn btn--red btn--lg btn--block" data-mode="save">保存する</button><button type="button" class="btn btn--line btn--block danger" id="ed-del">このゲストを削除</button>'
          : '<button type="submit" class="btn btn--red btn--lg btn--block" data-mode="open">登録する</button><button type="submit" class="btn btn--line btn--lg btn--block" data-mode="next">登録して、続けて入力</button>') +
        '</div>' +
      '</form>');
    const form = $('#ed'), err = $('#ed-err');
    $$('input[name=ed-type]', form).forEach(function (r) {
      r.addEventListener('change', function () {
        const z = r.value === 'Z' && r.checked;
        $('#ed-z-hint').hidden = !z;
        $('#ed-d-hint').hidden = !(r.value === 'D' && r.checked);
        $('#ed-open-row').hidden = z;   // staff are never offered on the public page anyway
      });
    });
    let newId = g ? '' : SV.sid('g');
    if (!g) $('#ed-name').focus();
    let mode = 'save';
    $$('button[type=submit]', form).forEach(function (b) { b.addEventListener('click', function () { mode = b.getAttribute('data-mode'); }); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      const data = {
        id: g ? g.id : newId,
        name: $('#ed-name').value.trim(), yomi: $('#ed-yomi').value.trim(), x: $('#ed-x').value.trim(),
        type: ($('input[name=ed-type]:checked') || {}).value || 'A', date: $('#ed-date').value.trim(), open: $('#ed-open').checked,
      };
      const nf = $('#ed-name').closest('.field'), yf = $('#ed-yomi').closest('.field');
      nf.classList.toggle('is-invalid', !data.name); $('.err', nf).textContent = data.name ? '' : '名前を入力してください';
      yf.classList.toggle('is-invalid', !data.yomi); $('.err', yf).textContent = data.yomi ? '' : '読みを入力してください';
      if (!data.name || !data.yomi) return;
      const btns = $$('button', form);
      btns.forEach(function (b) { b.disabled = true; });
      err.hidden = true;
      A('saveGuest', { guest: data, create: !g }).then(function (r) {
        return load().then(function () { return r.guest; });
      }).then(function (saved) {
        if (mode === 'next') {
          newId = SV.sid('g');
          SV.toast('登録しました：' + saved.name);
          $('#ed-name').value = ''; $('#ed-yomi').value = ''; $('#ed-x').value = '';
          btns.forEach(function (b) { b.disabled = false; });
          $('#ed-name').focus();
          return;
        }
        delete details[saved.id];
        location.hash = '#g/' + saved.id;
      }, function (e2) {
        btns.forEach(function (b) { b.disabled = false; });
        err.hidden = false; err.textContent = e2.message;
      });
    });
    if ($('#ed-del')) {
      $('#ed-del').addEventListener('click', function () {
        if (!window.confirm('「' + g.name + '」を削除しますか？\n提出済みのクイズ案・音源は消えずに残り、「設定」の「削除したゲスト」からいつでも元に戻せます。')) return;
        A('deleteGuest', { id: g.id }).then(load).then(function () { SV.toast('削除しました'); location.hash = '#'; }, function (e2) { SV.toast(e2.message); });
      });
    }
  }

  /* ---------- proxy entry ---------- */
  function renderProxy(id, kind) {
    const g = guestOf(id);
    if (!g) { location.hash = '#'; return; }
    shell({ back: '#g/' + id, backLabel: '戻る', title: kind === 'quiz' ? 'クイズ案を代理入力' : g.type === 'D' ? 'ドパヅメの音声を代理入力' : 'ボイメを代理入力' },
      '<p class="lead">DMなど別の方法で受け取った内容をここから入れます。ゲストが提出したときと同じように保存され、履歴にも残ります。</p><div id="proxy"></div>');
    const box = $('#proxy');
    const opts = {
      guest: asFlowGuest(g), pw: pw, proxy: true,
      onDone: function () { delete details[id]; D = null; location.hash = '#g/' + id; },
    };
    if (kind === 'quiz') {
      box.innerHTML = '<div class="loading"><span class="spin"></span>読み込んでいます…</div>';
      (details[id] ? Promise.resolve(details[id]) : A('guestDetail', { id: id }).then(function (r) { details[id] = r; return r; }))
        .then(function (det) {
          if (det.quizzes.length) $('.lead').textContent = '前回の内容が入っています。直したいところだけ書き換えて保存できます（前の版も履歴に残ります）。';
          SV.QuizFlow(box, Object.assign(opts, { prefill: det.quizzes[0] || null }));
        }, function (err) { box.innerHTML = '<p class="notice notice--err">' + esc(err.message) + '</p>'; });
    } else {
      if (adoptNos(g).length) opts.adopted = function () { return A('adopted', { guestId: g.id }).then(function (r) { return r.adopted; }); };
      SV.VoiceFlow(box, opts);
    }
  }

  /* ---------- settings ---------- */
  function renderSettings() {
    const st = D.settings;
    shell({ back: '#', title: '設定', hideSettings: true },
      '<form id="set" novalidate>' +
      '<section class="card"><h2 class="card__h">基本</h2>' +
        '<div class="field"><label for="set-date">回（初期値）</label><input class="input" id="set-date" maxlength="20" value="' + esc(st.date) + '" placeholder="例：#2" autocomplete="off"><p class="hint">新しく登録するゲストの「回」に入ります。「#1」「#2」の形で、ZIP名「ゲスト名_#2」の #2 の部分です。</p></div>' +
        '<div class="field"><label for="set-url">公開ページのURL</label><input class="input" id="set-url" type="url" value="' + esc(st.url) + '"><p class="hint">連絡文の {URL} に入ります。</p></div>' +
      '</section>' +
      '<section class="card"><h2 class="card__h">X連絡の文面</h2>' +
        '<p class="card__lead">{名前} {URL} {内容} {メモ} は自動で置き換わります。{内容} は「クイズ案（2問）とボイメ」「ボイメ」「CMの音源」「ドパヅメの音声（20秒）とアイコン画像」のどれかになります。</p>' +
        TPL.map(function (t) {
          return '<div class="field"><label for="set-' + t[0] + '">' + t[1] + '</label><textarea class="textarea" id="set-' + t[0] + '" rows="7" maxlength="4000">' + esc(st['tpl_' + t[0]]) + '</textarea></div>';
        }).join('') +
      '</section>' +
      '<div class="actions"><button type="submit" class="btn btn--red btn--lg btn--block">設定を保存</button></div>' +
      '</form>' +
      '<section class="card" style="margin-top:var(--s4)"><h2 class="card__h">削除したゲスト</h2>' +
        ((D.trash || []).length
          ? '<ul class="glist">' + D.trash.map(function (t) {
            return '<li class="grow" style="align-items:center"><div class="grow__main"><div class="grow__name">' + esc(t.name) + '<small>' + esc(t.yomi) + '</small></div>' +
              '<span class="grow__at">削除 ' + esc(shortAt(t.deleted)) + '</span></div><button type="button" class="btn btn--line btn--sm" data-restore="' + esc(t.id) + '">元に戻す</button></li>';
          }).join('') + '</ul>'
          : '<p class="empty">ありません。</p>') +
      '</section>' +
      '<section class="card"><h2 class="card__h">データの保存先</h2><div class="links">' +
        '<a class="btn btn--line" href="' + esc(D.links.sheet) + '" target="_blank" rel="noopener">スプレッドシートを開く</a>' +
        '<a class="btn btn--line" href="' + esc(D.links.folder) + '" target="_blank" rel="noopener">音源フォルダ（ドライブ）を開く</a>' +
        '<a class="btn btn--line" href="../" target="_blank" rel="noopener">公開ページを開く</a>' +
      '</div></section>' +
      '<div class="actions"><button type="button" class="btn btn--ghost btn--block" id="logout">ログアウト</button></div>');
    $('#set').addEventListener('submit', function (e) {
      e.preventDefault();
      const data = { date: $('#set-date').value.trim(), url: $('#set-url').value.trim() };
      TPL.forEach(function (t) { data['tpl_' + t[0]] = $('#set-' + t[0]).value; });
      const btn = $('button[type=submit]', this);
      btn.disabled = true;
      A('saveSettings', { settings: data }).then(function (r) { D.settings = r.settings; SV.toast('保存しました'); }, function (err) { SV.toast(err.message); })
        .finally(function () { btn.disabled = false; });
    });
    $('#logout').addEventListener('click', logout);
    $$('[data-restore]').forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true;
        A('restoreGuest', { id: b.getAttribute('data-restore') }).then(load).then(function () {
          SV.toast('元に戻しました');
          renderSettings();
        }, function (e2) { b.disabled = false; SV.toast(e2.message); });
      });
    });
  }

  /* ---------- router ---------- */
  function route() {
    if (!pw || !SV.ready) { renderLogin(); return; }
    if (!D) {
      renderLoading();
      load().then(route, function (err) { if (pw) renderError(err); });
      return;
    }
    const parts = location.hash.replace(/^#/, '').split('/');
    const view = parts[0], id = parts.slice(1).join('/');
    if (view === 'g' && id) renderDetail(id);
    else if (view === 'new') renderEditor(null);
    else if (view === 'edit' && id) renderEditor(id);
    else if (view === 'settings') renderSettings();
    else if (view === 'jingle' && window.SVJ) window.SVJ.render();
    else if (view === 'proxy-quiz' && id) renderProxy(id, 'quiz');
    else if (view === 'proxy-voice' && id) renderProxy(id, 'voice');
    else renderList();
  }
  window.addEventListener('hashchange', route);
  // shared with admin_jingle.js (the ジングル応募 page)
  window.SVA = { api: A, shell: shell, save: save, getBlob: getBlob, zipFiles: zipFiles, renderError: renderError };
  route();
})();
