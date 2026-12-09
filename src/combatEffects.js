import * as THREE from 'three';
import { BOARD_TOP_Y } from './board.js';
import { createSoftGlowTexture, createPieceStoneTextureSet } from './textures.js';

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutQuad(t) {
  return 1 - (1 - t) * (1 - t);
}

function easeInQuad(t) {
  return t * t;
}

function shortestAngleDiff(from, to) {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function createFracturedRockGeometries(count = 7) {
  const geos = [];
  for (let g = 0; g < count; g++) {
    const base = new THREE.DodecahedronGeometry(0.14, 0);
    const pos = base.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // Deterministic jagged perturbation per vertex direction
      const h = Math.sin(v.x * 19.3 + v.y * 7.1 + v.z * 13.7 + g * 4.2);
      const scale = 0.72 + (h * 0.5 + 0.5) * 0.68;
      v.multiplyScalar(scale);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    base.computeVertexNormals();
    geos.push(base);
  }
  return geos;
}

export class CombatEffectsManager {
  constructor() {
    this.group = new THREE.Group();
    this._rockGeos = createFracturedRockGeometries(7);
    this._glowTex = createSoftGlowTexture();

    this._activeTweens = [];
    this._debrisChunks = [];
    this._particles = [];
    this._shockwaves = [];
  }

  _runTween(duration, onUpdate) {
    return new Promise((resolve) => {
      this._activeTweens.push({
        elapsed: 0,
        duration: Math.max(0.01, duration),
        onUpdate,
        resolve
      });
    });
  }

  /**
   * Standard move animation (sliding rumble or Knight parabolic leap).
   */
  async animateMove(pieceMesh, fromPos, toPos, { isKnight = false, audio = null } = {}) {
    const dist = fromPos.distanceTo(toPos);
    const duration = isKnight ? 0.62 : Math.min(0.68, 0.36 + dist * 0.045);

    if (!isKnight) {
      audio?.playStoneSlide(duration * 0.92);
    }

    const startYaw = pieceMesh.rotation.y;
    const baseYaw = pieceMesh.userData.baseYaw ?? startYaw;
    const dx = toPos.x - fromPos.x;
    const dz = toPos.z - fromPos.z;
    const moveYaw = Math.atan2(-dx, -dz);

    let dustTimer = 0;

    await this._runTween(duration, (t, dt) => {
      const e = easeInOutCubic(t);
      const px = THREE.MathUtils.lerp(fromPos.x, toPos.x, e);
      const pz = THREE.MathUtils.lerp(fromPos.z, toPos.z, e);

      let py = BOARD_TOP_Y;
      if (isKnight) {
        py += Math.sin(t * Math.PI) * 2.35;
        pieceMesh.rotation.y = startYaw + shortestAngleDiff(startYaw, moveYaw) * Math.min(1, t * 2.2);
      } else {
        // Subtle heavy stone vibration while sliding
        const rumble = Math.sin(t * Math.PI) * 0.012;
        pieceMesh.position.set(
          px + (Math.random() - 0.5) * rumble,
          py,
          pz + (Math.random() - 0.5) * rumble
        );
        dustTimer += dt;
        if (dustTimer > 0.055) {
          dustTimer = 0;
          this._spawnDustPuff(new THREE.Vector3(px, 0.06, pz), 1);
        }
        return;
      }

      pieceMesh.position.set(px, py, pz);
    });

    // Snap precisely & settle yaw back to facing forward
    pieceMesh.position.copy(toPos);
    if (isKnight) {
      const currentYaw = pieceMesh.rotation.y;
      await this._runTween(0.18, (t) => {
        pieceMesh.rotation.y = currentYaw + shortestAngleDiff(currentYaw, baseYaw) * easeOutQuad(t);
      });
      pieceMesh.rotation.y = baseYaw;
    }

    audio?.playStoneThud(isKnight ? 1.0 : 0.78);
    this._spawnDustPuff(toPos.clone().setY(0.06), isKnight ? 8 : 4);
  }

  /**
   * Full cinematic Wizard's Chess capture & shatter sequence.
   */
  async animateCapture({
    attackerMesh,
    attackerType,
    attackerColor,
    victimMesh,
    victimColor,
    fromPos,
    victimPos,
    destPos,
    sceneManager,
    audio,
    onVictimShattered,
    onImpactFlash
  }) {
    const isKnight = attackerType === 'n';
    const dir = new THREE.Vector3().subVectors(victimPos, fromPos);
    dir.y = 0;
    const fullDist = dir.length();
    if (fullDist > 0.001) dir.normalize();
    else dir.set(0, 0, -1);

    // Local front is -Z, so yaw to face victimPos is atan2(-dir.x, -dir.z)
    const targetYaw = Math.atan2(-dir.x, -dir.z);
    const startYaw = attackerMesh.rotation.y;
    const baseYaw = attackerMesh.userData.baseYaw ?? startYaw;

    // Adjacent strike point (stop ~1.12 units shy of target center, or at fromPos if already adjacent)
    const strikeDist = Math.max(0, fullDist - 1.15);
    const strikePos = fromPos.clone().addScaledVector(dir, strikeDist);
    strikePos.y = BOARD_TOP_Y;

    // 1. Dynamic Camera Cut + Approach
    const camPromise = sceneManager.focusOnCombat(fromPos, victimPos, 0.54);

    if (!isKnight && strikeDist > 0.1) {
      audio?.playStoneSlide(0.45);
    }

    await this._runTween(0.48, (t) => {
      const e = easeInOutCubic(t);
      attackerMesh.rotation.y = startYaw + shortestAngleDiff(startYaw, targetYaw) * Math.min(1, t * 1.6);
      const px = THREE.MathUtils.lerp(fromPos.x, strikePos.x, e);
      const pz = THREE.MathUtils.lerp(fromPos.z, strikePos.z, e);
      const py = isKnight ? BOARD_TOP_Y + Math.sin(t * Math.PI) * 1.9 : BOARD_TOP_Y;
      attackerMesh.position.set(px, py, pz);
    });
    attackerMesh.rotation.y = targetYaw;
    await camPromise;

    // 2. Physical Strike Choreography (Wind-up -> Cleave/Slam)
    const torsoRig = attackerMesh.userData.torsoRig;
    const weaponRig = attackerMesh.userData.weaponRig;
    const torsoBaseY = torsoRig ? torsoRig.position.y : 0;

    // Wind-up
    await this._runTween(0.24, (t) => {
      const e = easeOutQuad(t);
      if (weaponRig) {
        weaponRig.rotation.x = 0.85 * e; // pull weapon back
      }
      if (torsoRig) {
        if (attackerType === 'n') {
          torsoRig.rotation.x = 0.52 * e; // rear horse upward (+X tilts -Z front up)
          torsoRig.position.y = torsoBaseY + 0.42 * e;
        } else if (attackerType === 'r') {
          torsoRig.position.y = torsoBaseY + 0.34 * e;
        } else {
          torsoRig.rotation.x = 0.16 * e;
        }
      }
    });

    // Strike lunge forward!
    audio?.playCombatStrike();
    const lungePos = strikePos.clone().addScaledVector(dir, Math.min(0.42, fullDist * 0.3));
    const impactPoint = victimPos.clone().setY(0.92);

    await this._runTween(0.15, (t) => {
      const e = easeInQuad(t);
      attackerMesh.position.lerpVectors(strikePos, lungePos, e);
      if (weaponRig) {
        weaponRig.rotation.x = THREE.MathUtils.lerp(0.85, -1.15, e);
      }
      if (torsoRig) {
        if (attackerType === 'n') {
          torsoRig.rotation.x = THREE.MathUtils.lerp(0.52, -0.34, e);
          torsoRig.position.y = torsoBaseY + THREE.MathUtils.lerp(0.42, 0.0, e);
        } else if (attackerType === 'r') {
          torsoRig.position.y = torsoBaseY + THREE.MathUtils.lerp(0.34, -0.04, e);
          torsoRig.rotation.y = e * Math.PI * 0.5;
        } else {
          torsoRig.rotation.x = THREE.MathUtils.lerp(0.16, -0.26, e);
        }
      }
    });

    // 3. IMPACT! Shatter Victim + Micro-Shake + Magic Sparks + Sound
    if (onVictimShattered) onVictimShattered();
    if (onImpactFlash) onImpactFlash();
    audio?.playShatter();
    sceneManager.triggerShake(0.28, 0.44);

    this._spawnShatterDebris(victimPos, victimColor, dir, 30);
    this._spawnImpactSparks(impactPoint, attackerColor, 68);
    this._spawnDustPuff(victimPos.clone().setY(0.28), 22);
    this._spawnShockwave(victimPos.clone().setY(0.04), attackerColor);

    // Pause briefly to let impact register visually
    await this._runTween(0.24, () => {});

    // 4. Advance onto final destination square & reset pose
    const returnStartPos = attackerMesh.position.clone();
    await this._runTween(0.36, (t) => {
      const e = easeInOutCubic(t);
      attackerMesh.position.lerpVectors(returnStartPos, destPos, e);
      if (weaponRig) {
        weaponRig.rotation.x = THREE.MathUtils.lerp(-1.15, 0, e);
      }
      if (torsoRig) {
        torsoRig.rotation.x = THREE.MathUtils.lerp(torsoRig.rotation.x, 0, e);
        torsoRig.rotation.y = THREE.MathUtils.lerp(torsoRig.rotation.y, 0, e);
        torsoRig.position.y = THREE.MathUtils.lerp(torsoRig.position.y, torsoBaseY, e);
      }
      attackerMesh.rotation.y = targetYaw + shortestAngleDiff(targetYaw, baseYaw) * e;
    });

    attackerMesh.position.copy(destPos);
    attackerMesh.rotation.y = baseYaw;
    if (weaponRig) weaponRig.rotation.x = 0;
    if (torsoRig) {
      torsoRig.rotation.set(0, 0, 0);
      torsoRig.position.y = torsoBaseY;
    }
    audio?.playStoneThud(1.0);

    // 5. Restore player camera
    await sceneManager.restoreCamera(0.68);
  }

  /**
   * Spawn 25-35 irregular stone/obsidian debris chunks with physics & gradual dissolve after 2.5s.
   */
  _spawnShatterDebris(origin, victimColor, strikeDir, count = 30) {
    const isWhite = victimColor === 'w';
    const stoneTex = createPieceStoneTextureSet(victimColor);

    for (let i = 0; i < count; i++) {
      const isTrimShard = i % 5 === 0;
      const geo = this._rockGeos[i % this._rockGeos.length];

      const mat = new THREE.MeshStandardMaterial({
        map: isTrimShard ? null : stoneTex.map,
        bumpMap: isTrimShard ? null : stoneTex.bumpMap,
        bumpScale: 0.02,
        color: isTrimShard
          ? isWhite
            ? 0xd6a844
            : 0xdde5f2
          : isWhite
            ? 0xf6efe0
            : 0xd8dfec,
        roughness: isTrimShard ? 0.42 : 0.72,
        metalness: isTrimShard ? 0.80 : isWhite ? 0.02 : 0.06,
        envMapIntensity: 0.36,
        transparent: true,
        opacity: 1.0
      });

      const chunk = new THREE.Mesh(geo, mat);
      chunk.castShadow = true;
      chunk.receiveShadow = true;

      // Non-uniform jagged scaling
      const sx = 0.65 + Math.random() * 1.15;
      const sy = 0.55 + Math.random() * 1.05;
      const sz = 0.65 + Math.random() * 1.15;
      chunk.scale.set(sx, sy, sz);

      // Start scattered inside the piece's volume
      chunk.position.set(
        origin.x + (Math.random() - 0.5) * 0.55,
        0.22 + Math.random() * 1.75,
        origin.z + (Math.random() - 0.5) * 0.55
      );
      chunk.rotation.set(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2
      );

      // Outward radial blast + forward bias from the attacker's strike
      const radialAngle = Math.random() * Math.PI * 2;
      const radialSpeed = 2.1 + Math.random() * 4.4;
      const vx = Math.cos(radialAngle) * radialSpeed + strikeDir.x * (1.2 + Math.random() * 2.0);
      const vz = Math.sin(radialAngle) * radialSpeed + strikeDir.z * (1.2 + Math.random() * 2.0);
      const vy = 3.4 + Math.random() * 5.6;

      this.group.add(chunk);
      this._debrisChunks.push({
        mesh: chunk,
        baseScale: chunk.scale.clone(),
        vel: new THREE.Vector3(vx, vy, vz),
        angVel: new THREE.Vector3(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16
        ),
        radius: 0.11 * Math.max(sx, sy, sz),
        restitution: 0.36 + Math.random() * 0.18,
        age: 0,
        fadeStart: 2.5,
        totalLife: 3.65
      });
    }
  }

  _spawnImpactSparks(origin, attackerColor, count = 64) {
    const isWhite = attackerColor === 'w';
    const primary = isWhite ? new THREE.Color(0x74e8ff) : new THREE.Color(0xff6b2b);
    const secondary = isWhite ? new THREE.Color(0xffd66b) : new THREE.Color(0xff2e3d);

    for (let i = 0; i < count; i++) {
      const col = Math.random() > 0.45 ? primary : secondary;
      const mat = new THREE.SpriteMaterial({
        map: this._glowTex,
        color: col,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      const size = 0.14 + Math.random() * 0.24;
      sprite.scale.set(size, size, 1);
      sprite.position.copy(origin);

      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.2) * Math.PI * 0.85;
      const speed = 2.8 + Math.random() * 6.2;

      this.group.add(sprite);
      this._particles.push({
        sprite,
        vel: new THREE.Vector3(
          Math.cos(theta) * Math.cos(phi) * speed,
          Math.sin(phi) * speed + 2.2,
          Math.sin(theta) * Math.cos(phi) * speed
        ),
        gravity: -11.5,
        drag: 0.96,
        baseSize: size,
        age: 0,
        life: 0.48 + Math.random() * 0.55
      });
    }
  }

  _spawnDustPuff(origin, count = 10) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this._glowTex,
        color: 0x8b867d,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      const size = 0.28 + Math.random() * 0.38;
      sprite.scale.set(size, size, 1);
      sprite.position.set(
        origin.x + (Math.random() - 0.5) * 0.45,
        origin.y + Math.random() * 0.25,
        origin.z + (Math.random() - 0.5) * 0.45
      );

      const angle = Math.random() * Math.PI * 2;
      const speed = 0.6 + Math.random() * 1.9;

      this.group.add(sprite);
      this._particles.push({
        sprite,
        vel: new THREE.Vector3(
          Math.cos(angle) * speed,
          0.45 + Math.random() * 1.2,
          Math.sin(angle) * speed
        ),
        gravity: -0.6,
        drag: 0.92,
        baseSize: size,
        grow: 1.8,
        maxOpacity: 0.34,
        age: 0,
        life: 0.55 + Math.random() * 0.55
      });
    }
  }

  _spawnShockwave(origin, attackerColor) {
    const color = attackerColor === 'w' ? 0x74e8ff : 0xff4b2b;
    const geo = new THREE.RingGeometry(0.22, 0.38, 32);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(origin);
    this.group.add(ring);

    this._shockwaves.push({
      mesh: ring,
      age: 0,
      life: 0.46
    });
  }

  playPromotionBurst(origin, color) {
    this._spawnImpactSparks(origin.clone().setY(0.8), color, 45);
    this._spawnShockwave(origin.clone().setY(0.05), color);
  }

  hasActiveMotion() {
    return this._activeTweens.length > 0 || this._debrisChunks.length > 0;
  }

  update(rawDt) {
    const dt = Math.min(rawDt, 0.05);

    // 1. Update active animation tweens
    for (let i = this._activeTweens.length - 1; i >= 0; i--) {
      const tw = this._activeTweens[i];
      tw.elapsed += dt;
      const t = Math.min(1, tw.elapsed / tw.duration);
      tw.onUpdate(t, dt);
      if (t >= 1) {
        this._activeTweens.splice(i, 1);
        tw.resolve();
      }
    }

    // 2. Update shatter debris physics
    for (let i = this._debrisChunks.length - 1; i >= 0; i--) {
      const c = this._debrisChunks[i];
      c.age += dt;

      if (c.age >= c.totalLife) {
        this.group.remove(c.mesh);
        c.mesh.material.dispose();
        this._debrisChunks.splice(i, 1);
        continue;
      }

      // Gravity & integration
      c.vel.y += -21.0 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.angVel.x * dt;
      c.mesh.rotation.y += c.angVel.y * dt;
      c.mesh.rotation.z += c.angVel.z * dt;

      // Determine floor height: elevated chessboard slab vs chamber stone floor
      const onBoard = Math.abs(c.mesh.position.x) <= 6.45 && Math.abs(c.mesh.position.z) <= 6.45;
      const floorY = (onBoard ? BOARD_TOP_Y : -0.68) + c.radius;

      if (c.mesh.position.y < floorY) {
        c.mesh.position.y = floorY;
        if (Math.abs(c.vel.y) > 0.65) {
          c.vel.y = -c.vel.y * c.restitution;
          c.vel.x *= 0.72;
          c.vel.z *= 0.72;
          c.angVel.multiplyScalar(0.68);
        } else {
          c.vel.y = 0;
          c.vel.x *= 0.84;
          c.vel.z *= 0.84;
          c.angVel.multiplyScalar(0.8);
        }
      }

      // Gradually dissolve & fade out after 2.5 seconds
      if (c.age > c.fadeStart) {
        const fadeT = (c.age - c.fadeStart) / (c.totalLife - c.fadeStart);
        c.mesh.material.opacity = Math.max(0, 1 - fadeT);
        const shrink = 1 - fadeT * 0.35;
        c.mesh.scale.copy(c.baseScale).multiplyScalar(shrink);
      }
    }

    // 3. Update sparks & dust particles
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.group.remove(p.sprite);
        p.sprite.material.dispose();
        this._particles.splice(i, 1);
        continue;
      }

      const t = p.age / p.life;
      p.vel.y += p.gravity * dt;
      p.vel.multiplyScalar(Math.pow(p.drag, dt * 60));
      p.sprite.position.addScaledVector(p.vel, dt);

      if (p.sprite.position.y < 0.03) {
        p.sprite.position.y = 0.03;
        p.vel.y *= -0.3;
      }

      const maxOp = p.maxOpacity ?? 1.0;
      p.sprite.material.opacity = maxOp * (1 - t);
      const s = p.baseSize * (p.grow ? 1 + t * p.grow : 1 - t * 0.55);
      p.sprite.scale.set(s, s, 1);
    }

    // 4. Update shockwave rings
    for (let i = this._shockwaves.length - 1; i >= 0; i--) {
      const sw = this._shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.life) {
        this.group.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        sw.mesh.material.dispose();
        this._shockwaves.splice(i, 1);
        continue;
      }
      const t = easeOutQuad(sw.age / sw.life);
      const scale = 1 + t * 5.2;
      sw.mesh.scale.set(scale, scale, 1);
      sw.mesh.material.opacity = 0.9 * (1 - t);
    }
  }
}
