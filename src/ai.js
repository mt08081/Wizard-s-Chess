import { Chess } from 'chess.js';

const PIECE_VALUES = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000
};

// Piece-square tables from White's perspective (row 0 = rank 8, row 7 = rank 1)
const PST = {
  p: [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [ 5,  5, 10, 27, 27, 10,  5,  5],
    [ 0,  0,  0, 24, 24,  0,  0,  0],
    [ 5, -5,-10,  0,  0,-10, -5,  5],
    [ 5, 10, 10,-22,-22, 10, 10,  5],
    [ 0,  0,  0,  0,  0,  0,  0,  0]
  ],
  n: [
    [-50,-40,-30,-30,-30,-30,-40,-50],
    [-40,-20,  0,  0,  0,  0,-20,-40],
    [-30,  0, 12, 16, 16, 12,  0,-30],
    [-30,  5, 16, 22, 22, 16,  5,-30],
    [-30,  0, 16, 22, 22, 16,  0,-30],
    [-30,  5, 12, 16, 16, 12,  5,-30],
    [-40,-20,  0,  5,  5,  0,-20,-40],
    [-50,-40,-30,-30,-30,-30,-40,-50]
  ],
  b: [
    [-20,-10,-10,-10,-10,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  8, 12, 12,  8,  0,-10],
    [-10,  6,  6, 14, 14,  6,  6,-10],
    [-10,  0, 12, 14, 14, 12,  0,-10],
    [-10, 10, 10, 10, 10, 10, 10,-10],
    [-10,  6,  0,  0,  0,  0,  6,-10],
    [-20,-10,-10,-10,-10,-10,-10,-20]
  ],
  r: [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [ 6, 12, 12, 12, 12, 12, 12,  6],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [ 0,  0,  0,  6,  6,  0,  0,  0]
  ],
  q: [
    [-20,-10,-10, -5, -5,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  6,  6,  6,  6,  0,-10],
    [ -5,  0,  6,  6,  6,  6,  0, -5],
    [  0,  0,  6,  6,  6,  6,  0, -5],
    [-10,  5,  6,  6,  6,  6,  0,-10],
    [-10,  0,  5,  0,  0,  0,  0,-10],
    [-20,-10,-10, -5, -5,-10,-10,-20]
  ],
  kMid: [
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-20,-30,-30,-40,-40,-30,-30,-20],
    [-10,-20,-20,-20,-20,-20,-20,-10],
    [ 20, 20,  0,  0,  0,  0, 20, 20],
    [ 20, 32, 12,  0,  0, 12, 32, 20]
  ],
  kEnd: [
    [-50,-40,-30,-20,-20,-30,-40,-50],
    [-30,-20,-10,  0,  0,-10,-20,-30],
    [-30,-10, 20, 30, 30, 20,-10,-30],
    [-30,-10, 30, 40, 40, 30,-10,-30],
    [-30,-10, 30, 40, 40, 30,-10,-30],
    [-30,-10, 20, 30, 30, 20,-10,-30],
    [-30,-30,  0,  0,  0,  0,-30,-30],
    [-50,-30,-30,-30,-30,-30,-30,-50]
  ]
};

/**
 * Evaluate board from White's perspective (+ favors White, - favors Black).
 */
export function evaluateBoard(chess) {
  const board = chess.board();
  let whiteMat = 0;
  let blackMat = 0;
  let hasWhiteQueen = false;
  let hasBlackQueen = false;

  // Quick pass for endgame detection
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq || sq.type === 'k') continue;
      const val = PIECE_VALUES[sq.type];
      if (sq.color === 'w') {
        whiteMat += val;
        if (sq.type === 'q') hasWhiteQueen = true;
      } else {
        blackMat += val;
        if (sq.type === 'q') hasBlackQueen = true;
      }
    }
  }

  const isEndgame = (!hasWhiteQueen && !hasBlackQueen) || (whiteMat < 1400 && blackMat < 1400);
  let score = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;

      const tableKey = sq.type === 'k' ? (isEndgame ? 'kEnd' : 'kMid') : sq.type;
      const table = PST[tableKey];
      const row = sq.color === 'w' ? r : 7 - r;
      const totalVal = PIECE_VALUES[sq.type] + table[row][c];

      score += sq.color === 'w' ? totalVal : -totalVal;
    }
  }

  return score;
}

function scoreMoveOrder(move) {
  let s = 0;
  if (move.promotion) {
    s += 800 + (PIECE_VALUES[move.promotion] || 0);
  }
  if (move.captured) {
    // MVV-LVA: prefer capturing high value piece with low value attacker
    s += 1000 + PIECE_VALUES[move.captured] * 10 - PIECE_VALUES[move.piece];
  }
  if (move.flags.includes('k') || move.flags.includes('q')) {
    s += 45;
  }
  if (move.san.includes('+')) {
    s += 60;
  }
  // Slight center control bonus
  const file = move.to.charCodeAt(0) - 97;
  const rank = parseInt(move.to[1], 10) - 1;
  const centerDist = Math.abs(file - 3.5) + Math.abs(rank - 3.5);
  s += Math.max(0, 14 - centerDist * 2);
  return s;
}

function orderMoves(moves) {
  return moves.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));
}

function quiescence(chess, alpha, beta, qDepth, deadline) {
  if (Date.now() > deadline) {
    return (chess.turn() === 'w' ? 1 : -1) * evaluateBoard(chess);
  }
  if (chess.isCheckmate()) return -100000;
  if (chess.isDraw()) return 0;

  const turnSign = chess.turn() === 'w' ? 1 : -1;
  const standPat = turnSign * evaluateBoard(chess);

  if (qDepth <= 0) return standPat;
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  const captures = orderMoves(
    chess.moves({ verbose: true }).filter((m) => Boolean(m.captured || m.promotion))
  );

  for (const move of captures) {
    chess.move(move);
    const score = -quiescence(chess, -beta, -alpha, qDepth - 1, deadline);
    chess.undo();

    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

function negamax(chess, depth, ply, alpha, beta, useQuiescence, deadline) {
  if (chess.isCheckmate()) {
    // Prefer faster mate & prolong defense when getting mated
    return -(100000 - ply);
  }
  if (chess.isDraw()) {
    return 0;
  }
  if (depth <= 0 || Date.now() > deadline) {
    if (useQuiescence && Date.now() <= deadline) {
      return quiescence(chess, alpha, beta, 3, deadline);
    }
    return (chess.turn() === 'w' ? 1 : -1) * evaluateBoard(chess);
  }

  const moves = orderMoves(chess.moves({ verbose: true }));
  let best = -Infinity;

  for (const move of moves) {
    chess.move(move);
    const val = -negamax(chess, depth - 1, ply + 1, -beta, -alpha, useQuiescence, deadline);
    chess.undo();

    if (val > best) best = val;
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }

  return best;
}

/**
 * Compute best AI move asynchronously without freezing the 3D render loop.
 * @param {string} fen
 * @param {'first_year'|'auror'|'grandmaster'} difficulty
 * @param {() => boolean} shouldCancel
 */
export async function getBestMove(fen, difficulty = 'auror', shouldCancel = () => false) {
  const chess = new Chess(fen);
  const legalMoves = orderMoves(chess.moves({ verbose: true }));
  if (legalMoves.length === 0) return null;

  const profiles = {
    first_year: { baseDepth: 1, noise: 85, useQuiescence: false, timeCapMs: 400 },
    auror: { baseDepth: 2, noise: 14, useQuiescence: false, timeCapMs: 700 },
    grandmaster: { baseDepth: 3, noise: 0, useQuiescence: true, timeCapMs: 950 }
  };

  const cfg = profiles[difficulty] || profiles.auror;
  let depth = cfg.baseDepth;
  if (difficulty === 'auror' && legalMoves.length <= 14) depth = 3;
  if (difficulty === 'grandmaster' && legalMoves.length <= 10) depth = 4;

  const deadline = Date.now() + cfg.timeCapMs;
  const scored = [];
  let lastYield = Date.now();

  for (const move of legalMoves) {
    if (shouldCancel()) return null;

    chess.move(move);
    let score = -negamax(chess, depth - 1, 1, -Infinity, Infinity, cfg.useQuiescence, deadline);
    chess.undo();

    if (cfg.noise > 0 && Math.abs(score) < 90000) {
      score += (Math.random() * 2 - 1) * cfg.noise;
    }
    scored.push({ move, score });

    // Yield periodically so fire particles & camera stay 60fps
    if (Date.now() - lastYield > 14) {
      await new Promise((r) => setTimeout(r, 0));
      lastYield = Date.now();
    }
  }

  if (shouldCancel()) return null;

  scored.sort((a, b) => b.score - a.score);

  // For First Year, occasionally pick 2nd best move if close so it feels forgiving
  if (difficulty === 'first_year' && scored.length > 1 && Math.random() < 0.25) {
    if (scored[0].score < 90000 && scored[0].score - scored[1].score < 140) {
      return scored[1].move;
    }
  }

  return scored[0].move;
}
