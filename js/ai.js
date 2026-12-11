/*
 * 컴퓨터 상대 AI — 알파-베타 탐색 + 정지 탐색 + 기물-위치 점수표
 * 난이도: 1 하수, 2 중수, 3 고수, 4 최고수
 */
(function (root) {
  'use strict';
  var Chess = root.Chess || (typeof require !== 'undefined' ? require('./chess.js') : null);

  var VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  var MATE = 100000;

  // 백 기준 점수표 (index 0 = a8). 흑은 상하 반전해서 사용
  var PST = {
    p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
        0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
        -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
        -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
        -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
        0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
        -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
    ke: [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
         -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50]
  };

  // 차례인 쪽 관점의 점수
  function evaluate(pos) {
    var b = pos.board, score = 0, nonPawn = 0, i, p, t;
    for (i = 0; i < 64; i++) {
      p = b[i];
      if (p) { t = p.toLowerCase(); if (t !== 'p' && t !== 'k') nonPawn += VAL[t]; }
    }
    var endgame = nonPawn <= 2600;
    for (i = 0; i < 64; i++) {
      p = b[i];
      if (!p) continue;
      t = p.toLowerCase();
      var tbl = t === 'k' && endgame ? PST.ke : PST[t];
      if (p < 'a') score += VAL[t] + tbl[i];
      else score -= VAL[t] + tbl[(7 - (i >> 3)) * 8 + (i & 7)];
    }
    return pos.turn === 'w' ? score : -score;
  }

  function orderScore(m) {
    var s = 0;
    if (m.captured) s += 10 * VAL[m.captured.toLowerCase()] - VAL[m.piece.toLowerCase()] + 1000;
    if (m.promo) s += VAL[m.promo.toLowerCase()] + 900;
    return s;
  }
  function order(moves) {
    for (var i = 0; i < moves.length; i++) moves[i].os = orderScore(moves[i]);
    moves.sort(function (a, b) { return b.os - a.os; });
    return moves;
  }

  function Searcher(deadline) {
    this.deadline = deadline;
    this.nodes = 0;
    this.aborted = false;
  }
  Searcher.prototype.tick = function () {
    if ((++this.nodes & 1023) === 0 && this.deadline && Date.now() > this.deadline) {
      this.aborted = true;
      throw 'timeout';
    }
  };
  Searcher.prototype.quiesce = function (pos, alpha, beta, qdepth) {
    this.tick();
    var stand = evaluate(pos);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (qdepth <= 0) return alpha;
    var color = pos.turn, opp = Chess.other(color);
    var moves = order(Chess.pseudoMoves(pos, true));
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      if (m.captured === 'K' || m.captured === 'k') return MATE; // 상대가 이미 위법 상태
      var u = Chess.makeMove(pos, m);
      if (Chess.isAttacked(pos.board, pos.kings[color], opp)) { Chess.unmakeMove(pos, m, u); continue; }
      var sc = -this.quiesce(pos, -beta, -alpha, qdepth - 1);
      Chess.unmakeMove(pos, m, u);
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  };
  Searcher.prototype.search = function (pos, depth, alpha, beta, ply, useQ) {
    this.tick();
    if (depth <= 0) return useQ ? this.quiesce(pos, alpha, beta, 6) : evaluate(pos);
    var color = pos.turn, opp = Chess.other(color);
    var check = Chess.inCheck(pos, color);
    if (check) depth++; // 체크 연장
    var moves = order(Chess.pseudoMoves(pos, false));
    var legal = 0;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      if (m.captured === 'K' || m.captured === 'k') continue;
      var u = Chess.makeMove(pos, m);
      if (Chess.isAttacked(pos.board, pos.kings[color], opp)) { Chess.unmakeMove(pos, m, u); continue; }
      legal++;
      var sc = -this.search(pos, depth - 1, -beta, -alpha, ply + 1, useQ);
      Chess.unmakeMove(pos, m, u);
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    if (!legal) return check ? -MATE + ply : 0;
    if (pos.half >= 100) return 0;
    return alpha;
  };

  var LEVELS = {
    1: { name: '하수', depth: 1, q: false, noise: 220, blunder: 0.25 },
    2: { name: '중수', depth: 2, q: true, noise: 40, blunder: 0 },
    3: { name: '고수', depth: 3, q: true, noise: 8, blunder: 0 },
    4: { name: '최고수', depth: 6, q: true, noise: 0, blunder: 0, time: 2500 }
  };

  /** fen 국면에서 둘 수를 UCI 문자열로 반환 */
  function chooseMove(fen, level) {
    var cfg = LEVELS[level] || LEVELS[2];
    var pos = Chess.fromFEN(fen);
    var moves = Chess.legalMoves(pos);
    if (!moves.length) return null;
    if (moves.length === 1) return Chess.toUci(moves[0]);
    if (cfg.blunder && Math.random() < cfg.blunder) {
      return Chess.toUci(moves[Math.floor(Math.random() * moves.length)]);
    }
    order(moves);

    if (!cfg.time) {
      // 고정 깊이 + 무작위 흔들기(사람처럼 다양한 수)
      var s = new Searcher(0), best = null, bestScore = -Infinity;
      for (var i = 0; i < moves.length; i++) {
        var m = moves[i], u = Chess.makeMove(pos, m);
        var sc = -s.search(pos, cfg.depth - 1, -MATE - 1, MATE + 1, 1, cfg.q);
        Chess.unmakeMove(pos, m, u);
        sc += (Math.random() * 2 - 1) * cfg.noise;
        if (sc > bestScore) { bestScore = sc; best = m; }
      }
      return Chess.toUci(best);
    }

    // 최고수: 반복 심화 + 시간 제한
    var deadline = Date.now() + cfg.time;
    var bestMove = moves[0];
    for (var d = 1; d <= cfg.depth; d++) {
      var searcher = new Searcher(deadline);
      var alpha = -MATE - 1, iterBest = null, scores = [];
      try {
        for (var j = 0; j < moves.length; j++) {
          var mv = moves[j], uu = Chess.makeMove(pos, mv);
          var v;
          try { v = -searcher.search(pos, d - 1, -MATE - 1, -alpha, 1, true); }
          finally { Chess.unmakeMove(pos, mv, uu); }
          mv.rs = v;
          if (v > alpha) { alpha = v; iterBest = mv; }
        }
      } catch (e) {
        if (e !== 'timeout') throw e;
        break; // 끝까지 못 본 깊이는 버림
      }
      if (iterBest) bestMove = iterBest;
      // 다음 깊이에서 이번 최선수를 먼저 탐색
      moves.sort(function (a, b) { return (b === bestMove) - (a === bestMove) || (b.rs || 0) - (a.rs || 0); });
      if (alpha >= MATE - 100) break; // 메이트 발견
    }
    return Chess.toUci(bestMove);
  }

  var AI = { chooseMove: chooseMove, evaluate: evaluate, LEVELS: LEVELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  else root.ChessAI = AI;
})(typeof self !== 'undefined' ? self : this);
