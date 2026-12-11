// 수 생성 검증: 알려진 perft 값과 비교합니다.   실행: node tests/perft.js
const Chess = require('../js/chess.js');

function perft(pos, depth) {
  if (depth === 0) return 1;
  const moves = Chess.legalMoves(pos);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) {
    const u = Chess.makeMove(pos, m);
    n += perft(pos, depth - 1);
    Chess.unmakeMove(pos, m, u);
  }
  return n;
}

const cases = [
  ['시작 위치', Chess.START_FEN, [20, 400, 8902, 197281]],
  ['Kiwipete (캐슬링/앙파상/프로모션)', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['포지션 3 (앙파상 핀)', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['포지션 4 (프로모션)', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['포지션 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];

let ok = true;
for (const [name, fen, expected] of cases) {
  const pos = Chess.fromFEN(fen);
  expected.forEach((exp, i) => {
    const got = perft(pos, i + 1);
    const pass = got === exp;
    if (!pass) ok = false;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  depth ${i + 1}: ${got} (기대값 ${exp})`);
  });
  if (Chess.toFEN(pos) !== Chess.toFEN(Chess.fromFEN(fen))) { ok = false; console.log('FAIL  make/unmake 후 국면이 달라짐: ' + name); }
}

// 몇 가지 규칙 확인
function check(label, cond) { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) ok = false; }
let p = Chess.fromFEN('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
check('바보의 메이트 → 흑 승', Chess.gameStatus(p, 1).reason === 'checkmate' && Chess.gameStatus(p, 1).winner === 'b');
p = Chess.fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
check('스테일메이트 → 무승부', Chess.gameStatus(p, 1).reason === 'stalemate');
p = Chess.fromFEN('8/8/8/8/8/5k2/8/4K1B1 w - - 0 1');
check('킹+비숍 vs 킹 → 기물 부족', Chess.gameStatus(p, 1).reason === 'material');
p = Chess.fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
check('SAN 캐슬링', Chess.toSAN(p, Chess.findMove(p, 'e1g1')) === 'O-O' && Chess.toSAN(p, Chess.findMove(p, 'e1c1')) === 'O-O-O');
p = Chess.fromFEN('4k3/8/8/8/8/8/4K3/R6R w - - 0 1');
check('SAN 모호성 해소 (두 룩이 d1 가능 → Rad1)', Chess.toSAN(p, Chess.findMove(p, 'a1d1')) === 'Rad1');
p = Chess.fromFEN('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
check('앙파상 가능', !!Chess.findMove(p, 'e5d6'));

console.log(ok ? '\n모든 테스트 통과' : '\n실패한 테스트가 있습니다');
process.exit(ok ? 0 : 1);
