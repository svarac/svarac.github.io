/* SVARAC 出演者提出ページ — the two submission flows (edit → confirm → send → done).
   Used by the public page (the guest has already chosen their name: opts.guest) and,
   for proxy entry, by the admin page (opts.proxy).
   Safety: drafts are kept on the device, leaving with unsent input asks first, sends are retried
   automatically and can never be stored twice, and if sending keeps failing the guest can copy
   everything they typed to send it by DM instead. */
(function () {
  'use strict';
  const SV = window.SV;
  const esc = SV.esc, $ = SV.$, $$ = SV.$$;
  let uidN = 0;
  const KEYS = ['a', 'b', 'c', 'd'];
  const DASH = 'ー';
  // a choice that is not used in a 2- or 3-choice question
  function isBlank(v) { return /^[ー\-－―‐—–−ｰ]+$/.test(String(v || '').trim()) || /^(なし|無し)$/.test(String(v || '').trim()); }
  function optHtml(q, k) {
    const K = k.toUpperCase(), on = q.ans === K, blank = isBlank(q[k]);
    return '<li class="' + (on ? 'is-ans' : '') + (blank ? ' is-blank' : '') + '"><span class="k">' + K + '</span><span>' + (blank ? 'ー（使わない）' : esc(q[k])) + '</span>' + (on ? '<span class="mark">正解</span>' : '') + '</li>';
  }
  SV.isBlankChoice = isBlank;
  SV.quizOptHtml = optHtml;
  /* adopted questions, read-only (unused "ー" choices left out) */
  SV.adoptedHtml = function (list) {
    return (list || []).map(function (q) {
      const v = { ans: String(q.ans || '').toUpperCase() };
      KEYS.forEach(function (k) { v[k] = q[k]; });
      return '<div class="qv"><div class="qv__h"><span class="no">Q' + q.no + '</span>第' + q.no + '問</div>' +
        '<p class="qv__text">' + esc(q.text) + '</p>' +
        '<ul class="opts">' + KEYS.filter(function (k) { return !isBlank(v[k]); }).map(function (k) { return optHtml(v, k); }).join('') + '</ul></div>';
    }).join('');
  };
  const DRAFT_DAYS = 14;
  /* ドパヅメ（ゲストの内容 D）: the text at the top of their form */
  const DOPA_DEADLINE = '1月7日（木）23:59';
  const DOPA_LEAD = 'ドーパミンが出そうなコンテンツを、20秒の音声に詰め込んでお送りください（面白い話・衝撃の話・モノマネ・豆知識・自己紹介だけでもOK）。<br>' +
    'アイコン画像は結果発表やシェア画像に使います。<br><strong class="lead__due">締切：' + DOPA_DEADLINE + '</strong>';

  function tag(req) { return req ? '<span class="tag tag--req">必須</span>' : '<span class="tag tag--opt">任意</span>'; }

  function nameField(u, hint) {
    return '<section class="card" data-f="name">' +
      '<div class="field">' +
        '<label for="' + u + '-name">お名前 ' + tag(true) + '</label>' +
        '<div class="combo"><input class="input" id="' + u + '-name" placeholder="読みの1文字目を入力（例：や）" aria-describedby="' + u + '-name-hint"><span class="combo__ok">' + SV.icon.check.replace('<svg', '<svg width="14" height="14"') + '選択済み</span></div>' +
        '<p class="hint" id="' + u + '-name-hint">読みの1文字目を入れると候補が出ます。候補からお選びください。<br>' + hint + '候補に出てこない場合は、お手数ですが運営までご連絡ください。</p>' +
        '<p class="err"></p>' +
      '</div>' +
    '</section>';
  }

  /* the name chosen on the top page, with a way back to choose again */
  function meStrip(g) {
    return '<div class="me"><span class="me__label">お名前</span><b class="me__name">' + esc(g.name) + '</b><span>さん</span>' +
      '<a class="me__change" href="#">選び直す</a></div>';
  }

  function proxyBanner(g) {
    return '<div class="banner">代理入力：' + esc(g.name) + '（管理者として保存します）</div>';
  }

  function setFieldErr(field, msg) {
    if (!field) return;
    field.classList.toggle('is-invalid', !!msg);
    const e = $('.err', field);
    if (e) e.textContent = msg || '';
  }

  function syncSummary(root) {
    const box = $('.form-err', root);
    if (box && !box.hidden && !$('.is-invalid', root)) box.hidden = true;
  }

  function scrollToFirstError(root) {
    const bad = $('.is-invalid', root);
    if (!bad) return;
    bad.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const f = $('input:not([type=radio]):not([type=file]), textarea, input[type=radio]', bad) || $('.drop__input', bad);
    if (f) setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }, 350);
  }

  function views(root) {
    root.innerHTML = '<div class="v-edit"></div><div class="v-confirm" hidden></div><div class="v-done" hidden></div>';
    const v = { edit: $('.v-edit', root), confirm: $('.v-confirm', root), done: $('.v-done', root) };
    v.show = function (name) {
      // a hidden screen keeps playing its audio, so stop every preview whenever the screen changes
      SV.stopAudio(root);
      ['edit', 'confirm', 'done'].forEach(function (k) { v[k].hidden = k !== name; });
      window.scrollTo(0, 0);
    };
    return v;
  }

  /** asks before closing / reloading the tab while something is typed but not sent, or while sending */
  function leaveGuard() {
    const st = { dirty: false, busy: false, done: false };
    const h = function (e) {
      if (st.done || !(st.dirty || st.busy)) return undefined;
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', h);
    st.release = function () { st.done = true; window.removeEventListener('beforeunload', h); };
    return st;
  }

  /** what the guest typed, kept on this device so a reload or a closed tab loses nothing */
  function draftStore(kind, enabled, gid) {
    const old = 'svarac_draft_' + kind;            // before names were chosen on the top page
    const key = old + (gid ? '_' + gid : '');
    const read = function (k) {
      const raw = SV.local.get(k);
      if (!raw) return null;
      try {
        const d = JSON.parse(raw);
        if (d && Date.now() - d.at < DRAFT_DAYS * 864e5) return d;
      } catch (e) { /* broken draft */ }
      SV.local.del(k);
      return null;
    };
    const dropOld = function () { if (gid) { const d = read(old); if (d && d.guestId === gid) SV.local.del(old); } };
    return {
      load: function () {
        if (!enabled) return null;
        const d = read(key);
        if (d || !gid) return d;
        const o = read(old);
        return o && o.guestId === gid ? o : null;
      },
      save: function (d) { if (enabled) { d.at = Date.now(); SV.local.set(key, JSON.stringify(d)); dropOld(); } },
      clear: function () { SV.local.del(key); dropOld(); },
    };
  }

  function restoredNotice(text) {
    return '<div class="notice restored">' + text + ' <button type="button" class="linkbtn" data-act="discard">消して最初から入力する</button></div>';
  }

  function confirmActions() {
    return '<div class="notice notice--err send-err" role="alert" hidden></div>' +
      '<div class="fallback" hidden>' +
        '<p class="fallback__h">何度試しても送れないときは</p>' +
        '<p class="fallback__t"></p>' +
        '<button type="button" class="btn btn--line btn--block" data-act="copy">入力内容をコピーする</button>' +
      '</div>' +
      '<div class="actions send-btns">' +
        '<button type="button" class="btn btn--red btn--lg btn--block" data-act="send">この内容で送信する</button>' +
        '<button type="button" class="btn btn--line btn--lg btn--block" data-act="edit">修正する</button>' +
      '</div>' +
      '<div class="sending" hidden><p class="progress" aria-live="polite">送信しています…</p><div class="bar-ind"><i></i></div><p class="hint sending__note">送信が終わるまで、このページを閉じずにお待ちください。</p></div>';
  }

  function sendingUI(box, fallback) {
    const err = $('.send-err', box), btns = $('.send-btns', box), sending = $('.sending', box), prog = $('.progress', box);
    const fb = $('.fallback', box);
    $('.fallback__t', fb).textContent = fallback.hint;
    $('[data-act="copy"]', fb).addEventListener('click', function () {
      SV.copy(fallback.text()).then(function () { SV.toast('コピーしました。運営へのDMに貼り付けてください'); },
        function () { SV.toast('コピーできませんでした。お手数ですが画面を撮影して運営へお送りください'); });
    });
    let fails = 0;
    return {
      start: function (msg) { err.hidden = true; btns.hidden = true; sending.hidden = false; prog.textContent = msg || '送信しています…'; },
      step: function (msg) { prog.textContent = msg; },
      retrying: function () { prog.textContent = '通信が不安定なため、自動でもう一度送っています…'; },
      fail: function (msg) {
        fails++;
        sending.hidden = true; btns.hidden = false; err.hidden = false;
        err.textContent = msg + '（入力内容はそのまま残っています）';
        fb.hidden = false;
        if (fails > 1) $('[data-act="send"]', box).textContent = 'もう一度送信する';
        err.scrollIntoView({ block: 'center' });
      },
    };
  }

  function doneView(v, msg, opts, kind) {
    const links = opts.doneLinks ? opts.doneLinks(kind) : [{ href: '#', label: 'トップに戻る' }];
    v.done.innerHTML = '<div class="done">' +
      '<div class="done__mark">' + SV.icon.check + '</div>' +
      '<p class="done__msg" tabindex="-1">' + msg + '</p>' +
      '<div class="actions">' + (opts.onDone
        ? '<button type="button" class="btn btn--line btn--lg btn--block" data-act="back">管理画面に戻る</button>'
        : links.map(function (l) {
          return '<a class="btn ' + (l.primary ? 'btn--red' : 'btn--line') + ' btn--lg btn--block" href="' + esc(l.href) + '">' + esc(l.label) + '</a>';
        }).join('')) + '</div>' +
    '</div>';
    const b = $('[data-act="back"]', v.done);
    if (b) b.addEventListener('click', opts.onDone);
    v.show('done');
    $('.done__msg', v.done).focus();
  }

  function guestPicker(v, opts, filter) {
    if (opts.guest) return { get: function () { return opts.guest; }, set: function () {} };
    const field = $('[data-f="name"]', v.edit);
    return SV.combobox($('.combo', field), {
      items: function () { return (opts.guests() || []).filter(filter); },
      onPick: function (g) {
        if (g) { setFieldErr($('.field', field), ''); syncSummary(v.edit); }
        if (opts.onGuest) opts.onGuest(g);
      },
    });
  }

  function findGuest(opts, id, filter) {
    return (opts.guests ? opts.guests() || [] : []).filter(function (g) { return g.id === id && filter(g); })[0] || null;
  }

  /* ================= クイズ案 ================= */
  SV.QuizFlow = function (root, opts) {
    const u = 'qz' + (++uidN);
    const v = views(root);
    const proxy = !!opts.proxy;
    const fixed = opts.guest || null;   // name already chosen (public page) or the guest being entered for (admin)
    const guard = leaveGuard();
    const drafts = draftStore('quiz', !proxy, fixed ? fixed.id : '');
    const isQuizGuest = function (g) { return g.type !== 'B' && g.type !== 'C' && g.type !== 'Z'; };
    let draftTimer = 0;

    function qBlock(n) {
      const p = u + '-q' + n;
      return '<section class="card" data-q="' + n + '">' +
        '<h2 class="card__h"><span class="no">Q' + n + '</span>第' + n + '問</h2>' +
        '<div class="field" data-f="text"><label for="' + p + '-text">クイズ内容 ' + tag(true) + '</label>' +
          '<textarea class="textarea" id="' + p + '-text" maxlength="2000" placeholder="問題文を入力してください"></textarea><p class="err"></p></div>' +
        '<fieldset class="field" data-f="opts"><legend>選択肢 ' + tag(true) + '</legend>' +
          '<p class="hint choices__hint">2択・3択の場合は、使わない選択肢に「ー」を入力してください（例：A・Bの2択なら、CとDに「ー」）。' +
            '<button type="button" class="linkbtn" data-act="dash">空いている欄を「ー」にする</button></p>' +
          '<div class="choices">' +
          KEYS.map(function (k) {
            const K = k.toUpperCase();
            return '<div class="choice" data-k="' + k + '"><label class="choice__k" for="' + p + '-' + k + '">' + K + '</label>' +
              '<input class="input" id="' + p + '-' + k + '" maxlength="300" placeholder="選択肢' + K + '"></div>';
          }).join('') +
        '</div><p class="err"></p></fieldset>' +
        '<fieldset class="field" data-f="ans"><legend>正解 ' + tag(true) + '</legend><div class="seg" role="radiogroup">' +
          KEYS.map(function (k) {
            const K = k.toUpperCase();
            return '<label><input type="radio" name="' + p + '-ans" value="' + K + '" aria-label="' + K + 'が正解"><span>' + K + '</span></label>';
          }).join('') +
        '</div><p class="err"></p></fieldset>' +
      '</section>';
    }

    v.edit.innerHTML = '<form novalidate>' +
      (fixed && !proxy ? meStrip(fixed) : '') +
      (proxy ? proxyBanner(opts.guest) : '<p class="lead">クイズを2問ご提出ください。選択肢はA〜D（2択・3択も可）、正解を1つ選んでください。<br>入力した内容はこの端末に自動で保存されます。</p>') +
      '<div class="resub" hidden></div>' +
      '<div class="restore-box"></div>' +
      '<div class="notice notice--err form-err" role="alert" hidden></div>' +
      (fixed ? '' : nameField(u, 'ボイメのみ・CMのみのご依頼の方は、クイズ案の提出は不要です。')) +
      qBlock(1) + qBlock(2) +
      '<section class="card"><div class="field" data-f="note"><label for="' + u + '-note">備考・メッセージ ' + tag(false) + '</label>' +
        '<textarea class="textarea textarea--sm" id="' + u + '-note" maxlength="2000" placeholder="補足や、運営へのメッセージがあればどうぞ"></textarea></div></section>' +
      '<div class="actions"><button type="submit" class="btn btn--red btn--lg btn--block">入力内容を確認する</button></div>' +
    '</form>';
    const form = $('form', v.edit);
    const formErr = $('.form-err', v.edit);

    function showResub(g) {
      const box = $('.resub', v.edit);
      box.hidden = proxy || !(g && g.done && g.done.quiz);
      box.innerHTML = '<p class="notice">すでにクイズ案をご提出いただいています。もう一度送ると最新の内容に差し替わります（前回の内容も運営側で保管しています）。</p>';
    }
    const picker = guestPicker(v, Object.assign({}, opts, {
      onGuest: function (g) { showResub(g); saveDraftSoon(); },
    }), isQuizGuest);
    if (fixed) showResub(fixed);

    function fill(r) {
      [1, 2].forEach(function (n) {
        const sec = $('[data-q="' + n + '"]', v.edit);
        $('textarea', sec).value = r['q' + n] || '';
        KEYS.forEach(function (k) { $('[data-k="' + k + '"] input', sec).value = r['q' + n + k] || ''; });
        const radio = $('input[value="' + (r['q' + n + 'ans'] || '') + '"]', sec);
        if (radio) radio.checked = true;
      });
      $('#' + u + '-note').value = r.note || '';
    }

    function collect() {
      return {
        guest: picker.get(),
        questions: [1, 2].map(function (n) {
          const sec = $('[data-q="' + n + '"]', v.edit);
          const q = { text: $('textarea', sec).value.trim(), ans: (($('input[type=radio]:checked', sec) || {}).value) || '' };
          KEYS.forEach(function (k) { q[k] = $('[data-k="' + k + '"] input', sec).value.trim(); });
          return q;
        }),
        note: $('#' + u + '-note').value.trim(),
      };
    }

    // --- drafts ---
    function hasContent(d) {
      return !!d.note || [1, 2].some(function (n) {
        const p = 'q' + n;
        return d[p] || d[p + 'ans'] || KEYS.some(function (k) { return d[p + k]; });
      });
    }
    function saveDraftNow() {
      draftTimer = 0;
      if (guard.done) return;   // already sent: never bring the draft back
      const d = collect();
      const flat = { guestId: d.guest ? d.guest.id : '', note: d.note };
      d.questions.forEach(function (q, i) {
        const p = 'q' + (i + 1);
        flat[p] = q.text; flat[p + 'ans'] = q.ans;
        KEYS.forEach(function (k) { flat[p + k] = q[k]; });
      });
      const any = hasContent(flat) || (!fixed && !!d.guest);   // a fixed name alone is nothing to keep
      guard.dirty = any;
      if (any) drafts.save(flat); else drafts.clear();
    }
    function saveDraftSoon() {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(saveDraftNow, 300);
    }
    form.addEventListener('input', saveDraftSoon);
    form.addEventListener('change', saveDraftSoon);

    if (opts.prefill) fill(opts.prefill);
    let saved = drafts.load();
    if (saved && fixed && !hasContent(saved)) { drafts.clear(); saved = null; }
    if (saved) {
      fill(saved);
      const g = saved.guestId ? findGuest(opts, saved.guestId, isQuizGuest) : null;
      if (g) picker.set(g);
      guard.dirty = true;
      const box = $('.restore-box', v.edit);
      box.innerHTML = restoredNotice('前回入力途中だった内容を復元しました。');
      $('[data-act="discard"]', box).addEventListener('click', function () {
        drafts.clear();
        form.reset();
        picker.set(null);
        guard.dirty = false;
        box.innerHTML = '';
      });
    }

    function validate(d) {
      let n = 0;
      const nf = $('[data-f="name"] .field', v.edit);
      if (nf) { setFieldErr(nf, d.guest ? '' : 'お名前を候補から選んでください'); if (!d.guest) n++; }
      d.questions.forEach(function (q, i) {
        const sec = $('[data-q="' + (i + 1) + '"]', v.edit);
        setFieldErr($('[data-f="text"]', sec), q.text ? '' : 'クイズ内容を入力してください');
        if (!q.text) n++;
        const empty = KEYS.filter(function (k) { return !q[k]; });
        const real = KEYS.filter(function (k) { return q[k] && !isBlank(q[k]); });
        KEYS.forEach(function (k) { $('[data-k="' + k + '"]', sec).classList.toggle('is-empty', !q[k]); });
        const optErr = empty.length
          ? '選択肢' + empty.map(function (k) { return k.toUpperCase(); }).join('・') + 'を入力してください（使わない選択肢には「ー」）'
          : real.length < 2 ? '選択肢は2つ以上入力してください' : '';
        setFieldErr($('[data-f="opts"]', sec), optErr);
        if (optErr) n++;
        const ansErr = !q.ans ? '正解をA〜Dから1つ選んでください'
          : isBlank(q[q.ans.toLowerCase()]) ? '正解に「ー」（使わない選択肢）が選ばれています。正解の選択肢を選んでください' : '';
        setFieldErr($('[data-f="ans"]', sec), ansErr);
        if (ansErr) n++;
      });
      formErr.hidden = !n;
      formErr.textContent = n ? '入力が足りない項目が' + n + 'か所あります。赤い表示のところをご確認ください。' : '';
      return !n;
    }

    form.addEventListener('click', function (e) {
      const b = e.target.closest('[data-act="dash"]');
      if (!b) return;
      const f = b.closest('[data-f="opts"]');
      let filled = 0;
      KEYS.forEach(function (k) {
        const inp = $('[data-k="' + k + '"] input', f);
        if (!inp.value.trim()) { inp.value = DASH; filled++; }
      });
      if (!filled) { SV.toast('空いている選択肢はありません'); return; }
      form.dispatchEvent(new Event('input', { bubbles: true }));
      $$('.choice', f).forEach(function (ch) { if ($('input', ch).value.trim()) ch.classList.remove('is-empty'); });
      if (!$('.choice.is-empty', f)) setFieldErr(f, '');
      syncSummary(v.edit);
    });

    // clear an error as soon as the field is fixed
    form.addEventListener('input', function (e) {
      const f = e.target.closest('.field.is-invalid');
      if (!f) return;
      if (f.getAttribute('data-f') === 'opts') {
        const ch = e.target.closest('.choice');
        if (ch && e.target.value.trim()) ch.classList.remove('is-empty');
        if (!$('.choice.is-empty', f)) setFieldErr(f, '');
      } else if (f.getAttribute('data-f') !== 'name') setFieldErr(f, '');
      syncSummary(v.edit);
    });
    form.addEventListener('change', function (e) {
      if (e.target.type === 'radio') setFieldErr(e.target.closest('.field'), '');
      syncSummary(v.edit);
    });

    let data = null, sid = '', busy = false;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      data = collect();
      if (!validate(data)) { scrollToFirstError(v.edit); return; }
      showConfirm();
    });

    function asText(d) {
      return '【SVARAC クイズ案】\nお名前：' + d.guest.name + '\n\n' + d.questions.map(function (q, i) {
        return '■第' + (i + 1) + '問\n' + q.text + '\n' + KEYS.filter(function (k) { return !isBlank(q[k]); }).map(function (k) { return k.toUpperCase() + '. ' + q[k]; }).join('\n') + '\n正解：' + q.ans;
      }).join('\n\n') + (d.note ? '\n\n備考：' + d.note : '');
    }

    function showConfirm() {
      sid = SV.sid('q');   // the same id for every retry of this send, so it can only be stored once
      v.confirm.innerHTML =
        '<p class="lead">以下の内容で送信します。よろしければ「この内容で送信する」を押してください。</p>' +
        '<section class="card"><dl class="dl"><div><dt>お名前</dt><dd>' + esc(data.guest.name) + '</dd></div></dl></section>' +
        data.questions.map(function (q, i) {
          return '<section class="card"><h2 class="card__h"><span class="no">Q' + (i + 1) + '</span>第' + (i + 1) + '問</h2><dl class="dl">' +
            '<div><dt>クイズ内容</dt><dd>' + esc(q.text) + '</dd></div>' +
            '<div><dt>選択肢と正解</dt><dd><ul class="opts">' + KEYS.map(function (k) { return optHtml(q, k); }).join('') + '</ul></dd></div>' +
          '</dl></section>';
        }).join('') +
        '<section class="card"><dl class="dl"><div><dt>備考・メッセージ</dt><dd>' + (data.note ? esc(data.note) : '<span class="empty">なし</span>') + '</dd></div></dl></section>' +
        confirmActions();
      const ui = sendingUI(v.confirm, {
        hint: 'お手数ですが、下のボタンで入力内容をコピーして、運営へDMでお送りください。',
        text: function () { return asText(data); },
      });
      $('[data-act="edit"]', v.confirm).addEventListener('click', function () { v.show('edit'); });
      $('[data-act="send"]', v.confirm).addEventListener('click', function () {
        if (busy) return;
        busy = true; guard.busy = true;
        ui.start('送信しています…');
        SV.api('submitQuiz', { sid: sid, guestId: data.guest.id, questions: data.questions, note: data.note, pw: opts.pw }, { onRetry: ui.retrying })
          .then(function () {
            busy = false;
            clearTimeout(draftTimer);
            drafts.clear();
            guard.release();
            if (opts.onSubmitted) opts.onSubmitted(data.guest, 'quiz');
            doneView(v, proxy ? '代理入力で保存しました。' : 'ありがとうございます！<br>2日を目処にご連絡します。', opts, 'quiz');
          }, function (err) {
            busy = false; guard.busy = false;
            ui.fail(err.message);
          });
      });
      v.show('confirm');
    }

    const flush = function () { if (draftTimer) { clearTimeout(draftTimer); saveDraftNow(); } };
    window.addEventListener('pagehide', flush);
    return {
      // leaving this form for another name: keep what was typed, stop guarding the tab
      destroy: function () { flush(); window.removeEventListener('pagehide', flush); guard.release(); },
    };
  };

  /* iPhone: a web page can't open Voice Memos, so show the way through the Files app */
  function voiceMemoHowto() {
    return '<details class="howto"><summary><span>「ボイスメモ」の録音を出す方法</span></summary><ol>' +
      '<li>「ボイスメモ」で提出する録音をタップ →「…」→「共有」→「“ファイル”に保存」→ 保存先（「このiPhone内」など）を選んで「保存」</li>' +
      '<li>このページに戻り、下の点線の枠をタップ →「ファイルを選択」</li>' +
      '<li>「最近使った項目」から保存した録音を選ぶ（右上の「選択」で、まとめて選ぶこともできます）</li>' +
      '</ol><p class="howto__note">「写真ライブラリ」「ビデオを撮る」は使いません。</p></details>';
  }

  /* ================= ボイメ ================= */
  SV.VoiceFlow = function (root, opts) {
    const u = 'vm' + (++uidN);
    const v = views(root);
    const proxy = !!opts.proxy;
    const fixed = opts.guest || null;
    const guard = leaveGuard();
    const drafts = draftStore('voice', !proxy, fixed ? fixed.id : '');
    const anyGuest = function () { return true; };
    let draftTimer = 0;

    v.edit.innerHTML = '<form novalidate>' +
      (fixed && !proxy ? meStrip(fixed) : '') +
      (proxy ? proxyBanner(opts.guest) : '<p class="lead voice-lead"></p>') +
      '<div class="resub" hidden></div>' +
      '<div class="restore-box"></div>' +
      '<div class="notice notice--err form-err" role="alert" hidden></div>' +
      (fixed ? '' : nameField(u, '')) +
      // ドパヅメ only: the guest's own icon image
      '<section class="card" data-f="icon" hidden><h2 class="card__h">アイコン画像</h2>' +
        '<div class="ipick">' +
          '<div class="ipick__prev"></div>' +
          '<div class="ipick__side">' +
            '<div class="ipick__note"></div>' +
            '<div class="ipick__btns"><label class="btn btn--gold btn--sm ipick__choose" for="' + u + '-icon">画像を選ぶ</label>' +
              '<button type="button" class="btn btn--ghost btn--sm" data-act="icon-clear" hidden>取り消す</button></div>' +
            '<input class="sr" type="file" id="' + u + '-icon" accept="image/jpeg,image/png,.jpg,.jpeg,.png">' +
            '<p class="hint">JPG・PNG（10MBまで）。</p>' +
            '<p class="err"></p>' +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="card" data-f="audio"><h2 class="card__h audio-h">音源</h2>' +
        '<p class="card__lead audio-lead">ここに直接入れるか、下のギガファイル便の欄にURLを入れてください。</p>' +
        (SV.isIOS ? voiceMemoHowto() : '') +
        '<div data-slot="intro"></div><div class="adopted-ref" hidden></div><div data-slot="quiz"></div><div data-slot="cm"></div><div data-slot="dopa"></div>' +
      '</section>' +
      '<section class="card" data-f="giga-card"><h2 class="card__h">ギガファイル便で提出される方はこちら</h2>' +
        '<div class="field" data-f="giga"><label for="' + u + '-giga">ダウンロードページのURL ' + tag(false) + '</label>' +
          '<input class="input" id="' + u + '-giga" type="url" inputmode="url" autocomplete="off" placeholder="https://〇〇.gigafile.nu/…">' +
          '<p class="hint">※ 保存期間を<strong>100日</strong>に設定してください</p><p class="err"></p></div>' +
      '</section>' +
      '<section class="card"><div class="field"><label for="' + u + '-note">備考・メッセージ ' + tag(false) + '</label>' +
        '<textarea class="textarea textarea--sm" id="' + u + '-note" maxlength="2000" placeholder="補足や、運営へのメッセージがあればどうぞ"></textarea></div></section>' +
      '<div class="actions"><button type="submit" class="btn btn--red btn--lg btn--block">入力内容を確認する</button></div>' +
    '</form>';
    const form = $('form', v.edit), formErr = $('.form-err', v.edit), gigaIn = $('#' + u + '-giga'), noteIn = $('#' + u + '-note');
    // 自己紹介 1本・クイズ 5本まで（A/B のゲスト）／ CM 1本（C）／ ドパヅメの音声 1本＋アイコン（D）／ スタッフ（Z・代理入力のみ）は A〜C の全部
    const ALL = [
      { slot: 'intro', label: '自己紹介', title: '自己紹介の音源', doneKey: 'intro', max: 1 },
      { slot: 'quiz', label: 'クイズ', title: 'クイズの音源', doneKey: 'quizAudio', max: 5 },
      { slot: 'cm', label: 'CM', title: 'CMの音源', doneKey: 'cm', max: 1 },
      { slot: 'dopa', label: 'ドパヅメ', title: '20秒の音声', doneKey: 'dopa', max: 1 },
    ];
    const lists = {};
    ALL.forEach(function (s) {
      lists[s.slot] = SV.audioList($('[data-slot="' + s.slot + '"]', v.edit), {
        slot: s.slot, label: s.title, addLabel: s.title + 'を追加する', required: !proxy, max: s.max,
        onChange: function (f) {
          syncSummary(v.edit);
          if (f) guard.dirty = true;
        },
      });
    });

    let guest = opts.guest || null;
    let SLOTS = [];
    const isCM = function () { return !!(guest && guest.type === 'C'); };
    const isStaff = function () { return !!(guest && guest.type === 'Z'); };
    const isDopa = function () { return !!(guest && guest.type === 'D'); };
    const iconSec = $('[data-f="icon"]', v.edit), iconIn = $('#' + u + '-icon'), iconClear = $('[data-act="icon-clear"]', iconSec);
    let icon = null, iconToken = 0;   // the chosen icon: { file, thumb, url }
    function layout() {
      SLOTS = ALL.filter(function (s) {
        if (isStaff()) return s.slot !== 'dopa';
        if (isCM()) return s.slot === 'cm';
        if (isDopa()) return s.slot === 'dopa';
        return s.slot === 'intro' || s.slot === 'quiz';
      });
      ALL.forEach(function (s) { lists[s.slot].show(SLOTS.indexOf(s) >= 0); });
      const dopa = isDopa();
      iconSec.hidden = !dopa || proxy;   // the admin registers icons on the guest's page
      $('[data-f="giga-card"]', v.edit).hidden = dopa;
      $('.audio-h', v.edit).textContent = dopa ? '音声' : '音源';
      $('.audio-lead', v.edit).textContent = dopa ? '音声ファイルを1つ選んでください（m4a・mp3・wav など）。' : 'ここに直接入れるか、下のギガファイル便の欄にURLを入れてください。';
      const lead = $('.voice-lead', v.edit);
      if (lead) {
        if (dopa) lead.innerHTML = DOPA_LEAD;
        else {
          lead.textContent = isCM() ? 'CMの音源をご提出ください。'
            : '「自己紹介」と「クイズ」の音源をご提出ください。' + (fixed ? '' : 'CMのご依頼の方は、お名前を選ぶとCMの欄に切り替わります。');
        }
      }
    }
    SV._zones = function () { return SLOTS.reduce(function (a, s) { return a.concat(lists[s.slot].zones()); }, []); };
    function drawIcon() {
      const had = !!(guest && guest.done && guest.done.icon);
      $('.ipick__prev', iconSec).innerHTML = icon ? '<img src="' + esc(icon.url) + '" alt="選んだアイコン画像">' : '<span>' + (had ? '提出済み' : '未選択') + '</span>';
      $('.ipick__prev', iconSec).classList.toggle('is-set', !!icon);
      iconClear.hidden = !icon;
      $('.ipick__choose', iconSec).textContent = icon || had ? '別の画像にする' : '画像を選ぶ';
      $('.ipick__note', iconSec).innerHTML = had && !icon ? '<p class="notice">提出済みの画像があります。差し替える場合だけ選んでください。</p>' : '';
    }
    function showPrevious() {
      layout();
      SLOTS.forEach(function (s) {
        const has = guest && guest.done && guest.done[s.doneKey];
        lists[s.slot].setPrevious(has ? '<p class="notice">提出済みの' + (s.slot === 'dopa' ? '音声' : '音源') + 'があります。差し替える場合だけ選んでください（選んだ' + (s.slot === 'dopa' ? '音声' : '音源') + 'で、前回分がまるごと差し替わります）。</p>' : '');
      });
      drawIcon();
      const box = $('.resub', v.edit);
      if (box) {
        const d = (guest && guest.done) || {};
        const any = d.intro || d.quizAudio || d.cm || d.giga || d.dopa || (isDopa() && d.icon);
        box.hidden = proxy || !any;
        box.innerHTML = isDopa()
          ? '<p class="notice">すでにご提出いただいています。差し替えたいもの（音声・アイコン画像）だけ選んで送れば、それが最新版になります（前回分も運営側で保管しています）。</p>'
          : '<p class="notice">すでにボイメをご提出いただいています。差し替えたい音源だけ選んで送れば、その音源が最新版になります（前回分も運営側で保管しています）。</p>';
      }
    }
    function pickIcon(f) {
      setFieldErr(iconSec, '');
      if (!SV.isIconFile(f)) { setFieldErr(iconSec, 'JPGかPNGの画像を選んでください（' + (f.name || 'このファイル') + 'は使えません）'); return; }
      if (f.size > SV.ICON_MAX) { setFieldErr(iconSec, '画像は10MBまでにしてください（' + SV.bytes(f.size) + '）'); return; }
      const my = ++iconToken;
      SV.makeThumb(f).then(function (t) {
        if (my !== iconToken) return;
        if (!t) { setFieldErr(iconSec, '画像を読み込めませんでした。JPGかPNGの画像を選んでください'); return; }
        if (icon) URL.revokeObjectURL(icon.url);
        icon = { file: f, thumb: t.thumb, url: URL.createObjectURL(f) };
        guard.dirty = true;
        drawIcon();
        syncSummary(v.edit);
      });
    }
    iconIn.addEventListener('change', function () {
      const f = iconIn.files && iconIn.files[0];
      iconIn.value = '';
      if (f) pickIcon(f);
    });
    iconClear.addEventListener('click', function () {
      iconToken++;
      if (icon) URL.revokeObjectURL(icon.url);
      icon = null;
      drawIcon();
    });
    // a picture dragged onto the card (computers)
    iconSec.addEventListener('dragover', function (e) { e.preventDefault(); iconSec.classList.add('is-over'); });
    iconSec.addEventListener('dragleave', function (e) { if (!iconSec.contains(e.relatedTarget)) iconSec.classList.remove('is-over'); });
    iconSec.addEventListener('drop', function (e) {
      e.preventDefault();
      iconSec.classList.remove('is-over');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) pickIcon(f);
    });
    const picker = guestPicker(v, Object.assign({}, opts, {
      onGuest: function (g) { guest = g; showPrevious(); saveDraftSoon(); },
    }), anyGuest);
    showPrevious();

    // the quiz the show adopted from this guest's proposal: shown right above the quiz audio
    if (opts.adopted && SLOTS.some(function (s) { return s.slot === 'quiz'; })) {
      const ref = $('.adopted-ref', v.edit);
      opts.adopted().then(function (a) {
        if (!a || !a.questions || !a.questions.length) return;
        ref.innerHTML = '<p class="adopted-ref__h">採用されたクイズ</p>' +
          '<p class="adopted-ref__lead">' + (a.questions.length > 1 ? 'この2問' : 'この問題') + 'の音源を、下の「クイズの音源」でご提出ください。</p>' + SV.adoptedHtml(a.questions);
        ref.hidden = false;
      }, function () { /* the form works without it */ });
    }

    gigaIn.addEventListener('input', function () { setFieldErr($('[data-f="giga"]', v.edit), ''); SLOTS.forEach(function (s) { if (gigaIn.value.trim()) lists[s.slot].setErr(''); }); syncSummary(v.edit); });

    // --- drafts (name, URL and message; audio files have to be chosen again) ---
    function saveDraftNow() {
      draftTimer = 0;
      if (guard.done) return;   // already sent: never bring the draft back
      const g = picker.get(), giga = gigaIn.value.trim(), note = noteIn.value.trim();
      const any = !!(giga || note || (!fixed && g));   // a fixed name alone is nothing to keep
      guard.dirty = any || SLOTS.some(function (s) { return lists[s.slot].items().length; });
      if (any) drafts.save({ guestId: g ? g.id : '', giga: giga, note: note }); else drafts.clear();
    }
    function saveDraftSoon() {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(saveDraftNow, 300);
    }
    gigaIn.addEventListener('input', saveDraftSoon);
    noteIn.addEventListener('input', saveDraftSoon);
    let saved = drafts.load();
    if (saved && fixed && !saved.giga && !saved.note) { drafts.clear(); saved = null; }
    if (saved) {
      gigaIn.value = saved.giga || '';
      noteIn.value = saved.note || '';
      const g = saved.guestId ? findGuest(opts, saved.guestId, anyGuest) : null;
      if (g) picker.set(g);
      guard.dirty = true;
      const box = $('.restore-box', v.edit);
      box.innerHTML = restoredNotice('前回入力途中だった内容（' + (fixed ? '' : 'お名前・') + 'URL・備考）を復元しました。音源はもう一度選んでください。');
      $('[data-act="discard"]', box).addEventListener('click', function () {
        drafts.clear();
        gigaIn.value = ''; noteIn.value = '';
        picker.set(null);
        box.innerHTML = '';
      });
    }

    function collect() {
      const files = { intro: [], quiz: [], cm: [], dopa: [] };
      SLOTS.forEach(function (s) { files[s.slot] = lists[s.slot].items(); });   // only the fields shown for this guest
      return {
        guest: picker.get(),
        files: files,
        giga: isDopa() ? '' : gigaIn.value.trim(),
        note: noteIn.value.trim(),
        icon: isDopa() && !proxy ? icon : null,
      };
    }

    function validate(d) {
      let n = 0;
      const nf = $('[data-f="name"] .field', v.edit);
      if (nf) { setFieldErr(nf, d.guest ? '' : 'お名前を候補から選んでください'); if (!d.guest) n++; }
      const gf = $('[data-f="giga"]', v.edit);
      const gigaBad = d.giga && !/^https?:\/\/\S+$/i.test(d.giga);
      setFieldErr(gf, gigaBad ? 'URLは https:// から始まる形で入力してください' : '');
      if (gigaBad) n++;
      const done = (d.guest && d.guest.done) || {};
      const hasGiga = !!d.giga || !!done.giga;
      if (proxy) {
        if (!SLOTS.some(function (s) { return d.files[s.slot].length; }) && !d.giga && !d.note) {
          lists[SLOTS[0].slot].setErr(isDopa() ? '音声か備考を入れてください' : '音源・ギガファイル便のURL・備考のどれかを入れてください');
          n++;
        }
      } else if (isDopa()) {
        const okAudio = !!(d.files.dopa.length || done.dopa);
        const okIcon = !!(d.icon || done.icon);
        lists.dopa.setErr(okAudio ? '' : '20秒の音声を選んでください');
        setFieldErr(iconSec, okIcon ? '' : 'アイコン画像を選んでください');
        if (!okAudio) n++;
        if (!okIcon) n++;
        if (okAudio && okIcon && !d.files.dopa.length && !d.icon) {   // both handed in before, nothing new chosen
          lists.dopa.setErr('差し替える音声か、アイコン画像を選んでください');
          n++;
        }
      } else {
        SLOTS.forEach(function (s) {
          const ok = d.files[s.slot].length || done[s.doneKey] || hasGiga;
          lists[s.slot].setErr(ok ? '' : s.label + 'の音源を選んでください（ギガファイル便で提出する場合は、下の欄にURLを入れてください）');
          if (!ok) n++;
        });
      }
      formErr.hidden = !n;
      formErr.textContent = n ? '入力が足りない項目が' + n + 'か所あります。赤い表示のところをご確認ください。' : '';
      return !n;
    }

    let data = null, sid = '', busy = false;
    const mk = function () { return typeof WeakMap === 'function' ? new WeakMap() : new Map(); };
    const uploaded = mk(), fileSid = mk();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      data = collect();
      if (!validate(data)) { scrollToFirstError(v.edit); return; }
      showConfirm();
    });

    function audioRow(s) {
      const list = data.files[s.slot];
      const done = (data.guest && data.guest.done) || {};
      let body;
      if (list.length) {
        body = list.map(function (it, i) {
          return '<div class="confirm-audio">' + (list.length > 1 ? '<div class="drop__h">' + (i + 1) + '本目</div>' : '') +
            '<div class="drop__meta"><span class="drop__name">' + esc(it.file.name) + '</span><span class="drop__info">' + esc([SV.bytes(it.file.size), SV.dur(it.dur)].filter(Boolean).join('・')) + '</span></div>' +
            '<audio controls preload="metadata" src="' + esc(it.url) + '"></audio></div>';
        }).join('');
      } else if (data.giga) {
        body = 'ギガファイル便で提出';
      } else if (done[s.doneKey]) {
        body = '<span class="empty">前回ご提出の音源のまま</span>';
      } else if (done.giga) {
        body = '<span class="empty">前回のギガファイル便のまま</span>';
      } else {
        body = '<span class="empty">なし</span>';
      }
      return '<div><dt>' + s.title + (list.length > 1 ? '（' + list.length + '本）' : '') + '</dt><dd class="drop">' + body + '</dd></div>';
    }
    function iconRow() {
      const done = (data.guest && data.guest.done) || {};
      const body = data.icon
        ? '<div class="ipick ipick--sm"><div class="ipick__prev is-set"><img src="' + esc(data.icon.url) + '" alt="送るアイコン画像"></div>' +
          '<span class="drop__info">' + esc(data.icon.file.name) + '・' + esc(SV.bytes(data.icon.file.size)) + '</span></div>'
        : '<span class="empty">' + (done.icon ? '前回ご提出の画像のまま' : 'なし') + '</span>';
      return '<div><dt>アイコン画像</dt><dd>' + body + '</dd></div>';
    }

    function asText(d) {
      const dopa = d.guest.type === 'D';
      return '【SVARAC ' + (dopa ? 'ドパヅメ' : 'ボイメ') + '】\nお名前：' + d.guest.name + SLOTS.map(function (s) {
        const l = d.files[s.slot];
        return '\n' + s.title + '：' + (l.length ? l.map(function (it) { return it.file.name; }).join('、') : (d.giga ? 'ギガファイル便' : 'なし'));
      }).join('') +
        (dopa ? '\nアイコン画像：' + (d.icon ? d.icon.file.name : 'なし') : '') +
        (d.giga ? '\nギガファイル便：' + d.giga : '') + (d.note ? '\n備考：' + d.note : '');
    }

    function showConfirm() {
      sid = SV.sid('v');
      const dopa = isDopa();
      v.confirm.innerHTML =
        '<p class="lead">以下の内容で送信します。' + (dopa ? '音声' : '音源') + 'は再生して確認できます。</p>' +
        '<section class="card"><dl class="dl"><div><dt>お名前</dt><dd>' + esc(data.guest.name) + '</dd></div></dl></section>' +
        '<section class="card"><dl class="dl">' + (dopa && !proxy ? iconRow() : '') + SLOTS.map(audioRow).join('') +
          (dopa ? '' : '<div><dt>ギガファイル便のURL</dt><dd>' + (data.giga ? esc(data.giga) : '<span class="empty">なし</span>') + '</dd></div>') +
          '<div><dt>備考・メッセージ</dt><dd>' + (data.note ? esc(data.note) : '<span class="empty">なし</span>') + '</dd></div>' +
        '</dl></section>' +
        (data.giga ? '<p class="notice">ギガファイル便の保存期間が<strong>100日</strong>になっているか、もう一度ご確認ください。</p>' : '') +
        confirmActions();
      const ui = sendingUI(v.confirm, {
        hint: dopa ? 'お手数ですが、下のボタンで入力内容をコピーして、運営へDMでご相談ください。'
          : 'お手数ですが、音源をギガファイル便にアップして上の欄にURLを入れて送るか、下のボタンで入力内容をコピーして運営へDMでご相談ください。',
        text: function () { return asText(data); },
      });
      $('[data-act="edit"]', v.confirm).addEventListener('click', function () { v.show('edit'); });
      $('[data-act="send"]', v.confirm).addEventListener('click', function () {
        SV.stopAudio(v.confirm);
        send(ui);
      });
      v.show('confirm');
    }

    function send(ui) {
      if (busy) return;
      busy = true; guard.busy = true;
      const todo = [];
      SLOTS.forEach(function (s) {
        const list = data.files[s.slot];
        list.forEach(function (it, i) { todo.push({ s: s, it: it, label: s.title + (list.length > 1 ? '（' + (i + 1) + '本目）' : '') }); });
      });
      const ic = data.icon;   // ドパヅメ: sent after the audio, before the submission itself
      const total = todo.length + (ic ? 1 : 0) + 1;
      ui.start(todo.length ? todo[0].label + 'を送信しています…（1/' + total + '）' : ic ? 'アイコン画像を送信しています…（1/' + total + '）' : '送信しています…');
      const ids = { intro: [], quiz: [], cm: [], dopa: [] };
      let chain = Promise.resolve();
      todo.forEach(function (t, i) {
        chain = chain.then(function () {
          const f = t.it.file;
          ui.step(t.label + 'を送信しています…（' + (i + 1) + '/' + total + '）' + (f.size > 8 * 1024 * 1024 ? ' 大きいファイルは1分ほどかかります' : ''));
          const prev = uploaded.has(f) ? uploaded.get(f) : null;
          if (prev && prev.guestId === data.guest.id) { ids[t.s.slot].push({ fileId: prev.fileId, dur: t.it.dur }); return null; }
          if (!fileSid.has(f)) fileSid.set(f, SV.sid('u'));
          return SV.readBase64(f).then(function (b64) {
            return SV.api('upload', { sid: fileSid.get(f), guestId: data.guest.id, slot: t.s.slot, fileName: f.name, mime: f.type || '', data: b64, pw: opts.pw },
              { timeout: 330000, onRetry: ui.retrying });
          }).then(function (res) {
            uploaded.set(f, { guestId: data.guest.id, fileId: res.fileId });
            ids[t.s.slot].push({ fileId: res.fileId, dur: t.it.dur });
          });
        });
      });
      if (ic) {
        chain = chain.then(function () {
          ui.step('アイコン画像を送信しています…（' + (todo.length + 1) + '/' + total + '）');
          const prev = uploaded.has(ic.file) ? uploaded.get(ic.file) : null;
          if (prev && prev.guestId === data.guest.id) return null;
          if (!fileSid.has(ic.file)) fileSid.set(ic.file, SV.sid('i'));
          return SV.readBase64(ic.file).then(function (b64) {
            return SV.api('myIcon', { sid: fileSid.get(ic.file), guestId: data.guest.id, fileName: ic.file.name, mime: ic.file.type || '', data: b64, thumb: ic.thumb },
              { timeout: 300000, onRetry: ui.retrying });
          }).then(function () { uploaded.set(ic.file, { guestId: data.guest.id }); });
        });
      }
      chain.then(function () {
        ui.step('仕上げています…（' + total + '/' + total + '）');
        const body = { sid: sid, guestId: data.guest.id, giga: data.giga, note: data.note, pw: opts.pw };
        SLOTS.forEach(function (s) { if (ids[s.slot].length) body[s.slot] = ids[s.slot]; });
        if (ic) body.icon = true;
        return SV.api('submitVoice', body, { onRetry: ui.retrying });
      }).then(function () {
        busy = false;
        clearTimeout(draftTimer);
        drafts.clear();
        guard.release();
        if (opts.onSubmitted) opts.onSubmitted(data.guest, 'voice', { intro: !!ids.intro.length, quizAudio: !!ids.quiz.length, cm: !!ids.cm.length, dopa: !!ids.dopa.length, icon: !!ic, giga: !!data.giga });
        doneView(v, proxy ? '代理入力で保存しました。' : 'ありがとうございます！<br>不備がある場合はご連絡します。', opts, 'voice');
      }, function (err) {
        busy = false; guard.busy = false;
        const big = !isDopa() && todo.some(function (t) { return t.it.file.size > 15 * 1024 * 1024; });
        ui.fail(err.message + (big && err.retryable ? '。大きいファイルは、ギガファイル便での提出もご検討ください' : ''));
      });
    }

    const flush = function () { if (draftTimer) { clearTimeout(draftTimer); saveDraftNow(); } };
    window.addEventListener('pagehide', flush);
    return {
      destroy: function () { flush(); window.removeEventListener('pagehide', flush); guard.release(); SV.stopAudio(root); if (icon) URL.revokeObjectURL(icon.url); },
    };
  };
})();
