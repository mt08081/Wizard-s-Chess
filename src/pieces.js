import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createPieceStoneTextureSet, createPieceCrestTexture } from './textures.js';

const sharedMaterialCache = new Map();

function getSharedMaterials(color) {
  if (sharedMaterialCache.has(color)) return sharedMaterialCache.get(color);

  const isWhite = color === 'w';
  const stoneTex = createPieceStoneTextureSet(color);

  const stoneMat = new THREE.MeshStandardMaterial({
    map: stoneTex.map,
    bumpMap: stoneTex.bumpMap,
    bumpScale: isWhite ? 0.032 : 0.036,
    roughnessMap: stoneTex.roughnessMap,
    color: isWhite ? 0xf6efe0 : 0xd8dfec,
    roughness: 1.0, // Physical roughness driven directly by matte-satin roughnessMap (0.62-0.83)
    metalness: isWhite ? 0.02 : 0.06,
    envMapIntensity: isWhite ? 0.30 : 0.36
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: isWhite ? 0xd6a844 : 0xdde5f2,
    roughness: isWhite ? 0.44 : 0.38,
    metalness: isWhite ? 0.78 : 0.82,
    envMapIntensity: isWhite ? 0.55 : 0.65
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: isWhite ? 0xd4dce6 : 0xb8c5d8,
    roughness: isWhite ? 0.40 : 0.36,
    metalness: isWhite ? 0.80 : 0.84,
    envMapIntensity: isWhite ? 0.55 : 0.60
  });

  const darkAccentMat = new THREE.MeshStandardMaterial({
    color: isWhite ? 0x594b3b : 0x6e4e35,
    roughness: 0.76,
    metalness: 0.14,
    envMapIntensity: 0.25
  });

  const glowMat = new THREE.MeshStandardMaterial({
    color: isWhite ? 0x9ae8ff : 0xffc066,
    emissive: isWhite ? 0x5cd2ff : 0xff6e24,
    emissiveIntensity: isWhite ? 1.25 : 1.35,
    roughness: 0.24,
    metalness: 0.1
  });

  // Shared hover & selection material variants
  const hoverStone = stoneMat.clone();
  hoverStone.emissive.setHex(isWhite ? 0x3b7899 : 0x3d8db8);
  hoverStone.emissiveIntensity = isWhite ? 0.28 : 0.42;

  const hoverTrim = trimMat.clone();
  hoverTrim.emissive.setHex(0xdfb256);
  hoverTrim.emissiveIntensity = 0.40;

  const selectedStone = stoneMat.clone();
  selectedStone.emissive.setHex(0x3a9ec4);
  selectedStone.emissiveIntensity = 0.42;

  const selectedTrim = trimMat.clone();
  selectedTrim.emissive.setHex(0xffc95e);
  selectedTrim.emissiveIntensity = 0.62;

  const pack = {
    stoneMat,
    trimMat,
    steelMat,
    darkAccentMat,
    glowMat,
    hoverStone,
    hoverTrim,
    selectedStone,
    selectedTrim
  };
  sharedMaterialCache.set(color, pack);
  return pack;
}

/**
 * Merge all static descendant meshes of `rig` (excluding protected child rigs)
 * by material role into at most one Mesh per material role.
 */
function bakeRigMeshes(rig, protectedSet, mats) {
  const roleByMat = new Map([
    [mats.stoneMat, 'stone'],
    [mats.trimMat, 'trim'],
    [mats.steelMat, 'steel'],
    [mats.darkAccentMat, 'darkAccent'],
    [mats.glowMat, 'glow']
  ]);

  const matByRole = {
    stone: mats.stoneMat,
    trim: mats.trimMat,
    steel: mats.steelMat,
    darkAccent: mats.darkAccentMat,
    glow: mats.glowMat
  };

  rig.updateMatrixWorld(true);
  const rigInv = new THREE.Matrix4().copy(rig.matrixWorld).invert();
  const buckets = new Map();
  const toRemove = [];

  const collect = (node) => {
    for (const child of node.children) {
      if (protectedSet.has(child)) continue;
      if (child.isMesh) {
        const role = roleByMat.get(child.material) || 'stone';
        const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
        const localMat = rigInv.clone().multiply(child.matrixWorld);
        g.applyMatrix4(localMat);
        if (!g.attributes.normal) g.computeVertexNormals();
        for (const attr of Object.keys(g.attributes)) {
          if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
            g.deleteAttribute(attr);
          }
        }
        if (!g.attributes.uv) {
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        }
        if (!buckets.has(role)) buckets.set(role, []);
        buckets.get(role).push(g);
        child.geometry.dispose();
      } else {
        collect(child);
      }
      if (node === rig) {
        toRemove.push(child);
      }
    }
  };

  collect(rig);
  for (const child of toRemove) {
    rig.remove(child);
  }

  for (const [role, geos] of buckets.entries()) {
    const mergedGeo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!mergedGeo) continue;
    const mesh = new THREE.Mesh(mergedGeo, matByRole[role]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.matRole = role;
    rig.add(mesh);
  }
}

function createPedestal(mats, radius = 0.47, height = 0.28) {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(radius, 0.0),
    new THREE.Vector2(radius, height * 0.22),
    new THREE.Vector2(radius * 0.94, height * 0.34),
    new THREE.Vector2(radius * 0.87, height * 0.42),
    new THREE.Vector2(radius * 0.91, height * 0.54),
    new THREE.Vector2(radius * 0.88, height * 0.68),
    new THREE.Vector2(radius * 0.75, height * 0.88),
    new THREE.Vector2(radius * 0.71, height),
    new THREE.Vector2(0.0, height)
  ];
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 30), mats.stoneMat));

  // Outer lower metallic rim ring for crisp separation over light & dark tiles
  const baseTrim = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.97, 0.032, 12, 32),
    mats.trimMat
  );
  baseTrim.rotation.x = Math.PI / 2;
  baseTrim.position.y = 0.042;
  group.add(baseTrim);

  // Upper pedestal neck collar
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.78, 0.024, 12, 32),
    mats.trimMat
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = height * 0.82;
  group.add(ring);

  return group;
}

/**
 * Pawn: Armored foot soldier with helmet visor, kite shield, and short spear.
 */
function buildPawn(mats) {
  const root = new THREE.Group();
  root.add(createPedestal(mats, 0.38, 0.22));

  const torsoRig = new THREE.Group();
  torsoRig.position.y = 0.22;
  root.add(torsoRig);

  const bodyPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.31, 0.0),
    new THREE.Vector2(0.28, 0.25),
    new THREE.Vector2(0.22, 0.48),
    new THREE.Vector2(0.26, 0.68),
    new THREE.Vector2(0.18, 0.80),
    new THREE.Vector2(0.0, 0.80)
  ];
  torsoRig.add(new THREE.Mesh(new THREE.LatheGeometry(bodyPts, 28), mats.stoneMat));

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.07, 24), mats.trimMat);
  belt.position.y = 0.46;
  torsoRig.add(belt);

  // Sculpted neck gorget collar
  const gorget = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.026, 12, 28), mats.trimMat);
  gorget.rotation.x = Math.PI / 2;
  gorget.position.y = 0.80;
  torsoRig.add(gorget);

  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.125, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      mats.trimMat
    );
    pauldron.position.set(side * 0.24, 0.71, 0);
    pauldron.rotation.z = -side * 0.45;
    torsoRig.add(pauldron);
  }

  const helmGroup = new THREE.Group();
  helmGroup.position.y = 0.96;

  helmGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.165, 0.26, 24), mats.stoneMat));

  const helmCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
    mats.stoneMat
  );
  helmCrown.position.y = 0.125;
  helmGroup.add(helmCrown);

  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.2, 0.28), mats.trimMat);
  ridge.position.y = 0.13;
  helmGroup.add(ridge);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.13, 0.12), mats.steelMat);
  visor.position.set(0, -0.02, -0.11);
  helmGroup.add(visor);

  const eyeSlit = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.03), mats.glowMat);
  eyeSlit.position.set(0, 0.015, -0.165);
  helmGroup.add(eyeSlit);

  torsoRig.add(helmGroup);

  const shieldShape = new THREE.Shape();
  shieldShape.moveTo(0, 0.24);
  shieldShape.lineTo(0.16, 0.20);
  shieldShape.lineTo(0.14, -0.04);
  shieldShape.lineTo(0, -0.28);
  shieldShape.lineTo(-0.14, -0.04);
  shieldShape.lineTo(-0.16, 0.20);
  shieldShape.closePath();

  const shieldGeo = new THREE.ExtrudeGeometry(shieldShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 4,
    curveSegments: 12
  });
  shieldGeo.center();

  const shieldGroup = new THREE.Group();
  shieldGroup.position.set(-0.26, 0.54, -0.12);
  shieldGroup.rotation.y = 0.52;
  shieldGroup.add(new THREE.Mesh(shieldGeo, mats.stoneMat));

  const shieldBoss = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), mats.trimMat);
  shieldBoss.position.z = -0.04;
  shieldGroup.add(shieldBoss);

  shieldGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.42, 0.065), mats.trimMat));
  torsoRig.add(shieldGroup);

  const weaponRig = new THREE.Group();
  weaponRig.position.set(0.27, 0.56, -0.08);
  torsoRig.add(weaponRig);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 1.18, 12), mats.darkAccentMat);
  shaft.position.y = 0.24;
  weaponRig.add(shaft);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.06, 14), mats.trimMat);
  collar.position.y = 0.82;
  weaponRig.add(collar);

  const spearHead = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.26, 4), mats.steelMat);
  spearHead.position.y = 0.97;
  spearHead.rotation.y = Math.PI / 4;
  weaponRig.add(spearHead);

  return { root, torsoRig, weaponRig, badgeY: 2.02, scale: 0.78 };
}

/**
 * Rook: Fortified gothic battlement tower with corbels, 6 deep-cut crenellations, and arrow slits.
 */
function buildRook(mats) {
  const root = new THREE.Group();
  root.add(createPedestal(mats, 0.49, 0.28));

  const torsoRig = new THREE.Group();
  torsoRig.position.y = 0.28;
  root.add(torsoRig);

  const towerPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.36, 0.0),
    new THREE.Vector2(0.31, 0.96),
    new THREE.Vector2(0.42, 1.12),
    new THREE.Vector2(0.44, 1.30),
    new THREE.Vector2(0.30, 1.30),
    new THREE.Vector2(0.27, 1.12),
    new THREE.Vector2(0.0, 1.12)
  ];
  torsoRig.add(new THREE.Mesh(new THREE.LatheGeometry(towerPts, 32), mats.stoneMat));

  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const buttress = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.02, 0.14), mats.stoneMat);
    buttress.position.set(Math.cos(angle) * 0.34, 0.51, Math.sin(angle) * 0.34);
    buttress.rotation.y = -angle;
    torsoRig.add(buttress);

    const cardAngle = (i / 4) * Math.PI * 2;
    const slitGroup = new THREE.Group();
    slitGroup.position.set(Math.sin(cardAngle) * 0.32, 0.62, Math.cos(cardAngle) * 0.32);
    slitGroup.rotation.y = cardAngle;

    slitGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 0.04), mats.trimMat));

    const recess = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.05), mats.darkAccentMat);
    recess.position.z = 0.008;
    slitGroup.add(recess);

    torsoRig.add(slitGroup);
  }

  // 8 Corbels under the machicolated parapet overhang
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const corbel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.11), mats.stoneMat);
    corbel.position.set(Math.sin(a) * 0.35, 1.01, Math.cos(a) * 0.35);
    corbel.rotation.y = a;
    corbel.rotation.x = 0.25;
    torsoRig.add(corbel);
  }

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.034, 12, 32), mats.trimMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 1.14;
  torsoRig.add(band);

  // 6 bold, deep-cut crenellations for an unmistakable castle silhouette
  const merlonCount = 6;
  for (let i = 0; i < merlonCount; i++) {
    const a = (i / merlonCount) * Math.PI * 2;
    const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.28, 0.13), mats.stoneMat);
    merlon.position.set(Math.sin(a) * 0.36, 1.44, Math.cos(a) * 0.36);
    merlon.rotation.y = a;
    torsoRig.add(merlon);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.055, 0.15), mats.trimMat);
    cap.position.set(Math.sin(a) * 0.36, 1.59, Math.cos(a) * 0.36);
    cap.rotation.y = a;
    torsoRig.add(cap);
  }

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), mats.glowMat);
  core.position.y = 1.24;
  torsoRig.add(core);

  return { root, torsoRig, weaponRig: null, badgeY: 2.02, scale: 0.85 };
}

/**
 * Knight: Armored warhorse bust with dramatic plumed crest and sculpted mane.
 */
function buildKnight(mats) {
  const root = new THREE.Group();
  root.add(createPedestal(mats, 0.47, 0.28));

  const torsoRig = new THREE.Group();
  torsoRig.position.y = 0.28;
  root.add(torsoRig);

  const chestPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.34, 0.0),
    new THREE.Vector2(0.32, 0.22),
    new THREE.Vector2(0.28, 0.44),
    new THREE.Vector2(0.0, 0.44)
  ];
  torsoRig.add(new THREE.Mesh(new THREE.LatheGeometry(chestPts, 28), mats.stoneMat));

  const chestCollar = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.024, 12, 28), mats.trimMat);
  chestCollar.rotation.x = Math.PI / 2;
  chestCollar.position.y = 0.41;
  torsoRig.add(chestCollar);

  const chestMedallion = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), mats.trimMat);
  chestMedallion.position.set(0, 0.26, -0.31);
  torsoRig.add(chestMedallion);

  const horseShape = new THREE.Shape();
  horseShape.moveTo(-0.21, 0.30);
  horseShape.lineTo(0.17, 0.30);
  horseShape.quadraticCurveTo(0.24, 0.64, 0.15, 0.94);
  horseShape.lineTo(0.41, 0.80);
  horseShape.lineTo(0.46, 0.90);
  horseShape.lineTo(0.36, 1.07);
  horseShape.lineTo(0.16, 1.27);
  horseShape.lineTo(0.12, 1.45);
  horseShape.lineTo(0.02, 1.30);
  horseShape.quadraticCurveTo(-0.30, 1.07, -0.27, 0.60);
  horseShape.closePath();

  const horseGeo = new THREE.ExtrudeGeometry(horseShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.058,
    bevelSize: 0.048,
    bevelSegments: 4,
    curveSegments: 16
  });
  horseGeo.translate(0, 0, -0.12);
  horseGeo.rotateY(Math.PI / 2);
  torsoRig.add(new THREE.Mesh(horseGeo, mats.stoneMat));

  const chamfron = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.085), mats.steelMat);
  chamfron.position.set(0, 1.04, -0.25);
  chamfron.rotation.x = 0.62;
  torsoRig.add(chamfron);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 10), mats.glowMat);
    eye.position.set(side * 0.138, 1.09, -0.18);
    torsoRig.add(eye);
  }

  // 8 bold tapered mane plates along the crest
  for (let m = 0; m < 8; m++) {
    const t = m / 7;
    const width = 0.135 - t * 0.03;
    const maneSegment = new THREE.Mesh(new THREE.BoxGeometry(width, 0.105, 0.18), mats.trimMat);
    maneSegment.position.set(0, 1.24 - t * 0.66, 0.15 + Math.sin(t * Math.PI) * 0.14);
    maneSegment.rotation.x = -0.35 + t * 0.25;
    torsoRig.add(maneSegment);
  }

  const plumeShape = new THREE.Shape();
  plumeShape.moveTo(0, 0);
  plumeShape.quadraticCurveTo(-0.24, 0.32, -0.54, 0.17);
  plumeShape.quadraticCurveTo(-0.29, -0.02, -0.09, -0.10);
  plumeShape.closePath();

  const plumeGeo = new THREE.ExtrudeGeometry(plumeShape, {
    depth: 0.10,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 4,
    curveSegments: 14
  });
  plumeGeo.translate(0, 0, -0.05);
  plumeGeo.rotateY(Math.PI / 2);

  const plume = new THREE.Mesh(plumeGeo, mats.trimMat);
  plume.position.set(0, 1.37, 0.0);
  torsoRig.add(plume);

  const plumeSocket = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.045, 0.13, 16), mats.steelMat);
  plumeSocket.position.set(0, 1.32, -0.04);
  torsoRig.add(plumeSocket);

  return { root, torsoRig, weaponRig: null, badgeY: 1.98, scale: 0.85 };
}

/**
 * Bishop: Tall clerical figure with pointed miter hat, layered robes, and runic staff.
 */
function buildBishop(mats) {
  const root = new THREE.Group();
  root.add(createPedestal(mats, 0.43, 0.28));

  const torsoRig = new THREE.Group();
  torsoRig.position.y = 0.28;
  root.add(torsoRig);

  const robePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.28, 0.28),
    new THREE.Vector2(0.22, 0.65),
    new THREE.Vector2(0.25, 0.94),
    new THREE.Vector2(0.16, 1.12),
    new THREE.Vector2(0.0, 1.12)
  ];
  torsoRig.add(new THREE.Mesh(new THREE.LatheGeometry(robePts, 30), mats.stoneMat));

  const waistSash = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.028, 12, 28), mats.trimMat);
  waistSash.rotation.x = Math.PI / 2;
  waistSash.position.y = 0.65;
  torsoRig.add(waistSash);

  const stole = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.42), mats.trimMat);
  stole.position.y = 0.62;
  torsoRig.add(stole);

  const mantle = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.34, 24, 1, true), mats.stoneMat);
  mantle.position.y = 1.02;
  torsoRig.add(mantle);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 16), mats.stoneMat);
  head.position.y = 1.24;
  torsoRig.add(head);

  const miterBand = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.164, 0.08, 24), mats.trimMat);
  miterBand.position.y = 1.34;
  torsoRig.add(miterBand);

  for (const zDir of [-1, 1]) {
    const peak = new THREE.Mesh(new THREE.ConeGeometry(0.148, 0.52, 4), mats.stoneMat);
    peak.position.set(0, 1.60, zDir * 0.055);
    peak.rotation.y = Math.PI / 4;
    peak.rotation.x = zDir * -0.14;
    peak.scale.set(1.0, 1.0, 0.65);
    torsoRig.add(peak);
  }

  const miterOrb = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), mats.trimMat);
  miterOrb.position.set(0, 1.87, -0.02);
  torsoRig.add(miterOrb);

  const miterRib = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.34, 0.045), mats.trimMat);
  miterRib.position.set(0, 1.59, -0.095);
  miterRib.rotation.x = 0.14;
  torsoRig.add(miterRib);

  const foreheadRune = new THREE.Mesh(new THREE.OctahedronGeometry(0.052, 0), mats.glowMat);
  foreheadRune.position.set(0, 1.48, -0.135);
  torsoRig.add(foreheadRune);

  const weaponRig = new THREE.Group();
  weaponRig.position.set(0.33, 0.65, -0.06);
  torsoRig.add(weaponRig);

  const staffShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.72, 12), mats.darkAccentMat);
  staffShaft.position.y = 0.25;
  weaponRig.add(staffShaft);

  const finialRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 12, 24), mats.trimMat);
  finialRing.position.y = 1.22;
  weaponRig.add(finialRing);

  const finialRingCross = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 12, 24), mats.trimMat);
  finialRingCross.position.y = 1.22;
  finialRingCross.rotation.y = Math.PI / 2;
  weaponRig.add(finialRingCross);

  const staffCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), mats.glowMat);
  staffCrystal.position.y = 1.22;
  weaponRig.add(staffCrystal);

  return { root, torsoRig, weaponRig, badgeY: 2.34, scale: 0.85 };
}

/**
 * Queen: Crowned regal figure with flowing armored robes and an ornate scepter.
 */
function buildQueen(mats) {
  const root = new THREE.Group();
  root.add(createPedestal(mats, 0.50, 0.30));

  const torsoRig = new THREE.Group();
  torsoRig.position.y = 0.30;
  root.add(torsoRig);

  const gownPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.40, 0.0),
    new THREE.Vector2(0.32, 0.42),
    new THREE.Vector2(0.21, 0.85),
    new THREE.Vector2(0.26, 1.15),
    new THREE.Vector2(0.16, 1.34),
    new THREE.Vector2(0.0, 1.34)
  ];
  torsoRig.add(new THREE.Mesh(new THREE.LatheGeometry(gownPts, 32), mats.stoneMat));

  const girdle = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.032, 12, 32), mats.trimMat);
  girdle.rotation.x = Math.PI / 2;
  girdle.position.y = 0.85;
  torsoRig.add(girdle);

  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.135, 0.16, 18), mats.trimMat);
    pauldron.position.set(side * 0.25, 1.16, 0);
    pauldron.rotation.z = -side * 0.55;
    torsoRig.add(pauldron);
  }

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 22, 16), mats.stoneMat);
  head.position.y = 1.48;
  torsoRig.add(head);

  const diadem = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.175, 0.13, 28), mats.trimMat);
  diadem.position.y = 1.63;
  torsoRig.add(diadem);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const h = i % 2 === 0 ? 0.30 : 0.20;
    const sx = Math.cos(a) * 0.235;
    const sz = Math.sin(a) * 0.235;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.042, h, 6), mats.trimMat);
    spire.position.set(sx, 1.69 + h * 0.5, sz);
    torsoRig.add(spire);

    // Sculpted pearl finial atop each crown spire
    const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), mats.trimMat);
    pearl.position.set(sx, 1.69 + h + 0.015, sz);
    torsoRig.add(pearl);
  }

  const crownOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), mats.glowMat);
  crownOrb.position.y = 1.92;
  torsoRig.add(crownOrb);

  const weaponRig = new THREE.Group();
  weaponRig.position.set(0.34, 0.90, -0.08);
  weaponRig.rotation.z = -0.08;
  torsoRig.add(weaponRig);

  const scepterShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.45, 12), mats.trimMat);
  scepterShaft.position.y = 0.22;
  weaponRig.add(scepterShaft);

  const starburst = new THREE.Mesh(new THREE.OctahedronGeometry(0.10, 0), mats.glowMat);
  starburst.position.y = 1.02;
  weaponRig.add(starburst);

  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.02, 12, 24), mats.trimMat);
  halo.position.y = 1.02;
  weaponRig.add(halo);

  return { root, torsoRig, weaponRig, badgeY: 2.34, scale: 0.85 };
}

/**
 * King: Towering armored monarch with heavy spiked crown and broadsword planted in front.
 */
function buildKing(mats) {
  const root = new THREE.Group();
  root.add(createPedestal(mats, 0.54, 0.34));

  const torsoRig = new THREE.Group();
  torsoRig.position.y = 0.34;
  root.add(torsoRig);

  const armorPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.41, 0.0),
    new THREE.Vector2(0.34, 0.45),
    new THREE.Vector2(0.28, 0.90),
    new THREE.Vector2(0.35, 1.24),
    new THREE.Vector2(0.22, 1.42),
    new THREE.Vector2(0.0, 1.42)
  ];
  torsoRig.add(new THREE.Mesh(new THREE.LatheGeometry(armorPts, 32), mats.stoneMat));

  const waistBand = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.032, 12, 32), mats.trimMat);
  waistBand.rotation.x = Math.PI / 2;
  waistBand.position.y = 0.90;
  torsoRig.add(waistBand);

  const cloakShape = new THREE.Shape();
  cloakShape.moveTo(-0.28, 1.32);
  cloakShape.lineTo(0.28, 1.32);
  cloakShape.lineTo(0.42, 0.04);
  cloakShape.lineTo(-0.42, 0.04);
  cloakShape.closePath();

  const cloakGeo = new THREE.ExtrudeGeometry(cloakShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.022,
    bevelSegments: 4
  });
  const cloak = new THREE.Mesh(cloakGeo, mats.stoneMat);
  cloak.position.set(0, 0, 0.24);
  cloak.rotation.x = 0.08;
  torsoRig.add(cloak);

  for (const side of [-1, 1]) {
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.19, 0.31), mats.trimMat);
    p1.position.set(side * 0.36, 1.26, 0);
    p1.rotation.z = -side * 0.35;
    torsoRig.add(p1);
  }

  const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.19, 0.30, 24), mats.stoneMat);
  helm.position.y = 1.58;
  torsoRig.add(helm);

  const eyeSlit = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.035, 0.04), mats.glowMat);
  eyeSlit.position.set(0, 1.60, -0.17);
  torsoRig.add(eyeSlit);

  const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.205, 0.15, 28), mats.trimMat);
  crownBand.position.y = 1.77;
  torsoRig.add(crownBand);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.27, 6), mats.trimMat);
    spike.position.set(Math.cos(a) * 0.215, 1.94, Math.sin(a) * 0.215);
    torsoRig.add(spike);

    // Crown jewel studs around diadem band
    const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), mats.glowMat);
    stud.position.set(Math.cos(a) * 0.23, 1.77, Math.sin(a) * 0.23);
    torsoRig.add(stud);
  }

  // 4 Arched imperial crown straps meeting beneath the Royal Cross
  for (let i = 0; i < 2; i++) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.024, 10, 22, Math.PI), mats.trimMat);
    arch.position.y = 1.83;
    arch.rotation.y = (i * Math.PI) / 2;
    torsoRig.add(arch);
  }

  // Tall bold Royal Cross Finial
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.46, 0.075), mats.trimMat);
  crossV.position.y = 2.16;
  torsoRig.add(crossV);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.075), mats.trimMat);
  crossH.position.y = 2.22;
  torsoRig.add(crossH);

  const weaponRig = new THREE.Group();
  weaponRig.position.set(0, 1.12, -0.34);
  torsoRig.add(weaponRig);

  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.072, 0), mats.trimMat);
  pommel.position.y = 0.22;
  weaponRig.add(pommel);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.24, 12), mats.darkAccentMat);
  grip.position.y = 0.08;
  weaponRig.add(grip);

  const crossguard = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.062, 0.075), mats.trimMat);
  crossguard.position.y = -0.05;
  weaponRig.add(crossguard);

  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.94, 0.034), mats.steelMat);
  blade.position.y = -0.54;
  weaponRig.add(blade);

  const bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.078, 0.18, 4), mats.steelMat);
  bladeTip.position.y = -1.10;
  bladeTip.rotation.z = Math.PI;
  bladeTip.rotation.y = Math.PI / 4;
  bladeTip.scale.set(1.0, 1.0, 0.35);
  weaponRig.add(bladeTip);

  return { root, torsoRig, weaponRig, badgeY: 2.74, scale: 0.85 };
}

/**
 * Create a complete high-poly procedural 3D Gothic chess piece with merged sub-rig
 * geometries and an overhead tactical crest medallion for top-down visibility.
 * @param {'p'|'r'|'n'|'b'|'q'|'k'} type
 * @param {'w'|'b'} color
 */
export function createPieceMesh(type, color) {
  const mats = getSharedMaterials(color);

  let built;
  switch (type) {
    case 'p':
      built = buildPawn(mats);
      break;
    case 'r':
      built = buildRook(mats);
      break;
    case 'n':
      built = buildKnight(mats);
      break;
    case 'b':
      built = buildBishop(mats);
      break;
    case 'q':
      built = buildQueen(mats);
      break;
    case 'k':
      built = buildKing(mats);
      break;
    default:
      built = buildPawn(mats);
  }

  const { root, torsoRig, weaponRig, badgeY, scale } = built;

  if (weaponRig) {
    bakeRigMeshes(weaponRig, new Set(), mats);
  }
  if (torsoRig) {
    const protectedSet = new Set();
    if (weaponRig) protectedSet.add(weaponRig);
    bakeRigMeshes(torsoRig, protectedSet, mats);
  }
  {
    const protectedSet = new Set();
    if (torsoRig) protectedSet.add(torsoRig);
    bakeRigMeshes(root, protectedSet, mats);
  }

  if (scale !== 1.0) {
    root.scale.setScalar(scale);
  }

  const badgeMat = new THREE.MeshBasicMaterial({
    map: createPieceCrestTexture(type, color),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: true
  });
  const badgeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.96 / scale, 0.96 / scale), badgeMat);
  badgeMesh.rotation.x = -Math.PI / 2;
  badgeMesh.position.y = badgeY;
  badgeMesh.renderOrder = 10;
  badgeMesh.visible = false;
  badgeMesh.raycast = () => {};
  root.add(badgeMesh);

  const baseYaw = color === 'w' ? 0 : Math.PI;
  root.rotation.y = baseYaw;

  root.userData = {
    isPiece: true,
    type,
    color,
    baseYaw,
    torsoRig,
    weaponRig,
    badgeMesh,
    materials: mats
  };

  return root;
}

/**
 * Swap shared materials for hover/selection rim highlights without mutating other pieces.
 * @param {THREE.Group} pieceGroup
 * @param {'none'|'hover'|'selected'} state
 */
export function setPieceHighlight(pieceGroup, state = 'none') {
  const mats = pieceGroup?.userData?.materials;
  if (!mats) return;

  const stoneTarget =
    state === 'selected' ? mats.selectedStone : state === 'hover' ? mats.hoverStone : mats.stoneMat;
  const trimTarget =
    state === 'selected' ? mats.selectedTrim : state === 'hover' ? mats.hoverTrim : mats.trimMat;

  pieceGroup.traverse((child) => {
    if (!child.isMesh) return;
    if (child.userData.matRole === 'stone') {
      child.material = stoneTarget;
    } else if (child.userData.matRole === 'trim') {
      child.material = trimTarget;
    }
  });
}

/**
 * Update overhead tactical crest badges across all pieces on the board.
 * Rotates badges in-plane so chess glyphs always read upright to the viewer.
 */
export function updatePieceBadges(pieceMap, opacity, azimuthRad) {
  const visible = opacity > 0.02;
  for (const piece of pieceMap.values()) {
    const badge = piece.userData?.badgeMesh;
    if (!badge) continue;
    badge.visible = visible;
    if (visible) {
      badge.material.opacity = opacity;
      badge.rotation.z = azimuthRad - piece.rotation.y;
    }
  }
}
