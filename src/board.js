import * as THREE from 'three';
import {
  createMarbleTextureSet,
  createRunicBorderTexture,
  createRuneRingTexture,
  createLastMoveFrameTexture
} from './textures.js';

export const SQUARE_SIZE = 1.4;
export const BOARD_TOP_Y = 0.0;
export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

export function isLightSquare(fileIndex, rankIndex) {
  return (fileIndex + rankIndex) % 2 === 1;
}

export function squareToCoords(square) {
  const fileIndex = square.charCodeAt(0) - 97;
  const rankIndex = parseInt(square[1], 10) - 1;
  const x = (fileIndex - 3.5) * SQUARE_SIZE;
  const z = (3.5 - rankIndex) * SQUARE_SIZE;
  return new THREE.Vector3(x, BOARD_TOP_Y, z);
}

export class ChessBoard {
  constructor() {
    this.group = new THREE.Group();
    this.tileMeshes = [];

    // Magical overlay state
    this._moveRings = [];
    this._captureRings = [];
    this._captureAuras = [];
    this._lastMoveTiles = [];
    this._hoverMesh = null;
    this._selectedMesh = null;
    this._checkMesh = null;
    this._checkLight = null;
    this._checkActive = false;

    this._buildSlabAndTiles();
    this._buildGothicBorder();
    this._buildOverlays();
  }

  _buildSlabAndTiles() {
    const whiteTex = createMarbleTextureSet('white');
    const blackTex = createMarbleTextureSet('black');

    // Heavy dark basalt foundation slab underneath tiles
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x13161f,
      roughness: 0.78,
      metalness: 0.22
    });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(11.45, 0.34, 11.45), baseMat);
    slab.position.y = -0.2;
    slab.receiveShadow = true;
    this.group.add(slab);

    // 2 InstancedMeshes (32 white alabaster, 32 black obsidian) with shared textures = 2 draw calls total
    const tileGeo = new THREE.BoxGeometry(SQUARE_SIZE - 0.04, 0.28, SQUARE_SIZE - 0.04);

    const whiteMat = new THREE.MeshStandardMaterial({
      map: whiteTex.map,
      bumpMap: whiteTex.bumpMap,
      bumpScale: 0.02,
      roughnessMap: whiteTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.32
    });
    const blackMat = new THREE.MeshStandardMaterial({
      map: blackTex.map,
      bumpMap: blackTex.bumpMap,
      bumpScale: 0.022,
      roughnessMap: blackTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.36
    });

    const whiteInst = new THREE.InstancedMesh(tileGeo, whiteMat, 32);
    const blackInst = new THREE.InstancedMesh(tileGeo, blackMat, 32);
    whiteInst.receiveShadow = true;
    blackInst.receiveShadow = true;
    whiteInst.userData = { isTileInstance: true, squares: [] };
    blackInst.userData = { isTileInstance: true, squares: [] };

    const dummy = new THREE.Object3D();
    let wIdx = 0;
    let bIdx = 0;

    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const light = isLightSquare(file, rank);
        const square = `${FILES[file]}${rank + 1}`;
        const coords = squareToCoords(square);

        // Deterministic 90-deg rotation per tile breaks up marble/obsidian pattern repetition cleanly
        const rotStep = (file * 3 + rank * 5) % 4;
        dummy.position.set(coords.x, -0.14, coords.z); // top surface at y = 0.0
        dummy.rotation.set(0, rotStep * (Math.PI / 2), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();

        if (light) {
          whiteInst.setMatrixAt(wIdx, dummy.matrix);
          whiteInst.userData.squares[wIdx] = square;
          wIdx++;
        } else {
          blackInst.setMatrixAt(bIdx, dummy.matrix);
          blackInst.userData.squares[bIdx] = square;
          bIdx++;
        }
      }
    }

    whiteInst.instanceMatrix.needsUpdate = true;
    blackInst.instanceMatrix.needsUpdate = true;
    whiteInst.computeBoundingSphere();
    blackInst.computeBoundingSphere();

    this.group.add(whiteInst, blackInst);
    this.tileMeshes = [whiteInst, blackInst];
  }

  getSquareFromHit(hit) {
    if (hit?.object?.userData?.isTileInstance && hit.instanceId !== undefined) {
      return hit.object.userData.squares[hit.instanceId] || null;
    }
    return null;
  }

  _buildGothicBorder() {
    const borderStoneMat = new THREE.MeshStandardMaterial({
      color: 0x252b39,
      roughness: 0.82,
      metalness: 0.08,
      envMapIntensity: 0.3
    });
    const brassTrimMat = new THREE.MeshStandardMaterial({
      color: 0xb68b44,
      roughness: 0.44,
      metalness: 0.78,
      envMapIntensity: 0.5
    });
    const ironCornerMat = new THREE.MeshStandardMaterial({
      color: 0x262b36,
      roughness: 0.54,
      metalness: 0.68,
      envMapIntensity: 0.42
    });

    // Stepped outer gothic curb around the 11.2x11.2 playing grid
    const outerSpan = 12.9;
    const innerEdge = 5.64;
    const barWidth = 0.82;
    const barCenter = innerEdge + barWidth * 0.5; // 6.05

    const makeBar = (w, h, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), borderStoneMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };

    // 4 main stone border beams
    makeBar(outerSpan, 0.38, barWidth, 0, -0.14, barCenter);
    makeBar(outerSpan, 0.38, barWidth, 0, -0.14, -barCenter);
    makeBar(barWidth, 0.38, outerSpan - barWidth * 2, -barCenter, -0.14, 0);
    makeBar(barWidth, 0.38, outerSpan - barWidth * 2, barCenter, -0.14, 0);

    // Lower stepped gothic apron
    const apronSpan = 13.45;
    const apronWidth = 0.35;
    const apronOffset = 6.55;
    makeBar(apronSpan, 0.22, apronWidth, 0, -0.26, apronOffset);
    makeBar(apronSpan, 0.22, apronWidth, 0, -0.26, -apronOffset);
    makeBar(apronWidth, 0.22, apronSpan, -apronOffset, -0.26, 0);
    makeBar(apronWidth, 0.22, apronSpan, apronOffset, -0.26, 0);

    // Glowing golden inner arcane trim framing the 8x8 tiles
    const runeTrimMat = new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      emissive: 0xd99b38,
      emissiveIntensity: 0.85,
      roughness: 0.3,
      metalness: 0.7
    });
    const trimGeoH = new THREE.BoxGeometry(11.34, 0.03, 0.045);
    const trimGeoV = new THREE.BoxGeometry(0.045, 0.03, 11.34);

    const tFront = new THREE.Mesh(trimGeoH, runeTrimMat);
    tFront.position.set(0, 0.025, 5.65);
    const tBack = new THREE.Mesh(trimGeoH, runeTrimMat);
    tBack.position.set(0, 0.025, -5.65);
    const tLeft = new THREE.Mesh(trimGeoV, runeTrimMat);
    tLeft.position.set(-5.65, 0.025, 0);
    const tRight = new THREE.Mesh(trimGeoV, runeTrimMat);
    tRight.position.set(5.65, 0.025, 0);
    this.group.add(tFront, tBack, tLeft, tRight);

    // 4 Engraved Runic Rank/File Border Plates
    const fileLabelsFront = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const fileLabelsBack = ['H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'];
    const rankLabelsLeft = ['8', '7', '6', '5', '4', '3', '2', '1'];
    const rankLabelsRight = ['1', '2', '3', '4', '5', '6', '7', '8'];

    const makePlate = (labels, x, z, rotY) => {
      const tex = createRunicBorderTexture(labels);
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map,
        emissiveMap: tex.emissiveMap,
        emissive: new THREE.Color(0xffb84d),
        emissiveIntensity: 1.15,
        bumpMap: tex.bumpMap,
        bumpScale: 0.02,
        roughness: 0.72,
        metalness: 0.16,
        envMapIntensity: 0.3
      });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 0.72), mat);
      plate.rotation.order = 'YXZ';
      plate.rotation.x = -Math.PI / 2;
      plate.rotation.z = rotY;
      plate.position.set(x, 0.055, z);
      plate.receiveShadow = true;
      this.group.add(plate);
    };

    makePlate(fileLabelsFront, 0, barCenter, 0);
    makePlate(fileLabelsBack, 0, -barCenter, Math.PI);
    makePlate(rankLabelsLeft, -barCenter, 0, -Math.PI / 2);
    makePlate(rankLabelsRight, barCenter, 0, Math.PI / 2);

    // Ornate forged-iron & brass corner bastions
    const corners = [
      [-6.18, -6.18],
      [6.18, -6.18],
      [-6.18, 6.18],
      [6.18, 6.18]
    ];
    for (const [cx, cz] of corners) {
      const corner = new THREE.Group();
      corner.position.set(cx, 0, cz);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.44, 0.96), ironCornerMat);
      cap.position.y = -0.11;
      cap.castShadow = true;
      cap.receiveShadow = true;
      corner.add(cap);

      const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.14, 8), brassTrimMat);
      boss.position.y = 0.14;
      boss.rotation.y = Math.PI / 8;
      boss.castShadow = true;
      corner.add(boss);

      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.11, 0),
        new THREE.MeshStandardMaterial({
          color: 0xffe099,
          emissive: 0xffa833,
          emissiveIntensity: 1.4,
          roughness: 0.2
        })
      );
      gem.position.y = 0.25;
      corner.add(gem);

      this.group.add(corner);
    }
  }

  _buildOverlays() {
    const planeGeo = new THREE.PlaneGeometry(SQUARE_SIZE * 0.92, SQUARE_SIZE * 0.92);
    const tileFillGeo = new THREE.PlaneGeometry(SQUARE_SIZE * 0.96, SQUARE_SIZE * 0.96);

    // Hover tile ring
    const hoverMat = new THREE.MeshBasicMaterial({
      map: createRuneRingTexture('hover'),
      color: 0xffffff,
      transparent: true,
      opacity: 0.80,
      blending: THREE.NormalBlending,
      depthWrite: false,
      fog: false
    });
    this._hoverMesh = new THREE.Mesh(planeGeo, hoverMat);
    this._hoverMesh.rotation.x = -Math.PI / 2;
    this._hoverMesh.position.y = 0.014;
    this._hoverMesh.visible = false;
    this._hoverMesh.renderOrder = 2;
    this.group.add(this._hoverMesh);

    // Selected square sigil
    const selectMat = new THREE.MeshBasicMaterial({
      map: createRuneRingTexture('select'),
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.NormalBlending,
      depthWrite: false,
      fog: false
    });
    this._selectedMesh = new THREE.Mesh(planeGeo, selectMat);
    this._selectedMesh.rotation.x = -Math.PI / 2;
    this._selectedMesh.position.y = 0.018;
    this._selectedMesh.visible = false;
    this._selectedMesh.renderOrder = 3;
    this.group.add(this._selectedMesh);

    // Last move crisp hollow antique-gold border frames (2 slots: from & to)
    const lastMoveTex = createLastMoveFrameTexture();
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(
        tileFillGeo,
        new THREE.MeshBasicMaterial({
          map: lastMoveTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.92,
          blending: THREE.NormalBlending,
          depthWrite: false,
          fog: false
        })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.01;
      m.visible = false;
      m.renderOrder = 1;
      this.group.add(m);
      this._lastMoveTiles.push(m);
    }

    // Pool of 28 legal move rune rings (a Queen has at most 27 moves)
    const moveTex = createRuneRingTexture('move');
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: moveTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.NormalBlending,
        depthWrite: false,
        fog: false
      });
      const ring = new THREE.Mesh(planeGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.016;
      ring.visible = false;
      ring.renderOrder = 2;
      this.group.add(ring);
      this._moveRings.push(ring);
    }

    // Pool of 12 crimson capture danger rings + upward aura cylinders
    const capTex = createRuneRingTexture('capture');
    const auraGeo = new THREE.CylinderGeometry(SQUARE_SIZE * 0.44, SQUARE_SIZE * 0.48, 0.55, 24, 1, true);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: capTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.96,
        blending: THREE.NormalBlending,
        depthWrite: false,
        fog: false
      });
      const ring = new THREE.Mesh(planeGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      ring.visible = false;
      ring.renderOrder = 3;
      this.group.add(ring);
      this._captureRings.push(ring);

      const auraMat = new THREE.MeshBasicMaterial({
        color: 0xe6192c,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        blending: THREE.NormalBlending,
        depthWrite: false,
        fog: false
      });
      const aura = new THREE.Mesh(auraGeo, auraMat);
      aura.position.y = 0.28;
      aura.visible = false;
      aura.renderOrder = 3;
      this.group.add(aura);
      this._captureAuras.push(aura);
    }

    // King in Check pulsing red ring + dedicated PointLight
    const checkMat = new THREE.MeshBasicMaterial({
      map: createRuneRingTexture('check'),
      color: 0xffffff,
      transparent: true,
      opacity: 1.0,
      blending: THREE.NormalBlending,
      depthWrite: false,
      fog: false
    });
    this._checkMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(SQUARE_SIZE * 1.06, SQUARE_SIZE * 1.06),
      checkMat
    );
    this._checkMesh.rotation.x = -Math.PI / 2;
    this._checkMesh.position.y = 0.024;
    this._checkMesh.visible = false;
    this._checkMesh.renderOrder = 4;
    this.group.add(this._checkMesh);

    this._checkLight = new THREE.PointLight(0xff1e2d, 0, 5.2, 2.0);
    this._checkLight.position.set(0, 1.35, 0);
    this.group.add(this._checkLight);
  }

  setHoverSquare(square) {
    if (!square) {
      this._hoverMesh.visible = false;
      return;
    }
    const c = squareToCoords(square);
    this._hoverMesh.position.set(c.x, 0.014, c.z);
    this._hoverMesh.visible = true;
  }

  setSelectedSquare(square) {
    if (!square) {
      this._selectedMesh.visible = false;
      return;
    }
    const c = squareToCoords(square);
    this._selectedMesh.position.set(c.x, 0.018, c.z);
    this._selectedMesh.visible = true;
  }

  /**
   * Show glowing move rune rings and crimson capture danger auras.
   * @param {string[]} moveSquares - quiet destination squares
   * @param {string[]} captureSquares - enemy squares / target capture squares
   */
  showLegalMoves(moveSquares = [], captureSquares = []) {
    this._moveRings.forEach((r, idx) => {
      if (idx < moveSquares.length) {
        const c = squareToCoords(moveSquares[idx]);
        r.position.set(c.x, 0.016, c.z);
        r.visible = true;
      } else {
        r.visible = false;
      }
    });

    this._captureRings.forEach((r, idx) => {
      const aura = this._captureAuras[idx];
      if (idx < captureSquares.length) {
        const c = squareToCoords(captureSquares[idx]);
        r.position.set(c.x, 0.02, c.z);
        r.visible = true;
        aura.position.set(c.x, 0.28, c.z);
        aura.visible = true;
      } else {
        r.visible = false;
        aura.visible = false;
      }
    });
  }

  clearLegalMoves() {
    this._selectedMesh.visible = false;
    for (const r of this._moveRings) r.visible = false;
    for (const r of this._captureRings) r.visible = false;
    for (const a of this._captureAuras) a.visible = false;
  }

  setLastMove(fromSquare, toSquare) {
    if (!fromSquare || !toSquare) {
      this._lastMoveTiles.forEach((t) => {
        t.visible = false;
      });
      return;
    }
    const f = squareToCoords(fromSquare);
    const t = squareToCoords(toSquare);
    this._lastMoveTiles[0].position.set(f.x, 0.008, f.z);
    this._lastMoveTiles[0].visible = true;
    this._lastMoveTiles[1].position.set(t.x, 0.008, t.z);
    this._lastMoveTiles[1].visible = true;
  }

  setCheckSquare(square) {
    if (!square) {
      this._checkActive = false;
      this._checkMesh.visible = false;
      this._checkLight.intensity = 0;
      return;
    }
    const c = squareToCoords(square);
    this._checkMesh.position.set(c.x, 0.024, c.z);
    this._checkMesh.visible = true;
    this._checkLight.position.set(c.x, 1.35, c.z);
    this._checkActive = true;
  }

  update(dt, elapsed) {
    if (this._selectedMesh.visible) {
      this._selectedMesh.rotation.z = elapsed * 0.65;
      const s = 1 + Math.sin(elapsed * 4) * 0.03;
      this._selectedMesh.scale.set(s, s, 1);
    }

    if (this._hoverMesh.visible) {
      this._hoverMesh.rotation.z = -elapsed * 0.45;
    }

    for (let i = 0; i < this._moveRings.length; i++) {
      const r = this._moveRings[i];
      if (!r.visible) continue;
      r.rotation.z = elapsed * 0.55 + i * 0.4;
      const pulse = 0.82 + Math.sin(elapsed * 3.5 + i * 0.5) * 0.16;
      r.material.opacity = pulse;
    }

    for (let i = 0; i < this._captureRings.length; i++) {
      const r = this._captureRings[i];
      if (!r.visible) continue;
      r.rotation.z = -elapsed * 1.15;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 7.5);
      const scale = 0.96 + pulse * 0.1;
      r.scale.set(scale, scale, 1);
      r.material.opacity = 0.78 + pulse * 0.22;

      const aura = this._captureAuras[i];
      aura.material.opacity = 0.16 + pulse * 0.22;
      aura.scale.set(1, 0.85 + pulse * 0.3, 1);
    }

    if (this._checkActive) {
      const violentPulse = 0.5 + 0.5 * Math.sin(elapsed * 11.0);
      this._checkMesh.rotation.z = elapsed * 1.8;
      const scale = 0.98 + violentPulse * 0.14;
      this._checkMesh.scale.set(scale, scale, 1);
      this._checkMesh.material.opacity = 0.74 + violentPulse * 0.26;
      this._checkLight.intensity = 4.5 + violentPulse * 9.0;
    }
  }
}
