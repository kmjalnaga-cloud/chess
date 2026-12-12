/* 화면과 게임 진행 */
(function () {
  'use strict';

  var GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  var VS = '︎'; // 이모지가 아닌 글자 모양으로 표시
  var COLOR_KO = { w: '백', b: '흑' };
  var MODE_KO = { '2p': '👥 2인', practice: '🎯 연습', ai: '🤖 컴퓨터와 대결' };
  var LEVEL_KO = { 1: '하수', 2: '중수', 3: '고수', 4: '최고수' };
  var REASON_KO = {
    checkmate: '체크메이트', stalemate: '스테일메이트 — 둘 수 있는 수가 없습니다',
    material: '기물 부족 — 메이트를 만들 수 없습니다', fifty: '50수 규칙',
    repetition: '같은 국면 3회 반복'
  };
  var SAVE_KEY = 'chess.saves.v1', AUTO_KEY = 'chess.autosave.v1';

  var S = {
    mode: null, level: 2, playerColor: 'w', flipped: false,
    history: [], idx: 0,
    selected: -1, targets: [],
    pop: -1, popTimer: null,
    hint: null,
    aiThinking: false, aiReq: 0,
    facing: (function () { try { return localStorage.getItem('chess.facing') === '1'; } catch (e) { return false; } })()
  };

  var $ = function (id) { return document.getElementById(id); };
  var boardEl = $('board');
  var squares = []; // square index -> element

  // ------------------------------------------------------------ 유틸
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.classList.remove('show'); }, ms || 2200);
  }
  function show(id) { $(id).classList.remove('hidden'); }
  function hide(id) { $(id).classList.add('hidden'); }
  function glyph(p) { return GLYPH[p.toLowerCase()] + VS; }
  function cur() { return S.history[S.idx]; }
  function atEnd() { return S.idx === S.history.length - 1; }

  // 연습 모드에서는 항상 흑 차례로 본다
  function activePos(pos) {
    pos = pos || cur().pos;
    if (S.mode === 'practice' && pos.turn === 'w') {
      var c = Chess.clone(pos); c.turn = 'b'; c.ep = -1; return c;
    }
    return pos;
  }

  function repetitions(idx) {
    var key = S.history[idx].key, n = 0;
    for (var i = 0; i <= idx; i++) if (S.history[i].key === key) n++;
    return n;
  }

  function statusAt(idx) {
    var pos = activePos(S.history[idx].pos);
    if (S.mode !== 'practice') return Chess.gameStatus(pos, repetitions(idx));
    // 연습: 흑만 둔다. 백 킹이 체크인데 피할 곳이 없으면 흑 승리
    var wv = Chess.clone(pos); wv.turn = 'w'; wv.ep = -1;
    var wCheck = Chess.inCheck(wv, 'w');
    if (wCheck && Chess.legalMoves(wv).length === 0) return { over: true, winner: 'b', reason: 'checkmate', check: true, checkColor: 'w' };
    if (Chess.legalMoves(pos).length === 0) return { over: true, winner: null, reason: 'stalemate', check: false };
    if (Chess.insufficientMaterial(pos)) return { over: true, winner: null, reason: 'material', check: wCheck, checkColor: 'w' };
    return { over: false, check: wCheck, checkColor: 'w' };
  }

  // ------------------------------------------------------------ 보드 만들기
  function buildBoard() {
    boardEl.innerHTML = '';
    squares = new Array(64);
    for (var d = 0; d < 64; d++) {
      var s = S.flipped ? 63 - d : d;
      var r = s >> 3, c = s & 7;
      var el = document.createElement('div');
      el.className = 'sq ' + ((r + c) % 2 ? 'dark' : 'light');
      el.dataset.sq = s;
      var dr = d >> 3, dc = d & 7;
      if (dr === 7) { var f = document.createElement('span'); f.className = 'coord file'; f.textContent = 'abcdefgh'[c]; el.appendChild(f); }
      if (dc === 0) { var k = document.createElement('span'); k.className = 'coord rank'; k.textContent = 8 - r; el.appendChild(k); }
      var p = document.createElement('span'); p.className = 'piece'; el.appendChild(p);
      el.addEventListener('click', onSquareClick);
      boardEl.appendChild(el);
      squares[s] = el;
    }
  }

  // ------------------------------------------------------------ 그리기
  function render() {
    if (!S.history.length) return;
    var h = cur(), pos = h.pos, st = statusAt(S.idx);
    var act = activePos();
    var checkColor = st.checkColor || act.turn;
    var checkSq = st.check ? pos.kings[checkColor] : -1;
    var targetMap = {};
    S.targets.forEach(function (m) { targetMap[m.to] = m; });

    for (var s = 0; s < 64; s++) {
      var el = squares[s], p = pos.board[s];
      var cls = 'sq ' + ((((s >> 3) + (s & 7)) % 2) ? 'dark' : 'light');
      if (h.move && (h.move.from === s || h.move.to === s)) cls += ' last';
      if (s === S.selected) cls += ' selected';
      if (targetMap[s]) cls += ' target' + (targetMap[s].captured ? ' capture' : '');
      if (s === checkSq) cls += ' in-check';
      if (S.hint && (S.hint.from === s || S.hint.to === s)) cls += ' hint';
      el.className = cls;
      var pe = el.querySelector('.piece');
      var txt = p ? glyph(p) : '';
      if (pe.textContent !== txt) pe.textContent = txt;
      var pcls = 'piece' + (p ? ' ' + Chess.colorOf(p) : '') + (s === S.pop && p ? ' pop' : '');
      if (pe.className !== pcls) pe.className = pcls;
    }

    // 차례 표시
    var turnText, dotCls = act.turn;
    if (st.over) {
      turnText = st.winner ? '게임 종료 — ' + winnerName(st.winner) + ' 승리' : '게임 종료 — 무승부';
      dotCls = st.winner || '';
    } else if (S.mode === 'ai') {
      if (act.turn === S.playerColor) turnText = '당신 차례 (' + COLOR_KO[act.turn] + ')';
      else turnText = S.aiThinking ? '컴퓨터 생각 중… (' + COLOR_KO[act.turn] + ')' : '컴퓨터 차례 (' + COLOR_KO[act.turn] + ')';
    } else if (S.mode === 'practice') {
      turnText = '흑 차례 (연습 — 흑만 둡니다)';
    } else {
      turnText = COLOR_KO[act.turn] + ' 차례';
    }
    $('turnText').textContent = turnText;
    $('turnDot').className = 'turn-dot ' + dotCls + (S.aiThinking ? ' thinking' : '');
    var badge = $('checkBadge');
    if (st.check && !st.over) {
      badge.textContent = (S.mode === 'practice' ? '백 킹 ' : '') + '체크!';
      badge.classList.remove('hidden');
    } else badge.classList.add('hidden');

    renderPlayers(pos, act, st);
    renderMoves();

    $('btnUndo').disabled = $('btnFirst').disabled = S.idx === 0;
    $('btnRedo').disabled = $('btnLast').disabled = atEnd();
    var showResume = S.mode === 'ai' && !atEnd() && !st.over && act.turn !== S.playerColor;
    $('resumeBar').classList.toggle('hidden', !showResume);
    $('btnHint').classList.toggle('hidden', S.mode !== 'practice');
    applyFacing();
    $('modeLabel').textContent = MODE_KO[S.mode] + (S.mode === 'ai' ? ' · ' + LEVEL_KO[S.level] : '');
  }

  // 마주 보기 (2인 전용): 윗줄 색의 말과 이름표를 180도 회전
  function applyFacing() {
    var on = S.mode === '2p' && S.facing;
    var topColor = S.flipped ? 'w' : 'b';
    boardEl.classList.toggle('face-w', on && topColor === 'w');
    boardEl.classList.toggle('face-b', on && topColor === 'b');
    $('topPlayer').classList.toggle('facing', on);
    var btn = $('btnFace');
    btn.classList.toggle('hidden', S.mode !== '2p');
    btn.classList.toggle('on-state', !!S.facing);
    btn.textContent = '🔃 마주 보기' + (S.facing ? ' ✓' : '');
  }

  function winnerName(c) {
    if (S.mode === 'ai') return c === S.playerColor ? '당신(' + COLOR_KO[c] + ')' : '컴퓨터(' + COLOR_KO[c] + ')';
    return COLOR_KO[c];
  }

  function playerName(c) {
    var dot = c === 'w' ? '⚪ ' : '⚫ ';
    if (S.mode === 'ai') return dot + (c === S.playerColor ? '나 (' + COLOR_KO[c] + ')' : '컴퓨터 ' + LEVEL_KO[S.level] + ' (' + COLOR_KO[c] + ')');
    if (S.mode === 'practice') return dot + COLOR_KO[c] + (c === 'w' ? ' (움직이지 않음)' : ' (연습)');
    return dot + COLOR_KO[c];
  }

  function renderPlayers(pos, act, st) {
    var bottom = S.flipped ? 'b' : 'w', top = Chess.other(bottom);
    // 잡힌 말 계산
    var start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    var count = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    pos.board.forEach(function (p) { if (p && p.toLowerCase() !== 'k') count[Chess.colorOf(p)][p.toLowerCase()]++; });
    function capturedBy(c) { // c 가 잡은 상대 말
      var o = Chess.other(c), s = '';
      ['q', 'r', 'b', 'n', 'p'].forEach(function (t) {
        for (var i = count[o][t]; i < start[t]; i++) s += GLYPH[t] + VS;
      });
      return s;
    }
    [[top, 'topPlayer'], [bottom, 'bottomPlayer']].forEach(function (pair) {
      var el = $(pair[1]);
      el.querySelector('.pname').textContent = playerName(pair[0]);
      el.querySelector('.captured').textContent = capturedBy(pair[0]);
      el.classList.toggle('active', !st.over && act.turn === pair[0]);
    });
  }

  function renderMoves() {
    var list = $('moveList'), html = '<div class="start' + (S.idx === 0 ? ' cur' : '') + '" data-i="0">시작 위치</div>';
    var rows = [];
    for (var i = 1; i < S.history.length; i++) {
      var h = S.history[i], color = Chess.colorOf(h.move.piece), n = h.num;
      var last = rows[rows.length - 1];
      if (color === 'w' || !last || last.n !== n || last.b) rows.push({ n: n, w: color === 'w' ? i : 0, b: color === 'b' ? i : 0 });
      else last.b = i;
    }
    rows.forEach(function (r) {
      html += '<div class="mrow"><span class="num">' + r.n + '.</span>' + cell(r.w) + cell(r.b) + '</div>';
    });
    function cell(i) {
      if (!i) return '<span class="mv empty">…</span>';
      return '<span class="mv' + (i === S.idx ? ' cur' : '') + '" data-i="' + i + '">' + S.history[i].san + '</span>';
    }
    list.innerHTML = html;
    if (list.classList.contains('hidden')) return;
    // 페이지는 움직이지 않고 기보 칸 안에서만 스크롤
    var curEl = list.querySelector('.cur');
    if (curEl) {
      var top = curEl.offsetTop - list.offsetTop;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (top + curEl.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + curEl.offsetHeight - list.clientHeight;
    }
  }

  // ------------------------------------------------------------ 게임 시작
  function newGame(mode, opts) {
    opts = opts || {};
    abortAnim();
    cancelAI();
    S.mode = mode;
    if (opts.level) S.level = opts.level;
    if (opts.color) S.playerColor = opts.color;
    var pos = Chess.fromFEN(Chess.START_FEN);
    if (mode === 'practice') pos.turn = 'b';
    S.history = [{ pos: pos, move: null, san: null, uci: null, key: Chess.positionKey(pos), num: 0 }];
    S.idx = 0;
    resetView();
    render();
    autosave();
    toast(MODE_KO[mode] + (mode === 'ai' ? ' · ' + LEVEL_KO[S.level] : '') + ' 시작!');
    maybeAI();
  }

  function resetView() {
    S.selected = -1; S.targets = []; S.hint = null; S.pop = -1;
    S.flipped = S.mode === 'practice' || (S.mode === 'ai' && S.playerColor === 'b');
    buildBoard();
    hide('menuModal'); hide('overModal');
  }

  // ------------------------------------------------------------ 클릭
  function canHumanMove() {
    if (!S.history.length || S.aiThinking || anim) return false;
    if (statusAt(S.idx).over) return false;
    if (S.mode === 'ai' && activePos().turn !== S.playerColor) return false;
    return true;
  }

  function onSquareClick(e) {
    if (anim) return;
    var s = parseInt(e.currentTarget.dataset.sq, 10);
    var pos = activePos();
    var p = pos.board[s];

    if (S.selected >= 0) {
      var moves = S.targets.filter(function (m) { return m.to === s; });
      if (moves.length) {
        if (moves.length > 1) askPromotion(moves);
        else playMove(moves[0]);
        return;
      }
    }
    if (s === S.selected) { S.selected = -1; S.targets = []; render(); return; }

    if (!canHumanMove()) {
      if (statusAt(S.idx).over) toast('게임이 끝났습니다. 뒤로가기 하거나 새 게임을 시작하세요');
      else if (S.aiThinking) toast('컴퓨터가 생각 중입니다…');
      else if (S.mode === 'ai') toast('컴퓨터 차례입니다. "여기서 이어하기"를 누르세요');
      return;
    }

    if (p && Chess.colorOf(p) === pos.turn) {
      S.selected = s;
      S.targets = Chess.legalMoves(pos).filter(function (m) { return m.from === s; });
      if (!S.targets.length) toast('이 말은 지금 움직일 수 있는 곳이 없습니다');
    } else {
      if (p) {
        if (S.mode === 'practice') toast('연습 모드에서는 흑말만 움직일 수 있어요');
        else if (S.mode === 'ai') toast('당신은 ' + COLOR_KO[S.playerColor] + '입니다');
        else toast(COLOR_KO[pos.turn] + ' 차례입니다');
      }
      S.selected = -1; S.targets = [];
    }
    render();
  }

  function askPromotion(moves) {
    var box = $('promoChoices');
    box.innerHTML = '';
    var names = { q: '퀸', r: '룩', b: '비숍', n: '나이트' };
    moves.forEach(function (m) {
      var b = document.createElement('button');
      var t = m.promo.toLowerCase();
      b.innerHTML = '<span class="piece ' + Chess.colorOf(m.promo) + '">' + glyph(m.promo) + '</span><small>' + names[t] + '</small>';
      b.onclick = function () { hide('promoModal'); playMove(m); };
      box.appendChild(b);
    });
    show('promoModal');
  }

  // 수 두기 (사람/컴퓨터 공통)
  // ------------------------------------------------------------ 이동 애니메이션
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MOVE_MS = 360;
  var anim = null; // 진행 중인 이동 애니메이션

  // 칸 위의 말을 복제해 화면 위에 띄우고, 원래 말은 숨김
  function ghostOf(s, hiddenList) {
    var pe = squares[s].querySelector('.piece');
    var r = squares[s].getBoundingClientRect();
    var g = document.createElement('div');
    g.className = 'ghost';
    g.style.left = r.left + 'px'; g.style.top = r.top + 'px';
    g.style.width = r.width + 'px'; g.style.height = r.height + 'px';
    var c = pe.cloneNode(true);
    c.classList.remove('pop');
    c.style.rotate = getComputedStyle(pe).rotate; // 마주 보기 회전 유지
    g.appendChild(c);
    document.body.appendChild(g);
    pe.style.visibility = 'hidden';
    hiddenList.push(pe);
    return { g: g, c: c, r: r };
  }

  // 말이 출발 칸에서 도착 칸으로 부드럽게 따라감 (들어 올린 채 이동 → 내려놓기)
  function slidePiece(from, to, lifted) {
    var a = ghostOf(from, anim.hidden);
    anim.els.push(a.g);
    a.g.classList.add('moving');
    var rt = squares[to].getBoundingClientRect();
    var dx = rt.left - a.r.left, dy = rt.top - a.r.top;
    var up = ' translateY(-8%) scale(1.25)';
    a.g.animate([
      { transform: 'translate(0px, 0px)' + (lifted ? up : ' scale(1)') },
      { transform: 'translate(' + dx * 0.15 + 'px, ' + dy * 0.15 + 'px)' + up, offset: 0.2 },
      { transform: 'translate(' + dx + 'px, ' + dy + 'px) translateY(-6%) scale(1.18)', offset: 0.82 },
      { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(1)' }
    ], { duration: MOVE_MS, easing: 'ease-in-out', fill: 'forwards' });
  }

  // 잡힌 말이 옆으로 쓰러지며 사라짐
  function knockOver(s, dir) {
    var a = ghostOf(s, anim.hidden);
    a.g.classList.add('falling');
    a.c.style.transformOrigin = (dir > 0 ? '80%' : '20%') + ' 92%';
    a.c.animate([
      { transform: 'rotate(0deg)', opacity: 1 },
      { transform: 'rotate(' + (-8 * dir) + 'deg)', opacity: 1, offset: 0.15 },
      { transform: 'rotate(' + (78 * dir) + 'deg) translateY(4%)', opacity: 1, offset: 0.6 },
      { transform: 'rotate(' + (90 * dir) + 'deg) translateY(10%)', opacity: 0 }
    ], { duration: 700, delay: MOVE_MS * 0.55, easing: 'ease-in', fill: 'forwards' });
    var g = a.g;
    setTimeout(function () { g.remove(); }, MOVE_MS * 0.55 + 720);
  }

  function playMove(m) {
    if (anim) return;
    var lifted = S.selected === m.from;
    S.selected = -1; S.targets = []; S.hint = null;
    if (REDUCED || !squares[m.from] || !Element.prototype.animate) { commitMove(m); return; }
    render();
    anim = { m: m, els: [], hidden: [], timer: null };
    if (m.captured) {
      var capSq = m.flag === 'e' ? m.to + (Chess.isWhite(m.piece) ? 8 : -8) : m.to;
      var dc = (m.to & 7) - (m.from & 7);
      if (S.flipped) dc = -dc;
      knockOver(capSq, dc ? (dc > 0 ? 1 : -1) : (Math.random() < 0.5 ? -1 : 1));
    }
    slidePiece(m.from, m.to, lifted);
    if (m.flag === 'k') slidePiece(m.to + 1, m.to - 1, false);       // 캐슬링: 룩도 함께 이동
    else if (m.flag === 'q') slidePiece(m.to - 2, m.to + 1, false);
    anim.timer = setTimeout(finishAnim, MOVE_MS);
  }

  function clearAnim() {
    var a = anim;
    anim = null;
    clearTimeout(a.timer);
    a.els.forEach(function (e) { e.remove(); });
    a.hidden.forEach(function (p) { p.style.visibility = ''; });
    return a;
  }
  function finishAnim() { if (anim) commitMove(clearAnim().m); }   // 즉시 완료
  function abortAnim() { if (anim) clearAnim(); }                   // 두지 않고 취소

  // 수를 실제로 기록
  function commitMove(m) {
    var base = activePos();
    var san = Chess.toSAN(Chess.clone(base), m);
    var next = Chess.clone(base);
    Chess.makeMove(next, m);
    if (S.mode === 'practice') { next.turn = 'b'; next.ep = -1; }
    S.history = S.history.slice(0, S.idx + 1);
    S.history.push({ pos: next, move: m, san: san, uci: Chess.toUci(m), key: Chess.positionKey(next), num: base.full });
    S.idx++;
    S.selected = -1; S.targets = []; S.hint = null;
    popPiece(m.to);
    render();
    autosave();
    var st = statusAt(S.idx);
    if (st.over) setTimeout(function () { showGameOver(st); }, 500);
    else maybeAI();
  }

  function popPiece(s) {
    S.pop = s;
    clearTimeout(S.popTimer);
    S.popTimer = setTimeout(function () { S.pop = -1; render(); }, 2000);
  }

  // ------------------------------------------------------------ 게임 종료
  function showGameOver(st) {
    var title = $('overTitle'), text = $('overText');
    title.classList.remove('lose');
    $('confetti').innerHTML = '';
    if (st.winner) {
      var lose = S.mode === 'ai' && st.winner !== S.playerColor;
      title.textContent = lose ? '패배…' : '🏆 승리!';
      if (lose) title.classList.add('lose');
      text.textContent = winnerName(st.winner) + (S.mode === 'ai' && st.winner !== S.playerColor ? '가' : '이') + ' 이겼습니다';
      if (!lose) confetti();
    } else {
      title.textContent = '🤝 무승부';
      text.textContent = '비겼습니다';
    }
    $('overReason').textContent = REASON_KO[st.reason] || '';
    show('overModal');
  }

  function confetti() {
    var box = $('confetti'), items = ['🎉', '✨', '🏆', '🎊', '⭐'];
    for (var i = 0; i < 40; i++) {
      var sp = document.createElement('span');
      sp.textContent = items[i % items.length];
      sp.style.left = Math.random() * 100 + 'vw';
      sp.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
      sp.style.animationDelay = Math.random() * 1.2 + 's';
      box.appendChild(sp);
    }
  }

  // ------------------------------------------------------------ 컴퓨터
  var worker = null, pending = null;
  function initWorker() {
    try {
      worker = new Worker('js/ai-worker.js');
      worker.onmessage = function (e) {
        if (pending && pending.id === e.data.id) { var p = pending; pending = null; p.done(e.data.uci); }
      };
      worker.onerror = function (e) {
        if (e && e.preventDefault) e.preventDefault();
        worker = null; // 워커를 못 쓰는 환경(파일로 직접 연 경우 등) → 메인 스레드에서 계산
        if (pending) { var p = pending; pending = null; runLocal(p); }
      };
    } catch (err) { worker = null; }
  }
  function runLocal(req) {
    setTimeout(function () { req.done(ChessAI.chooseMove(req.fen, req.level)); }, 30);
  }

  function cancelAI() {
    S.aiReq++;
    if (S.aiThinking && worker) { worker.terminate(); pending = null; initWorker(); }
    S.aiThinking = false;
  }

  function maybeAI() {
    if (S.mode !== 'ai' || !atEnd()) return;
    var pos = cur().pos;
    if (pos.turn === S.playerColor || statusAt(S.idx).over) return;
    requestAI(S.level, function (uci) {
      var m = uci && Chess.findMove(cur().pos, uci);
      if (m) playMove(m);
    });
  }

  function requestAI(level, cb) {
    var id = ++S.aiReq, started = Date.now();
    S.aiThinking = true;
    render();
    var req = {
      id: id, fen: Chess.toFEN(activePos()), level: level,
      done: function (uci) {
        if (id !== S.aiReq) return;
        var wait = Math.max(0, 500 - (Date.now() - started)); // 너무 빨리 두면 어색하므로 약간 기다림
        setTimeout(function () {
          if (id !== S.aiReq) return;
          S.aiThinking = false;
          cb(uci);
          render();
        }, wait);
      }
    };
    if (worker) { pending = req; worker.postMessage({ id: id, fen: req.fen, level: level }); }
    else runLocal(req);
  }

  // ------------------------------------------------------------ 뒤로/앞으로
  function goTo(i) {
    finishAnim();
    if (i < 0 || i >= S.history.length || i === S.idx) return;
    cancelAI();
    S.idx = i;
    S.selected = -1; S.targets = []; S.hint = null; S.pop = -1;
    render();
    autosave();
  }
  function undo() {
    finishAnim();
    if (S.idx === 0) return;
    var i = S.idx - 1;
    if (S.mode === 'ai') { // 내 차례가 될 때까지 되돌림 (보통 내 수 + 컴퓨터 수 2개)
      while (i > 0 && S.history[i].pos.turn !== S.playerColor) i--;
    }
    goTo(i);
  }
  function redo() {
    finishAnim();
    if (atEnd()) return;
    var i = S.idx + 1;
    if (S.mode === 'ai') {
      while (i < S.history.length - 1 && S.history[i].pos.turn !== S.playerColor) i++;
    }
    goTo(i);
    maybeAI();
  }

  // ------------------------------------------------------------ 힌트 (연습)
  function hint() {
    if (S.aiThinking || statusAt(S.idx).over) return;
    toast('💡 추천 수를 찾는 중…');
    requestAI(3, function (uci) {
      if (!uci) return;
      S.hint = { from: Chess.sqIndex(uci.slice(0, 2)), to: Chess.sqIndex(uci.slice(2, 4)) };
      var m = Chess.findMove(activePos(), uci);
      toast('💡 추천 수: ' + (m ? Chess.toSAN(Chess.clone(activePos()), m) : uci) + ' (파란 칸)', 3500);
    });
  }

  // ------------------------------------------------------------ 저장 / 불러오기
  function makeRecord(name) {
    var last = statusAt(S.history.length - 1);
    return {
      v: 1, id: Date.now(), name: name, date: new Date().toISOString(),
      mode: S.mode, level: S.level, playerColor: S.playerColor,
      startFen: Chess.toFEN(S.history[0].pos),
      moves: S.history.slice(1).map(function (h) { return h.uci; }),
      idx: S.idx,
      result: last.over ? (last.winner ? COLOR_KO[last.winner] + ' 승' : '무승부') : '진행 중'
    };
  }
  function getSaves() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || []; } catch (e) { return []; }
  }
  function setSaves(list) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(list)); return true; }
    catch (e) { toast('저장 공간이 부족합니다'); return false; }
  }
  function autosave() {
    try { localStorage.setItem(AUTO_KEY, JSON.stringify(makeRecord('자동 저장'))); } catch (e) { /* 무시 */ }
  }

  // 저장된 기록을 원래 모드의 규칙으로 재생해 기보를 복원
  function replay(rec) {
    var pos = Chess.fromFEN(rec.startFen);
    var practice = rec.mode === 'practice';
    var hist = [{ pos: pos, move: null, san: null, uci: null, key: Chess.positionKey(pos), num: 0 }];
    for (var i = 0; i < rec.moves.length; i++) {
      var base = pos;
      if (practice && base.turn === 'w') { base = Chess.clone(base); base.turn = 'b'; base.ep = -1; }
      var m = Chess.findMove(base, rec.moves[i]);
      if (!m) break;
      var san = Chess.toSAN(Chess.clone(base), m);
      var next = Chess.clone(base);
      Chess.makeMove(next, m);
      if (practice) { next.turn = 'b'; next.ep = -1; }
      hist.push({ pos: next, move: m, san: san, uci: rec.moves[i], key: Chess.positionKey(next), num: base.full });
      pos = next;
    }
    return hist;
  }

  function loadRecord(rec, mode, opts) {
    abortAnim();
    cancelAI();
    S.mode = mode;
    if (opts.level) S.level = opts.level;
    if (opts.color) S.playerColor = opts.color;
    S.history = replay(rec);
    S.idx = Math.min(typeof opts.idx === 'number' ? opts.idx : S.history.length - 1, S.history.length - 1);
    resetView();
    render();
    autosave();
  }

  var selectedSave = null;
  function openLoad() {
    selectedSave = null;
    renderSaveList();
    hide('loadOptions');
    $('btnLoadOk').disabled = true;
    show('loadModal');
  }
  function renderSaveList() {
    var list = $('saveList'), saves = getSaves();
    list.innerHTML = '';
    if (!saves.length) { list.innerHTML = '<div class="empty-msg">저장된 게임이 없습니다</div>'; return; }
    saves.slice().reverse().forEach(function (rec) {
      var item = document.createElement('div');
      item.className = 'save-item' + (selectedSave && selectedSave.id === rec.id ? ' on' : '');
      var d = new Date(rec.date);
      item.innerHTML = '<div class="info"><b></b><small></small></div><button class="del">삭제</button>';
      item.querySelector('b').textContent = rec.name;
      item.querySelector('small').textContent = MODE_KO[rec.mode] + (rec.mode === 'ai' ? '·' + LEVEL_KO[rec.level] : '') +
        ' · ' + rec.moves.length + '수 · ' + rec.result + ' · ' + d.toLocaleString('ko-KR');
      item.onclick = function () { selectSave(rec); };
      item.querySelector('.del').onclick = function (ev) {
        ev.stopPropagation();
        if (!confirm('"' + rec.name + '" 을(를) 삭제할까요?')) return;
        setSaves(getSaves().filter(function (r) { return r.id !== rec.id; }));
        if (selectedSave && selectedSave.id === rec.id) { selectedSave = null; hide('loadOptions'); $('btnLoadOk').disabled = true; }
        renderSaveList();
      };
      list.appendChild(item);
    });
  }
  function selectSave(rec) {
    selectedSave = rec;
    renderSaveList();
    setSeg('loadModeSeg', 'mode', rec.mode);
    setSeg('loadLevelSeg', 'level', String(rec.level || 2));
    setSeg('loadColorSeg', 'color', rec.playerColor || 'w');
    $('loadAiOptions').classList.toggle('hidden', rec.mode !== 'ai');
    show('loadOptions');
    $('btnLoadOk').disabled = false;
  }

  function downloadRecord(rec) {
    var blob = new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (rec.name || 'chess').replace(/[\\/:*?"<>|]/g, '_') + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function validRecord(r) {
    return r && typeof r.startFen === 'string' && Array.isArray(r.moves) && MODE_KO[r.mode];
  }

  // ------------------------------------------------------------ 세그먼트 버튼
  function setSeg(id, attr, value) {
    Array.prototype.forEach.call($(id).querySelectorAll('button'), function (b) {
      b.classList.toggle('on', b.dataset[attr] === value);
    });
  }
  function segValue(id, attr) {
    var b = $(id).querySelector('button.on');
    return b ? b.dataset[attr] : null;
  }
  function bindSeg(id, attr, onChange) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      setSeg(id, attr, b.dataset[attr]);
      if (onChange) onChange(b.dataset[attr]);
    });
  }

  // ------------------------------------------------------------ 메뉴
  function openMenu() {
    hide('aiOptions');
    Array.prototype.forEach.call(document.querySelectorAll('.mode-btn'), function (b) { b.classList.remove('on'); });
    var auto = null;
    try { auto = JSON.parse(localStorage.getItem(AUTO_KEY)); } catch (e) { auto = null; }
    $('btnContinue').classList.toggle('hidden', !(validRecord(auto) && auto.moves.length && !S.history.length));
    $('btnMenuClose').classList.toggle('hidden', !S.history.length);
    show('menuModal');
  }

  function bind() {
    Array.prototype.forEach.call(document.querySelectorAll('.mode-btn'), function (b) {
      b.addEventListener('click', function () {
        var mode = b.dataset.mode;
        if (mode === 'ai') {
          Array.prototype.forEach.call(document.querySelectorAll('.mode-btn'), function (x) { x.classList.toggle('on', x === b); });
          show('aiOptions');
        } else newGame(mode);
      });
    });
    bindSeg('levelSeg', 'level');
    bindSeg('colorSeg', 'color');
    $('btnStartAI').onclick = function () {
      newGame('ai', { level: parseInt(segValue('levelSeg', 'level'), 10), color: segValue('colorSeg', 'color') });
    };
    $('btnMenuClose').onclick = function () { hide('menuModal'); };
    $('btnMenuLoad').onclick = function () { openLoad(); };
    $('btnContinue').onclick = function () {
      var auto = JSON.parse(localStorage.getItem(AUTO_KEY));
      loadRecord(auto, auto.mode, { level: auto.level, color: auto.playerColor, idx: auto.idx });
      maybeAI();
    };

    $('btnNew').onclick = openMenu;
    $('btnUndo').onclick = undo;
    $('btnRedo').onclick = redo;
    $('btnFirst').onclick = function () { goTo(0); };
    $('btnLast').onclick = function () { goTo(S.history.length - 1); maybeAI(); };
    $('btnResume').onclick = function () {
      S.history = S.history.slice(0, S.idx + 1);
      render(); autosave(); maybeAI();
    };
    $('btnFace').onclick = function () {
      S.facing = !S.facing;
      try { localStorage.setItem('chess.facing', S.facing ? '1' : ''); } catch (e) { /* 무시 */ }
      applyFacing();
      toast(S.facing ? '🔃 윗줄 말을 맞은편에서 보기 좋게 돌렸어요' : '말 방향을 원래대로 돌렸어요');
    };
    $('btnFlip').onclick = function () { if (!S.history.length) return; S.flipped = !S.flipped; buildBoard(); render(); };
    $('btnHint').onclick = hint;
    $('btnMoves').onclick = function () {
      var list = $('moveList'), open = list.classList.toggle('hidden') === false;
      $('btnMoves').textContent = open ? '📜 기보 숨기기' : '📜 기보 보기';
      if (open) renderMoves();
    };
    $('btnRules').onclick = function () { show('rulesModal'); };
    $('btnRulesClose').onclick = function () { hide('rulesModal'); };
    $('moveList').addEventListener('click', function (e) {
      var t = e.target.closest('[data-i]');
      if (t) goTo(parseInt(t.dataset.i, 10));
    });
    document.addEventListener('keydown', function (e) {
      if (e.target.tagName === 'INPUT' || !S.history.length) return;
      if (e.key === 'ArrowLeft') undo();
      else if (e.key === 'ArrowRight') redo();
    });

    // 게임 종료
    $('btnOverReview').onclick = function () { hide('overModal'); toast('◀ ▶ 버튼이나 기보를 눌러 복기하세요'); };
    $('btnOverNew').onclick = function () { hide('overModal'); openMenu(); };
    $('btnOverSave').onclick = function () { hide('overModal'); openSave(); };

    // 저장
    $('btnSave').onclick = openSave;
    $('btnSaveCancel').onclick = function () { hide('saveModal'); };
    $('btnSaveOk').onclick = function () {
      var name = $('saveName').value.trim() || defaultName();
      var list = getSaves(); list.push(makeRecord(name));
      if (setSaves(list)) { hide('saveModal'); toast('💾 "' + name + '" 저장했습니다'); }
    };
    $('btnExport').onclick = function () {
      downloadRecord(makeRecord($('saveName').value.trim() || defaultName()));
    };

    // 불러오기
    $('btnLoad').onclick = openLoad;
    $('btnLoadCancel').onclick = function () { hide('loadModal'); };
    bindSeg('loadModeSeg', 'mode', function (v) { $('loadAiOptions').classList.toggle('hidden', v !== 'ai'); });
    bindSeg('loadLevelSeg', 'level');
    bindSeg('loadColorSeg', 'color');
    $('btnLoadOk').onclick = function () {
      if (!selectedSave) return;
      var mode = segValue('loadModeSeg', 'mode') || selectedSave.mode;
      hide('loadModal');
      loadRecord(selectedSave, mode, {
        level: parseInt(segValue('loadLevelSeg', 'level'), 10),
        color: segValue('loadColorSeg', 'color')
      });
      toast('📂 불러왔습니다 — ◀ ▶ 또는 기보를 눌러 복기할 수 있어요', 3500);
      maybeAI();
    };
    $('importFile').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var rec = JSON.parse(reader.result);
          if (!validRecord(rec)) throw new Error('bad');
          rec.id = Date.now();
          var list = getSaves(); list.push(rec); setSaves(list);
          renderSaveList(); selectSave(rec);
          toast('파일을 가져왔습니다');
        } catch (err) { toast('올바른 체스 저장 파일이 아닙니다'); }
        e.target.value = '';
      };
      reader.readAsText(f);
    });
  }

  function defaultName() {
    var d = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return MODE_KO[S.mode].replace(/^\S+\s/, '') + ' ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function openSave() {
    if (!S.history.length) return;
    $('saveName').value = defaultName();
    show('saveModal');
    $('saveName').select();
  }

  // ------------------------------------------------------------ 시작
  initWorker();
  bind();
  buildBoard();
  // 빈 판에 시작 배치 미리 보여주기
  (function preview() {
    var pos = Chess.fromFEN(Chess.START_FEN);
    for (var s = 0; s < 64; s++) {
      var p = pos.board[s], pe = squares[s].querySelector('.piece');
      pe.textContent = p ? glyph(p) : '';
      pe.className = 'piece' + (p ? ' ' + Chess.colorOf(p) : '');
    }
  })();
  openMenu();

  window.__chessApp = S; // 디버그용
})();
