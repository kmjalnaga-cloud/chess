// 컴퓨터가 생각하는 동안 화면이 멈추지 않도록 별도 스레드에서 계산
importScripts('chess.js', 'ai.js');
self.onmessage = function (e) {
  var d = e.data;
  var uci = self.ChessAI.chooseMove(d.fen, d.level);
  self.postMessage({ id: d.id, uci: uci });
};
