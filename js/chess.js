/*
 * 체스 규칙 엔진
 * - 보드: 길이 64 배열, index = row * 8 + col, row 0 = 8랭크(흑 진영), row 7 = 1랭크(백 진영)
 * - 기물: FEN 문자 (대문자 = 백, 소문자 = 흑)  P/N/B/R/Q/K
 * - 지원 규칙: 기본 이동, 캐슬링, 앙파상, 프로모션, 체크/체크메이트, 스테일메이트,
 *             50수 규칙, 3회 동형 반복, 기물 부족 무승부
 */
(function (root) {
  'use strict';

  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  // 캐슬링 권리 비트
  var WK = 1, WQ = 2, BK = 4, BQ = 8;

  var KNIGHT_STEPS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  var KING_STEPS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  var DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  var ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  function isWhite(p) { return p < 'a'; }           // 'A'~'Z' < 'a'
  function colorOf(p) { return p ? (isWhite(p) ? 'w' : 'b') : null; }
  function typeOf(p) { return p ? p.toLowerCase() : null; }
  function other(c) { return c === 'w' ? 'b' : 'w'; }
  function onBoard(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }

  function sqName(s) { return 'abcdefgh'[s & 7] + (8 - (s >> 3)); }
  function sqIndex(name) { return (8 - parseInt(name[1], 10)) * 8 + 'abcdefgh'.indexOf(name[0]); }

  // ---------------------------------------------------------------- FEN
  function fromFEN(fen) {
    var parts = fen.trim().split(/\s+/);
    var board = new Array(64).fill(null);
    var rows = parts[0].split('/');
    for (var r = 0; r < 8; r++) {
      var c = 0;
      for (var i = 0; i < rows[r].length; i++) {
        var ch = rows[r][i];
        if (ch >= '1' && ch <= '8') c += parseInt(ch, 10);
        else { board[r * 8 + c] = ch; c++; }
      }
    }
    var castle = 0, cs = parts[2] || '-';
    if (cs.indexOf('K') >= 0) castle |= WK;
    if (cs.indexOf('Q') >= 0) castle |= WQ;
    if (cs.indexOf('k') >= 0) castle |= BK;
    if (cs.indexOf('q') >= 0) castle |= BQ;
    var pos = {
      board: board,
      turn: parts[1] || 'w',
      castle: castle,
      ep: parts[3] && parts[3] !== '-' ? sqIndex(parts[3]) : -1,
      half: parseInt(parts[4] || '0', 10),
      full: parseInt(parts[5] || '1', 10),
      kings: { w: board.indexOf('K'), b: board.indexOf('k') }
    };
    return pos;
  }

  function toFEN(pos) {
    var s = '';
    for (var r = 0; r < 8; r++) {
      var empty = 0;
      for (var c = 0; c < 8; c++) {
        var p = pos.board[r * 8 + c];
        if (!p) empty++;
        else { if (empty) { s += empty; empty = 0; } s += p; }
      }
      if (empty) s += empty;
      if (r < 7) s += '/';
    }
    var cs = (pos.castle & WK ? 'K' : '') + (pos.castle & WQ ? 'Q' : '') +
             (pos.castle & BK ? 'k' : '') + (pos.castle & BQ ? 'q' : '');
    return s + ' ' + pos.turn + ' ' + (cs || '-') + ' ' +
      (pos.ep >= 0 ? sqName(pos.ep) : '-') + ' ' + pos.half + ' ' + pos.full;
  }

  function clone(pos) {
    return {
      board: pos.board.slice(), turn: pos.turn, castle: pos.castle, ep: pos.ep,
      half: pos.half, full: pos.full, kings: { w: pos.kings.w, b: pos.kings.b }
    };
  }

  // 반복 판정용 키 (기물 배치 + 차례 + 캐슬링 + 앙파상)
  function positionKey(pos) {
    var s = '';
    for (var i = 0; i < 64; i++) s += pos.board[i] || '.';
    return s + pos.turn + pos.castle + ':' + pos.ep;
  }

  // ---------------------------------------------------------------- 공격 판정
  // 칸 s 가 color(by) 진영에게 공격받는가?
  function isAttacked(board, s, by) {
    var r = s >> 3, c = s & 7, i, rr, cc, p;
    var white = by === 'w';
    // 폰: 백 폰은 위(row 감소)로 공격하므로 공격하는 백 폰은 r+1 줄에 있다
    var pr = white ? r + 1 : r - 1;
    var pawn = white ? 'P' : 'p';
    if (pr >= 0 && pr < 8) {
      if (c > 0 && board[pr * 8 + c - 1] === pawn) return true;
      if (c < 7 && board[pr * 8 + c + 1] === pawn) return true;
    }
    var knight = white ? 'N' : 'n';
    for (i = 0; i < 8; i++) {
      rr = r + KNIGHT_STEPS[i][0]; cc = c + KNIGHT_STEPS[i][1];
      if (onBoard(rr, cc) && board[rr * 8 + cc] === knight) return true;
    }
    var king = white ? 'K' : 'k';
    for (i = 0; i < 8; i++) {
      rr = r + KING_STEPS[i][0]; cc = c + KING_STEPS[i][1];
      if (onBoard(rr, cc) && board[rr * 8 + cc] === king) return true;
    }
    var bishop = white ? 'B' : 'b', rook = white ? 'R' : 'r', queen = white ? 'Q' : 'q';
    for (i = 0; i < 4; i++) {
      rr = r + DIAG[i][0]; cc = c + DIAG[i][1];
      while (onBoard(rr, cc)) {
        p = board[rr * 8 + cc];
        if (p) { if (p === bishop || p === queen) return true; break; }
        rr += DIAG[i][0]; cc += DIAG[i][1];
      }
      rr = r + ORTH[i][0]; cc = c + ORTH[i][1];
      while (onBoard(rr, cc)) {
        p = board[rr * 8 + cc];
        if (p) { if (p === rook || p === queen) return true; break; }
        rr += ORTH[i][0]; cc += ORTH[i][1];
      }
    }
    return false;
  }

  function inCheck(pos, color) {
    color = color || pos.turn;
    var k = pos.kings[color];
    return k >= 0 && isAttacked(pos.board, k, other(color));
  }

  // ---------------------------------------------------------------- 수 생성
  function mk(from, to, piece, captured, flag, promo) {
    return { from: from, to: to, piece: piece, captured: captured || null, flag: flag || 'n', promo: promo || null };
  }

  // 의사 합법수 (자기 킹이 체크에 노출되는지는 아직 검사하지 않음)
  function pseudoMoves(pos, capturesOnly) {
    var b = pos.board, moves = [], color = pos.turn, white = color === 'w';
    for (var s = 0; s < 64; s++) {
      var p = b[s];
      if (!p || isWhite(p) !== white) continue;
      var t = p.toLowerCase(), r = s >> 3, c = s & 7, rr, cc, to, q, i;

      if (t === 'p') {
        // 폰: 앞으로 1칸(빈칸), 처음 위치에서 2칸(경로가 모두 빈칸), 대각선 1칸 잡기, 앙파상
        var dir = white ? -1 : 1, startRow = white ? 6 : 1, promoRow = white ? 0 : 7;
        var promos = white ? ['Q', 'R', 'B', 'N'] : ['q', 'r', 'b', 'n'];
        rr = r + dir;
        if (rr >= 0 && rr < 8) {
          to = rr * 8 + c;
          if (!b[to]) {
            if (rr === promoRow) {
              for (i = 0; i < 4; i++) if (!capturesOnly || i === 0) moves.push(mk(s, to, p, null, 'n', promos[i]));
            } else if (!capturesOnly) {
              moves.push(mk(s, to, p));
              if (r === startRow && !b[to + dir * 8]) moves.push(mk(s, to + dir * 8, p, null, 'd'));
            }
          }
          for (var dc = -1; dc <= 1; dc += 2) {
            cc = c + dc;
            if (cc < 0 || cc > 7) continue;
            to = rr * 8 + cc;
            q = b[to];
            if (q && isWhite(q) !== white) {
              if (rr === promoRow) for (i = 0; i < 4; i++) moves.push(mk(s, to, p, q, 'n', promos[i]));
              else moves.push(mk(s, to, p, q));
            } else if (!q && to === pos.ep) {
              moves.push(mk(s, to, p, white ? 'p' : 'P', 'e'));
            }
          }
        }
      } else if (t === 'n' || t === 'k') {
        // 나이트: L자(2칸+1칸) 점프 / 킹: 모든 방향 1칸
        var steps = t === 'n' ? KNIGHT_STEPS : KING_STEPS;
        for (i = 0; i < 8; i++) {
          rr = r + steps[i][0]; cc = c + steps[i][1];
          if (!onBoard(rr, cc)) continue;
          to = rr * 8 + cc; q = b[to];
          if (!q) { if (!capturesOnly) moves.push(mk(s, to, p)); }
          else if (isWhite(q) !== white) moves.push(mk(s, to, p, q));
        }
        if (t === 'k' && !capturesOnly) addCastling(pos, s, moves);
      } else {
        // 비숍: 대각선 / 룩: 직선 / 퀸: 둘 다 — 다른 기물을 뛰어넘을 수 없음
        var dirs = t === 'b' ? DIAG : t === 'r' ? ORTH : DIAG.concat(ORTH);
        for (i = 0; i < dirs.length; i++) {
          rr = r + dirs[i][0]; cc = c + dirs[i][1];
          while (onBoard(rr, cc)) {
            to = rr * 8 + cc; q = b[to];
            if (!q) { if (!capturesOnly) moves.push(mk(s, to, p)); }
            else { if (isWhite(q) !== white) moves.push(mk(s, to, p, q)); break; }
            rr += dirs[i][0]; cc += dirs[i][1];
          }
        }
      }
    }
    return moves;
  }

  // 캐슬링: 킹과 룩이 한 번도 움직이지 않았고, 사이가 비어 있고,
  //         킹이 체크 상태가 아니며, 지나가는 칸/도착 칸이 공격받지 않아야 함
  function addCastling(pos, s, moves) {
    var b = pos.board, white = pos.turn === 'w', opp = white ? 'b' : 'w';
    var home = white ? 60 : 4;
    if (s !== home) return;
    var kBit = white ? WK : BK, qBit = white ? WQ : BQ, rook = white ? 'R' : 'r', king = b[s];
    if (!(pos.castle & (kBit | qBit))) return;
    if (isAttacked(b, s, opp)) return;
    if ((pos.castle & kBit) && !b[s + 1] && !b[s + 2] && b[s + 3] === rook &&
        !isAttacked(b, s + 1, opp) && !isAttacked(b, s + 2, opp)) {
      moves.push(mk(s, s + 2, king, null, 'k'));
    }
    if ((pos.castle & qBit) && !b[s - 1] && !b[s - 2] && !b[s - 3] && b[s - 4] === rook &&
        !isAttacked(b, s - 1, opp) && !isAttacked(b, s - 2, opp)) {
      moves.push(mk(s, s - 2, king, null, 'q'));
    }
  }

  var CASTLE_MASK = {};
  CASTLE_MASK[63] = ~WK; CASTLE_MASK[56] = ~WQ; CASTLE_MASK[7] = ~BK; CASTLE_MASK[0] = ~BQ;

  // 판 위에서 직접 수를 둔다(되돌리기 정보 반환)
  function makeMove(pos, m) {
    var b = pos.board;
    var undo = { castle: pos.castle, ep: pos.ep, half: pos.half, full: pos.full };
    var white = isWhite(m.piece);
    b[m.from] = null;
    b[m.to] = m.promo || m.piece;
    if (m.flag === 'e') b[m.to + (white ? 8 : -8)] = null;
    else if (m.flag === 'k') { b[m.to - 1] = b[m.to + 1]; b[m.to + 1] = null; }
    else if (m.flag === 'q') { b[m.to + 1] = b[m.to - 2]; b[m.to - 2] = null; }

    if (m.piece === 'K') { pos.kings.w = m.to; pos.castle &= ~(WK | WQ); }
    else if (m.piece === 'k') { pos.kings.b = m.to; pos.castle &= ~(BK | BQ); }
    if (CASTLE_MASK[m.from] !== undefined) pos.castle &= CASTLE_MASK[m.from];
    if (CASTLE_MASK[m.to] !== undefined) pos.castle &= CASTLE_MASK[m.to];

    pos.ep = m.flag === 'd' ? (m.from + m.to) >> 1 : -1;
    pos.half = (m.piece === 'P' || m.piece === 'p' || m.captured) ? 0 : pos.half + 1;
    if (!white) pos.full++;
    pos.turn = white ? 'b' : 'w';
    return undo;
  }

  function unmakeMove(pos, m, undo) {
    var b = pos.board, white = isWhite(m.piece);
    b[m.from] = m.piece;
    b[m.to] = null;
    if (m.flag === 'e') b[m.to + (white ? 8 : -8)] = m.captured;
    else {
      b[m.to] = m.captured;
      if (m.flag === 'k') { b[m.to + 1] = b[m.to - 1]; b[m.to - 1] = null; }
      else if (m.flag === 'q') { b[m.to - 2] = b[m.to + 1]; b[m.to + 1] = null; }
    }
    if (m.piece === 'K') pos.kings.w = m.from;
    else if (m.piece === 'k') pos.kings.b = m.from;
    pos.castle = undo.castle; pos.ep = undo.ep; pos.half = undo.half; pos.full = undo.full;
    pos.turn = white ? 'w' : 'b';
  }

  // 합법수: 두고 난 뒤 자기 킹이 공격받지 않는 수
  function legalMoves(pos) {
    var color = pos.turn, opp = other(color), res = [];
    var moves = pseudoMoves(pos, false);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      if (m.captured === 'K' || m.captured === 'k') continue; // 킹은 잡을 수 없음
      var u = makeMove(pos, m);
      if (!isAttacked(pos.board, pos.kings[color], opp)) res.push(m);
      unmakeMove(pos, m, u);
    }
    return res;
  }

  // ---------------------------------------------------------------- 표기
  function toUci(m) { return sqName(m.from) + sqName(m.to) + (m.promo ? m.promo.toLowerCase() : ''); }

  function findMove(pos, uci) {
    var list = legalMoves(pos);
    for (var i = 0; i < list.length; i++) if (toUci(list[i]) === uci) return list[i];
    // 프로모션 문자 생략 시 퀸
    if (uci.length === 4) for (i = 0; i < list.length; i++) if (toUci(list[i]) === uci + 'q') return list[i];
    return null;
  }

  // 표준 대수 기보(SAN) 만들기 — 수를 두기 전의 pos 를 넘긴다
  function toSAN(pos, m) {
    var s;
    if (m.flag === 'k') s = 'O-O';
    else if (m.flag === 'q') s = 'O-O-O';
    else {
      var t = m.piece.toUpperCase();
      var capture = !!m.captured;
      if (t === 'P') {
        s = (capture ? sqName(m.from)[0] + 'x' : '') + sqName(m.to);
        if (m.promo) s += '=' + m.promo.toUpperCase();
      } else {
        var amb = legalMoves(pos).filter(function (o) {
          return o.piece === m.piece && o.to === m.to && o.from !== m.from;
        });
        var dis = '';
        if (amb.length) {
          var sameFile = amb.some(function (o) { return (o.from & 7) === (m.from & 7); });
          var sameRank = amb.some(function (o) { return (o.from >> 3) === (m.from >> 3); });
          if (!sameFile) dis = sqName(m.from)[0];
          else if (!sameRank) dis = sqName(m.from)[1];
          else dis = sqName(m.from);
        }
        s = t + dis + (capture ? 'x' : '') + sqName(m.to);
      }
    }
    var u = makeMove(pos, m);
    if (inCheck(pos)) s += legalMoves(pos).length ? '+' : '#';
    unmakeMove(pos, m, u);
    return s;
  }

  // ---------------------------------------------------------------- 무승부 / 종료
  function insufficientMaterial(pos) {
    var minors = [], i, p;
    for (i = 0; i < 64; i++) {
      p = pos.board[i];
      if (!p || p === 'K' || p === 'k') continue;
      var t = p.toLowerCase();
      if (t === 'p' || t === 'r' || t === 'q') return false;
      minors.push({ t: t, sq: i, c: colorOf(p) });
    }
    if (minors.length === 0) return true;                 // 킹 vs 킹
    if (minors.length === 1) return true;                 // 킹+비숍/나이트 vs 킹
    if (minors.every(function (m) { return m.t === 'b'; })) {
      var shade = function (s) { return ((s >> 3) + (s & 7)) & 1; };
      var first = shade(minors[0].sq);
      return minors.every(function (m) { return shade(m.sq) === first; }); // 같은 색 칸 비숍만
    }
    return false;
  }

  /**
   * 현재 국면의 상태.
   * repetitions: 같은 국면이 지금까지 나온 횟수(현재 포함)
   */
  function gameStatus(pos, repetitions) {
    var moves = legalMoves(pos);
    var check = inCheck(pos);
    if (!moves.length) {
      if (check) return { over: true, winner: other(pos.turn), reason: 'checkmate', check: true };
      return { over: true, winner: null, reason: 'stalemate', check: false };
    }
    if (insufficientMaterial(pos)) return { over: true, winner: null, reason: 'material', check: check };
    if (pos.half >= 100) return { over: true, winner: null, reason: 'fifty', check: check };
    if (repetitions >= 3) return { over: true, winner: null, reason: 'repetition', check: check };
    return { over: false, winner: null, reason: null, check: check };
  }

  var Chess = {
    START_FEN: START_FEN,
    fromFEN: fromFEN, toFEN: toFEN, clone: clone, positionKey: positionKey,
    isAttacked: isAttacked, inCheck: inCheck,
    pseudoMoves: pseudoMoves, legalMoves: legalMoves,
    makeMove: makeMove, unmakeMove: unmakeMove,
    toUci: toUci, findMove: findMove, toSAN: toSAN,
    gameStatus: gameStatus, insufficientMaterial: insufficientMaterial,
    sqName: sqName, sqIndex: sqIndex, colorOf: colorOf, typeOf: typeOf, other: other, isWhite: isWhite
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Chess;
  else root.Chess = Chess;
})(typeof self !== 'undefined' ? self : this);
