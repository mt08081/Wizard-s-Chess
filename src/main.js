import * as THREE from 'three';
import { Chess } from 'chess.js';
import { SceneManager } from './scene.js';
import { ChessBoard, FILES, squareToCoords } from './board.js';
import { createPieceMesh, setPieceHighlight, updatePieceBadges } from './pieces.js';
import { CombatEffectsManager } from './combatEffects.js';
import { AudioEngine } from './audio.js';
import { getBestMove } from './ai.js';
import { prewarmTextures } from './textures.js';

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PIECE_ORDER = { q: 0, r: 1, b: 2, n: 3, p: 4 };
const PIECE_NAMES = {
  k: 'King',
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
  p: 'Pawn'
};
const UNICODE_PIECES = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
};

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

class WizardsChessGame {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.sceneManager = null;
    this.board = null;
    this.combatEffects = null;
    this.audio = new AudioEngine();

    this.chess = new Chess();
    this.pieceMap = new Map(); // square -> THREE.Group

    // Game settings & state
    this.mode = 'ai'; // 'ai' | 'local'
    this.difficulty = 'auror'; // 'first_year' | 'auror' | 'grandmaster'
    this.playerColor = 'w';
    this.autoRotateLocal = true;
    this.quality = 'high'; // 'high' | 'performance'
    this.currentPreset = '1';

    this.forceBadges = false;
    this.currentBadgeOpacity = 0;

    this.isMenuOpen = true;
    this.isAnimating = false;
    this.isAIThinking = false;
    this.isPromotionOpen = false;
    this.sessionToken = 0;

    this.selectedSquare = null;
    this.legalMoves = [];
    this.hoveredSquare = null;
    this.pendingPromoResolver = null;

    // Raycasting
    this.raycaster = new THREE.Raycaster();
    this.pointerNDC = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };

    this.clock = new THREE.Clock();
    this._animate = this._animate.bind(this);
  }

  _setLoadingProgress(pct, message) {
    const fill = document.getElementById('loading-bar-fill');
    const status = document.getElementById('loading-status');
    const pctEl = document.getElementById('loading-pct');
    if (fill) fill.style.width = `${pct}%`;
    if (status && message) status.textContent = message;
    if (pctEl) pctEl.textContent = `${pct}%`;
  }

  _updateTabSlider(container) {
    if (!container) return;
    const slider = container.querySelector('.tab-slider');
    const active = container.querySelector('.tab-btn.active');
    if (!slider || !active) return;
    slider.style.width = `${active.offsetWidth}px`;
    slider.style.transform = `translateX(${active.offsetLeft}px)`;
  }

  async init() {
    const introStart = performance.now();

    this._setLoadingProgress(16, 'Carving Alabaster & Obsidian Stone...');
    await nextFrame();
    prewarmTextures();

    this._setLoadingProgress(45, 'Constructing the Subterranean Chamber...');
    await nextFrame();
    this.sceneManager = new SceneManager(this.container);
    this.sceneManager.setMenuIdleOrbit(true);

    this._setLoadingProgress(74, 'Inscribing the Runic Chessboard...');
    await nextFrame();
    this.board = new ChessBoard();
    this.combatEffects = new CombatEffectsManager();
    this.sceneManager.scene.add(this.board.group);
    this.sceneManager.scene.add(this.combatEffects.group);

    this._setLoadingProgress(92, 'Sculpting the Enchanted Armies...');
    await nextFrame();
    this._bindDOM();
    this._bindInput();
    this.syncBoardFromChess();
    this.sceneManager.requestShadowUpdate();

    this._setLoadingProgress(100, 'Awakening the Enchantment...');
    requestAnimationFrame(this._animate);
    await nextFrame();
    await nextFrame();

    // Ensure sliding tab indicators sit cleanly over active tabs
    this._updateTabSlider(this.el.modeSelector);
    this._updateTabSlider(this.el.qualitySelector);

    // Let the pure-black motion-graphics intro play cleanly (skippable on click/key after 100%)
    const minDuration = 2350;
    const remaining = Math.max(0, minDuration - (performance.now() - introStart));
    if (remaining > 0) {
      await new Promise((resolve) => {
        const timer = setTimeout(cleanup, remaining);
        const skip = () => {
          clearTimeout(timer);
          cleanup();
        };
        function cleanup() {
          window.removeEventListener('pointerdown', skip);
          window.removeEventListener('keydown', skip);
          resolve();
        }
        window.addEventListener('pointerdown', skip, { once: true });
        window.addEventListener('keydown', skip, { once: true });
      });
    }

    const loadingScreen = document.getElementById('loading-screen');
    if (loadingScreen) {
      loadingScreen.classList.add('fade-out');
      setTimeout(() => loadingScreen.remove(), 1000);
    }
  }

  _bindDOM() {
    this.el = {
      impactFlash: document.getElementById('impact-flash'),
      hoverReadout: document.getElementById('hover-readout'),
      topHud: document.getElementById('top-hud'),
      turnDot: document.getElementById('turn-dot'),
      turnLabel: document.getElementById('turn-label'),
      statusBadge: document.getElementById('status-badge'),
      camBtns: document.querySelectorAll('.cam-btn'),
      btnBadges: document.getElementById('btn-badges'),
      btnQuality: document.getElementById('btn-quality'),
      qualityLabel: document.getElementById('quality-label'),
      btnUndo: document.getElementById('btn-undo'),
      btnHistory: document.getElementById('btn-history'),
      btnMute: document.getElementById('btn-mute'),
      iconSoundOn: document.getElementById('icon-sound-on'),
      iconSoundOff: document.getElementById('icon-sound-off'),
      btnMenu: document.getElementById('btn-menu'),

      graveyardWhite: document.getElementById('graveyard-white'),
      graveyardBlack: document.getElementById('graveyard-black'),
      graveyardWhiteIcons: document.getElementById('graveyard-white-icons'),
      graveyardBlackIcons: document.getElementById('graveyard-black-icons'),
      advWhite: document.getElementById('adv-white'),
      advBlack: document.getElementById('adv-black'),

      historyDrawer: document.getElementById('history-drawer'),
      historyList: document.getElementById('history-list'),
      btnCloseHistory: document.getElementById('btn-close-history'),

      mainMenu: document.getElementById('main-menu'),
      modeSelector: document.getElementById('mode-selector'),
      qualitySelector: document.getElementById('quality-selector'),
      modeBtns: document.querySelectorAll('#mode-selector .tab-btn'),
      diffBtns: document.querySelectorAll('#difficulty-selector .tier-card'),
      sideBtns: document.querySelectorAll('#side-selector .allegiance-card'),
      qualityBtns: document.querySelectorAll('#quality-selector .tab-btn'),
      aiOptions: document.getElementById('ai-options'),
      localOptions: document.getElementById('local-options'),
      optAutorotate: document.getElementById('opt-autorotate'),
      btnStart: document.getElementById('btn-start'),

      promoModal: document.getElementById('promotion-modal'),
      promoChoices: document.querySelectorAll('.promo-choice'),

      gameOverOverlay: document.getElementById('gameover-overlay'),
      gameOverTitle: document.getElementById('gameover-title'),
      gameOverSubtitle: document.getElementById('gameover-subtitle'),
      btnPlayAgain: document.getElementById('btn-play-again'),
      btnGameOverMenu: document.getElementById('btn-gameover-menu')
    };

    // Main Menu selectors
    this.el.modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        this.el.modeBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this._updateTabSlider(this.el.modeSelector);
        this.mode = btn.dataset.mode;
        this.el.aiOptions.classList.toggle('hidden', this.mode !== 'ai');
        this.el.localOptions.classList.toggle('hidden', this.mode !== 'local');
      });
    });

    this.el.diffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        this.el.diffBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.difficulty = btn.dataset.diff;
      });
    });

    this.el.sideBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        this.el.sideBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.playerColor = btn.dataset.side;
      });
    });

    this.el.qualityBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        this._applyQuality(btn.dataset.quality);
      });
    });

    window.addEventListener('resize', () => {
      this._updateTabSlider(this.el.modeSelector);
      this._updateTabSlider(this.el.qualitySelector);
    });

    this.el.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playSelect();
      this.autoRotateLocal = this.el.optAutorotate.checked;
      this.startNewGame();
    });

    // Top HUD Controls
    this.el.camBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        this.setCameraPreset(btn.dataset.cam);
      });
    });

    this.el.btnBadges.addEventListener('click', () => {
      this.audio.playUiClick();
      this.forceBadges = !this.forceBadges;
      this.el.btnBadges.classList.toggle('active', this.forceBadges);
    });

    this.el.btnQuality.addEventListener('click', () => {
      this.audio.playUiClick();
      this._applyQuality(this.quality === 'high' ? 'performance' : 'high');
    });

    this.el.btnUndo.addEventListener('click', () => this.handleUndo());
    this.el.btnHistory.addEventListener('click', () => {
      this.el.historyDrawer.classList.toggle('hidden');
    });
    this.el.btnCloseHistory.addEventListener('click', () => {
      this.el.historyDrawer.classList.add('hidden');
    });

    this.el.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      const muted = this.audio.toggleMute();
      this.el.iconSoundOn.classList.toggle('hidden', muted);
      this.el.iconSoundOff.classList.toggle('hidden', !muted);
    });

    this.el.btnMenu.addEventListener('click', () => {
      this.openMainMenu();
    });

    // Promotion modal choices
    this.el.promoChoices.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.pendingPromoResolver) {
          const resolve = this.pendingPromoResolver;
          this.pendingPromoResolver = null;
          this.isPromotionOpen = false;
          this.el.promoModal.classList.add('hidden');
          resolve(btn.dataset.piece);
        }
      });
    });

    // Game Over actions
    this.el.btnPlayAgain.addEventListener('click', () => {
      this.audio.playSelect();
      this.startNewGame();
    });

    this.el.btnGameOverMenu.addEventListener('click', () => {
      this.openMainMenu();
    });
  }

  _applyQuality(mode) {
    this.quality = mode === 'performance' ? 'performance' : 'high';
    this.sceneManager.setQuality(this.quality);
    this.el.qualityLabel.textContent = this.quality === 'high' ? 'High' : 'Perf';
    this.el.btnQuality.classList.toggle('active', this.quality === 'performance');
    this.el.qualityBtns.forEach((b) => {
      b.classList.toggle('active', b.dataset.quality === this.quality);
    });
    this._updateTabSlider(this.el.qualitySelector);
  }

  _bindInput() {
    const dom = this.sceneManager.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener('pointermove', (e) => {
      this._updatePointerNDC(e);
      this._handleHover();
    });

    dom.addEventListener('pointerup', (e) => {
      if (e.button !== 0) return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return;

      this._updatePointerNDC(e);
      this._handleBoardClick();
    });

    window.addEventListener('keydown', (e) => {
      if (this.isMenuOpen) return;
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        this.setCameraPreset(e.key);
      } else if (e.key === 'b' || e.key === 'B') {
        this.el.btnBadges.click();
      } else if (e.key === 'm' || e.key === 'M') {
        this.el.btnMute.click();
      } else if (e.key === 'h' || e.key === 'H') {
        this.el.historyDrawer.classList.toggle('hidden');
      } else if (e.key === 'Escape') {
        this.clearSelection();
        this.el.historyDrawer.classList.add('hidden');
      }
    });
  }

  _updatePointerNDC(e) {
    const rect = this.sceneManager.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _isHumanTurn() {
    if (this.chess.isGameOver()) return false;
    if (this.mode === 'local') return true;
    return this.chess.turn() === this.playerColor;
  }

  _getSquareFromRaycast() {
    this.raycaster.setFromCamera(this.pointerNDC, this.sceneManager.camera);
    const targets = [...this.board.tileMeshes, ...this.pieceMap.values()];
    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return null;

    const hit = hits[0];
    const instSquare = this.board.getSquareFromHit(hit);
    if (instSquare) return instSquare;

    let obj = hit.object;
    while (obj) {
      if (obj.userData?.isPiece && obj.userData.square) {
        return obj.userData.square;
      }
      obj = obj.parent;
    }
    return null;
  }

  _handleHover() {
    if (this.isMenuOpen || this.isAnimating || this.isAIThinking || this.isPromotionOpen || !this._isHumanTurn()) {
      this._clearHover();
      return;
    }

    const sq = this._getSquareFromRaycast();
    if (sq === this.hoveredSquare) return;

    this._clearHover();
    this.hoveredSquare = sq;
    if (!sq) return;

    const pieceData = this.chess.get(sq);
    if (pieceData) {
      const sideLabel = pieceData.color === 'w' ? 'Alabaster' : 'Obsidian';
      const glyph = UNICODE_PIECES[pieceData.color][pieceData.type];
      this.el.hoverReadout.textContent = `${glyph} ${sideLabel} ${PIECE_NAMES[pieceData.type]} · ${sq.toUpperCase()}`;
      this.el.hoverReadout.classList.remove('hidden');
    } else {
      this.el.hoverReadout.classList.add('hidden');
    }

    const isFriendly = pieceData && pieceData.color === this.chess.turn();
    const isLegalDest = this.legalMoves.some((m) => m.to === sq);

    if (isFriendly && sq !== this.selectedSquare) {
      const mesh = this.pieceMap.get(sq);
      if (mesh) setPieceHighlight(mesh, 'hover');
      this.board.setHoverSquare(sq);
      this.sceneManager.renderer.domElement.style.cursor = 'pointer';
    } else if (isLegalDest) {
      this.board.setHoverSquare(sq);
      this.sceneManager.renderer.domElement.style.cursor = 'pointer';
    } else {
      this.sceneManager.renderer.domElement.style.cursor = 'grab';
    }
  }

  _clearHover() {
    if (this.hoveredSquare && this.hoveredSquare !== this.selectedSquare) {
      const prevMesh = this.pieceMap.get(this.hoveredSquare);
      if (prevMesh) setPieceHighlight(prevMesh, 'none');
    }
    this.hoveredSquare = null;
    this.board.setHoverSquare(null);
    this.el?.hoverReadout?.classList.add('hidden');
    if (this.sceneManager?.renderer?.domElement) {
      this.sceneManager.renderer.domElement.style.cursor = 'grab';
    }
  }

  async _handleBoardClick() {
    if (this.isMenuOpen || this.isAnimating || this.isAIThinking || this.isPromotionOpen || !this._isHumanTurn()) {
      return;
    }

    const sq = this._getSquareFromRaycast();
    if (!sq) {
      this.clearSelection();
      return;
    }

    if (this.selectedSquare) {
      const matchingMoves = this.legalMoves.filter((m) => m.to === sq);
      if (matchingMoves.length > 0) {
        let chosenMove = matchingMoves[0];
        if (matchingMoves.length > 1 && matchingMoves[0].promotion) {
          const promoPiece = await this._promptPromotion();
          chosenMove = matchingMoves.find((m) => m.promotion === promoPiece) || matchingMoves[0];
        }
        this.clearSelection();
        await this.executeMove(chosenMove);
        return;
      }
    }

    const piece = this.chess.get(sq);
    if (piece && piece.color === this.chess.turn()) {
      if (this.selectedSquare === sq) {
        this.clearSelection();
        return;
      }
      this.selectSquare(sq);
      return;
    }

    this.clearSelection();
  }

  selectSquare(sq) {
    this.clearSelection();
    this.selectedSquare = sq;
    this.legalMoves = this.chess.moves({ square: sq, verbose: true });

    const mesh = this.pieceMap.get(sq);
    if (mesh) setPieceHighlight(mesh, 'selected');
    this.board.setSelectedSquare(sq);

    const quietSquares = [];
    const captureSquares = [];
    for (const m of this.legalMoves) {
      if (m.flags.includes('c') || m.flags.includes('e')) {
        captureSquares.push(m.to);
        if (m.flags.includes('e')) {
          const epVictimSq = `${m.to[0]}${m.from[1]}`;
          if (!captureSquares.includes(epVictimSq)) {
            captureSquares.push(epVictimSq);
          }
        }
      } else {
        quietSquares.push(m.to);
      }
    }

    this.board.showLegalMoves(quietSquares, captureSquares);
    this.audio.playSelect();
  }

  clearSelection() {
    if (this.selectedSquare) {
      const mesh = this.pieceMap.get(this.selectedSquare);
      if (mesh) setPieceHighlight(mesh, 'none');
    }
    this.selectedSquare = null;
    this.legalMoves = [];
    this.board.clearLegalMoves();
  }

  _promptPromotion() {
    this.isPromotionOpen = true;
    this.el.promoModal.classList.remove('hidden');
    return new Promise((resolve) => {
      this.pendingPromoResolver = resolve;
    });
  }

  openMainMenu() {
    this.sessionToken++;
    this.isMenuOpen = true;
    this.isAIThinking = false;
    this._clearHover();
    this.clearSelection();
    this.el.gameOverOverlay.classList.add('hidden');
    this.el.historyDrawer.classList.add('hidden');
    this.el.topHud.classList.add('hidden');
    this.el.graveyardWhite.classList.add('hidden');
    this.el.graveyardBlack.classList.add('hidden');
    this.el.mainMenu.classList.remove('hidden');
    this.sceneManager.setMenuIdleOrbit(true);
    requestAnimationFrame(() => {
      this._updateTabSlider(this.el.modeSelector);
      this._updateTabSlider(this.el.qualitySelector);
    });
  }

  startNewGame() {
    this.sessionToken++;
    const mySession = this.sessionToken;

    this.isMenuOpen = false;
    this.isAIThinking = false;
    this.isAnimating = false;
    this.isPromotionOpen = false;
    this.sceneManager.setMenuIdleOrbit(false);
    if (this.pendingPromoResolver) {
      this.pendingPromoResolver('q');
      this.pendingPromoResolver = null;
    }

    this.el.mainMenu.classList.add('hidden');
    this.el.gameOverOverlay.classList.add('hidden');
    this.el.promoModal.classList.add('hidden');
    this.el.topHud.classList.remove('hidden');
    this.el.graveyardWhite.classList.remove('hidden');
    this.el.graveyardBlack.classList.remove('hidden');

    this.chess.reset();
    this.clearSelection();
    this.board.setLastMove(null, null);
    this.board.setCheckSquare(null);
    this.syncBoardFromChess();
    this.updateUI();

    const initialPerspective = this.mode === 'ai' ? this.playerColor : 'w';
    this.setCameraPreset('1', initialPerspective);

    if (this.mode === 'ai' && this.chess.turn() !== this.playerColor) {
      this.runAITurn(mySession);
    }
  }

  setCameraPreset(presetId, perspectiveOverride = null) {
    this.currentPreset = presetId;
    this.el.camBtns.forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === presetId);
    });
    const perspective =
      perspectiveOverride ||
      (this.mode === 'ai' ? this.playerColor : this.chess.turn());
    this.sceneManager.setPreset(presetId, perspective);
  }

  syncBoardFromChess() {
    for (const mesh of this.pieceMap.values()) {
      this.sceneManager.scene.remove(mesh);
    }
    this.pieceMap.clear();

    const grid = this.chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = grid[r][c];
        if (!cell) continue;
        const square = `${FILES[c]}${8 - r}`;
        const mesh = createPieceMesh(cell.type, cell.color);
        mesh.position.copy(squareToCoords(square));
        mesh.userData.square = square;
        this.sceneManager.scene.add(mesh);
        this.pieceMap.set(square, mesh);
      }
    }
    this.sceneManager.requestShadowUpdate();
  }

  async executeMove(moveObj) {
    const mySession = this.sessionToken;
    this.isAnimating = true;
    this._clearHover();
    this.updateUI();

    const executed = this.chess.move(moveObj);
    if (!executed) {
      this.isAnimating = false;
      this.updateUI();
      return;
    }

    const attackerMesh = this.pieceMap.get(executed.from);
    const fromPos = squareToCoords(executed.from);
    const destPos = squareToCoords(executed.to);

    const isEnPassant = executed.flags.includes('e');
    const isCapture = executed.flags.includes('c') || isEnPassant;
    const victimSquare = isEnPassant ? `${executed.to[0]}${executed.from[1]}` : executed.to;

    if (isCapture && attackerMesh) {
      const victimMesh = this.pieceMap.get(victimSquare);
      const victimPos = squareToCoords(victimSquare);
      const victimColor = executed.color === 'w' ? 'b' : 'w';

      this.pieceMap.delete(executed.from);
      if (victimSquare !== executed.to) {
        this.pieceMap.delete(victimSquare);
      }

      await this.combatEffects.animateCapture({
        attackerMesh,
        attackerType: executed.piece,
        attackerColor: executed.color,
        victimMesh,
        victimColor,
        fromPos,
        victimPos,
        destPos,
        sceneManager: this.sceneManager,
        audio: this.audio,
        onVictimShattered: () => {
          if (victimMesh) {
            this.sceneManager.scene.remove(victimMesh);
            this.sceneManager.requestShadowUpdate();
          }
        },
        onImpactFlash: () => {
          this.el.impactFlash.classList.add('active');
          setTimeout(() => this.el.impactFlash.classList.remove('active'), 130);
        }
      });

      if (mySession !== this.sessionToken) return;
      attackerMesh.userData.square = executed.to;
      this.pieceMap.set(executed.to, attackerMesh);
    } else if (attackerMesh) {
      this.pieceMap.delete(executed.from);
      this.pieceMap.set(executed.to, attackerMesh);
      attackerMesh.userData.square = executed.to;

      const anims = [
        this.combatEffects.animateMove(attackerMesh, fromPos, destPos, {
          isKnight: executed.piece === 'n',
          audio: this.audio
        })
      ];

      if (executed.flags.includes('k') || executed.flags.includes('q')) {
        const rank = executed.color === 'w' ? '1' : '8';
        const rookFrom = executed.flags.includes('k') ? `h${rank}` : `a${rank}`;
        const rookTo = executed.flags.includes('k') ? `f${rank}` : `d${rank}`;
        const rookMesh = this.pieceMap.get(rookFrom);
        if (rookMesh) {
          this.pieceMap.delete(rookFrom);
          this.pieceMap.set(rookTo, rookMesh);
          rookMesh.userData.square = rookTo;
          anims.push(
            this.combatEffects.animateMove(
              rookMesh,
              squareToCoords(rookFrom),
              squareToCoords(rookTo),
              { isKnight: false, audio: null }
            )
          );
        }
      }

      await Promise.all(anims);
      if (mySession !== this.sessionToken) return;
    }

    if (executed.promotion) {
      const oldPawn = this.pieceMap.get(executed.to);
      if (oldPawn) this.sceneManager.scene.remove(oldPawn);
      const promotedMesh = createPieceMesh(executed.promotion, executed.color);
      promotedMesh.position.copy(destPos);
      promotedMesh.userData.square = executed.to;
      this.sceneManager.scene.add(promotedMesh);
      this.pieceMap.set(executed.to, promotedMesh);

      this.combatEffects.playPromotionBurst(destPos, executed.color);
      this.audio.playPromote();
    }

    this.sceneManager.requestShadowUpdate();
    this.board.setLastMove(executed.from, executed.to);
    this.isAnimating = false;
    this.updateUI();

    if (this.chess.isCheckmate()) {
      this.audio.playCheckmate();
      this._showGameOver();
      return;
    }
    if (this.chess.isStalemate() || this.chess.isDraw()) {
      this.audio.playStalemate();
      this._showGameOver();
      return;
    }
    if (this.chess.inCheck()) {
      this.audio.playCheck();
    }

    if (this.mode === 'local' && this.autoRotateLocal) {
      this.sceneManager.setPreset(this.currentPreset, this.chess.turn());
    } else if (this.mode === 'ai' && this.chess.turn() !== this.playerColor) {
      this.runAITurn(mySession);
    }
  }

  async runAITurn(mySession) {
    if (this.chess.isGameOver() || mySession !== this.sessionToken) return;
    this.isAIThinking = true;
    this.updateUI();

    await new Promise((r) => setTimeout(r, 240));
    if (mySession !== this.sessionToken) {
      this.isAIThinking = false;
      return;
    }

    const bestMove = await getBestMove(
      this.chess.fen(),
      this.difficulty,
      () => mySession !== this.sessionToken
    );

    if (mySession !== this.sessionToken) {
      this.isAIThinking = false;
      return;
    }

    this.isAIThinking = false;
    if (bestMove) {
      await this.executeMove(bestMove);
    } else {
      this.updateUI();
    }
  }

  handleUndo() {
    if (this.isAnimating || this.isMenuOpen) return;
    const historyLen = this.chess.history().length;
    if (historyLen === 0) return;

    this.sessionToken++;
    this.isAIThinking = false;
    this.clearSelection();
    this.el.gameOverOverlay.classList.add('hidden');

    if (this.mode === 'ai') {
      if (this.chess.turn() === this.playerColor && historyLen >= 2) {
        this.chess.undo();
        this.chess.undo();
      } else {
        this.chess.undo();
      }
    } else {
      this.chess.undo();
    }

    this.syncBoardFromChess();

    const hist = this.chess.history({ verbose: true });
    if (hist.length > 0) {
      const last = hist[hist.length - 1];
      this.board.setLastMove(last.from, last.to);
    } else {
      this.board.setLastMove(null, null);
    }

    this.audio.playSelect();
    this.updateUI();

    if (this.mode === 'local' && this.autoRotateLocal) {
      this.sceneManager.setPreset(this.currentPreset, this.chess.turn());
    }
  }

  _findKingSquare(color) {
    const grid = this.chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = grid[r][c];
        if (cell && cell.type === 'k' && cell.color === color) {
          return `${FILES[c]}${8 - r}`;
        }
      }
    }
    return null;
  }

  updateUI() {
    const turn = this.chess.turn();
    this.el.turnDot.className = `turn-dot ${turn === 'w' ? 'white' : 'black'}`;
    this.el.turnLabel.textContent = turn === 'w' ? "White's Turn" : "Black's Turn";

    this.el.btnUndo.disabled = this.isAnimating || this.chess.history().length === 0;

    if (this.chess.inCheck()) {
      const kingSq = this._findKingSquare(turn);
      this.board.setCheckSquare(kingSq);
    } else {
      this.board.setCheckSquare(null);
    }

    if (this.chess.isCheckmate()) {
      this.el.statusBadge.textContent = 'Checkmate';
      this.el.statusBadge.className = 'glass-pill status-badge';
    } else if (this.chess.isStalemate()) {
      this.el.statusBadge.textContent = 'Stalemate';
      this.el.statusBadge.className = 'glass-pill status-badge';
    } else if (this.chess.isDraw()) {
      this.el.statusBadge.textContent = 'Draw';
      this.el.statusBadge.className = 'glass-pill status-badge';
    } else if (this.chess.inCheck()) {
      this.el.statusBadge.textContent = 'Check!';
      this.el.statusBadge.className = 'glass-pill status-badge';
    } else if (this.isAIThinking) {
      this.el.statusBadge.textContent = 'AI Contemplating…';
      this.el.statusBadge.className = 'glass-pill status-badge thinking';
    } else {
      this.el.statusBadge.className = 'glass-pill status-badge hidden';
    }

    this._updateGraveyardAndHistory();
  }

  _updateGraveyardAndHistory() {
    const history = this.chess.history({ verbose: true });

    const capturedByWhite = [];
    const capturedByBlack = [];
    let whiteScore = 0;
    let blackScore = 0;

    for (const m of history) {
      if (m.captured) {
        if (m.color === 'w') {
          capturedByWhite.push(m.captured);
          whiteScore += PIECE_VALUES[m.captured] || 0;
        } else {
          capturedByBlack.push(m.captured);
          blackScore += PIECE_VALUES[m.captured] || 0;
        }
      }
    }

    capturedByWhite.sort((a, b) => PIECE_ORDER[a] - PIECE_ORDER[b]);
    capturedByBlack.sort((a, b) => PIECE_ORDER[a] - PIECE_ORDER[b]);

    this.el.graveyardWhiteIcons.innerHTML = capturedByWhite
      .map((t) => `<span class="grave-piece b">${UNICODE_PIECES.b[t]}</span>`)
      .join('');
    this.el.graveyardBlackIcons.innerHTML = capturedByBlack
      .map((t) => `<span class="grave-piece w">${UNICODE_PIECES.w[t]}</span>`)
      .join('');

    const diff = whiteScore - blackScore;
    this.el.advWhite.textContent = diff > 0 ? `+${diff}` : '';
    this.el.advBlack.textContent = diff < 0 ? `+${-diff}` : '';

    let rowsHtml = '';
    for (let i = 0; i < history.length; i += 2) {
      const moveNum = Math.floor(i / 2) + 1;
      const wMove = history[i];
      const bMove = history[i + 1];

      const fmt = (m) => {
        if (!m) return '<span class="move-san"></span>';
        const cls = m.san.includes('#') || m.san.includes('+')
          ? 'move-san check'
          : m.captured
            ? 'move-san capture'
            : 'move-san';
        return `<span class="${cls}">${m.san}</span>`;
      };

      rowsHtml += `<div class="history-row"><span class="move-num">${moveNum}.</span>${fmt(wMove)}${fmt(bMove)}</div>`;
    }
    this.el.historyList.innerHTML = rowsHtml;
    this.el.historyList.scrollTop = this.el.historyList.scrollHeight;
  }

  _showGameOver() {
    if (this.chess.isCheckmate()) {
      const winner = this.chess.turn() === 'w' ? 'Obsidian (Black)' : 'Alabaster (White)';
      this.el.gameOverTitle.textContent = 'Checkmate';
      this.el.gameOverSubtitle.textContent = `${winner} claims sovereignty over the chamber.`;
    } else if (this.chess.isStalemate()) {
      this.el.gameOverTitle.textContent = 'Stalemate';
      this.el.gameOverSubtitle.textContent = 'Neither army can force a decisive strike.';
    } else {
      this.el.gameOverTitle.textContent = 'Draw';
      this.el.gameOverSubtitle.textContent = 'An enchanted truce concludes the match.';
    }
    this.el.gameOverOverlay.classList.remove('hidden');
  }

  _animate() {
    requestAnimationFrame(this._animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // Update shadows only while pieces or shatter chunks are actively moving
    if (this.isAnimating || this.combatEffects.hasActiveMotion()) {
      this.sceneManager.requestShadowUpdate();
    }

    // Smoothly fade in overhead tactical piece crest badges when viewing from above or toggled
    const polar = this.sceneManager.getCameraPolarAngle();
    let targetBadgeOpacity = 0;
    if (this.forceBadges || this.currentPreset === '2') {
      targetBadgeOpacity = 0.96;
    } else if (polar < 0.48) {
      targetBadgeOpacity = THREE.MathUtils.clamp((0.48 - polar) / 0.18, 0, 0.96);
    }

    if (Math.abs(this.currentBadgeOpacity - targetBadgeOpacity) > 0.005) {
      this.currentBadgeOpacity = THREE.MathUtils.lerp(
        this.currentBadgeOpacity,
        targetBadgeOpacity,
        Math.min(1, dt * 8)
      );
    } else {
      this.currentBadgeOpacity = targetBadgeOpacity;
    }
    updatePieceBadges(
      this.pieceMap,
      this.currentBadgeOpacity,
      this.sceneManager.getCameraAzimuthAngle()
    );

    this.board.update(dt, elapsed);
    this.combatEffects.update(dt);
    this.sceneManager.update(dt, elapsed);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const game = new WizardsChessGame();
  game.init();
});
