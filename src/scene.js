import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createFlagstoneTextureSet, createSoftGlowTexture, createSunbeamTexture } from './textures.js';

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Safely merge an array of positioned Mesh descriptors ({ geo, matrix }) into a single BufferGeometry.
 */
function mergeBakedGeometries(items) {
  const normalized = [];
  for (const { geo, matrix } of items) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    // Ensure consistent attributes across all primitives before merge
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    normalized.push(g);
  }
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  return merged;
}

export class SceneManager {
  constructor(container) {
    this.container = container;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.quality = 'high'; // 'high' | 'performance'

    // Scene & atmospheric cathedral haze
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x161d2b);
    this.scene.fog = new THREE.FogExp2(0x161d2b, 0.0135);

    // Camera
    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.2, 110);
    this.camera.position.set(0, 12.2, 13.6);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Diffused sky-lit vaulted PMREM environment (natural ambient reflections with zero studio glare)
    this.envRT = this._createSubterraneanEnvironment();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.56;

    // Post-processing (half-res UnrealBloomPass with strict threshold so daylight on stone never washes out)
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    const bloomW = Math.max(1, Math.floor(width * 0.5));
    const bloomH = Math.max(1, Math.floor(height * 0.5));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(bloomW, bloomH),
      0.28,
      0.35,
      0.96
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.28;
    this.controls.rotateSpeed = 1.25;
    this.controls.zoomSpeed = 1.15;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 29;
    this.controls.minPolarAngle = 0.1;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    this.controls.enablePan = false;
    this.controls.target.set(0, 0.35, 0);
    this.controls.update();

    // Camera animation & shake state
    this._camAnim = null;
    this._savedCamState = null;
    this._combatLocked = false;
    this.menuIdleOrbit = true;
    this._menuOrbitAngle = 0.35;
    this._shakeState = { timeLeft: 0, duration: 0, intensity: 0 };
    this._shakeOffset = new THREE.Vector3();

    this.controls.addEventListener('start', () => {
      if (!this._combatLocked && this._camAnim) {
        this._camAnim.resolve?.();
        this._camAnim = null;
      }
    });

    this.brazierLights = [];
    this.fireSystems = [];
    this.dustSystem = null;
    this.oculusLight = null;
    this.lightShaftsGroup = null;
    this.lightShafts = [];
    this._shaftBaseDir = new THREE.Vector3(15, -25, -9).normalize();
    this._shaftDown = new THREE.Vector3(0, -1, 0);
    this._shaftDir = new THREE.Vector3();
    this._shaftQuat = new THREE.Quaternion();
    this._shaftSpinQuat = new THREE.Quaternion();
    this._shaftYAxis = new THREE.Vector3(0, 1, 0);

    this._buildLighting();
    this._buildChamber();
    this._buildBraziers();
    this._buildDustMotes();
    this._buildLightShafts();

    this._onResize = this._handleResize.bind(this);
    window.addEventListener('resize', this._onResize);
  }

  requestShadowUpdate() {
    this.renderer.shadowMap.needsUpdate = true;
  }

  setMenuIdleOrbit(enabled) {
    this.menuIdleOrbit = Boolean(enabled);
  }

  _createSubterraneanEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();

    const domeGeo = new THREE.SphereGeometry(20, 20, 14);
    const domeMat = new THREE.MeshBasicMaterial({ color: 0x344662, side: THREE.BackSide });
    envScene.add(new THREE.Mesh(domeGeo, domeMat));

    // Warm sandstone floor bounce hemisphere
    const floorCapGeo = new THREE.CircleGeometry(14, 24);
    const floorCapMat = new THREE.MeshBasicMaterial({ color: 0x4d3f30, side: THREE.DoubleSide });
    const floorCap = new THREE.Mesh(floorCapGeo, floorCapMat);
    floorCap.position.set(0, -10, 0);
    floorCap.rotation.x = Math.PI / 2;
    envScene.add(floorCap);

    // Wide diffused clerestory skylight cap (heavily pre-blurred so zero harsh glare)
    const zenithGeo = new THREE.CircleGeometry(11, 24);
    const zenithMat = new THREE.MeshBasicMaterial({ color: 0xaec6e6, side: THREE.DoubleSide });
    const zenith = new THREE.Mesh(zenithGeo, zenithMat);
    zenith.position.set(-3, 12, 2);
    zenith.lookAt(0, 0, 0);
    envScene.add(zenith);

    // Subtle warm corner torch bounce
    const discGeo = new THREE.CircleGeometry(3.4, 16);
    const warmMat = new THREE.MeshBasicMaterial({ color: 0xa46534, side: THREE.DoubleSide });
    const corners = [
      [-9, 1.5, -9],
      [9, 1.5, -9],
      [-9, 1.5, 9],
      [9, 1.5, 9]
    ];
    for (const [x, y, z] of corners) {
      const disc = new THREE.Mesh(discGeo, warmMat);
      disc.position.set(x, y, z);
      disc.lookAt(0, 0, 0);
      envScene.add(disc);
    }

    const rt = pmrem.fromScene(envScene, 0.14);
    domeGeo.dispose();
    domeMat.dispose();
    floorCapGeo.dispose();
    floorCapMat.dispose();
    discGeo.dispose();
    warmMat.dispose();
    zenithGeo.dispose();
    zenithMat.dispose();
    pmrem.dispose();
    return rt;
  }

  setQuality(mode = 'high') {
    this.quality = mode === 'performance' ? 'performance' : 'high';
    const isPerf = this.quality === 'performance';
    this.renderer.setPixelRatio(isPerf ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.bloomPass.enabled = !isPerf;
    if (this.dustSystem) {
      this.dustSystem.points.visible = !isPerf;
    }
    if (this.lightShaftsGroup) {
      this.lightShaftsGroup.visible = !isPerf;
    }
    for (const sys of this.fireSystems) {
      sys.activeCount = isPerf ? 22 : sys.maxCount;
      sys.geo.setDrawRange(0, sys.activeCount);
    }
    this._handleResize();
    this.requestShadowUpdate();
  }

  getCameraPolarAngle() {
    return this.controls.getPolarAngle();
  }

  getCameraAzimuthAngle() {
    return this.controls.getAzimuthalAngle();
  }

  _buildLighting() {
    // Flooded sky/stone ambient bounce across the grand chamber
    const hemi = new THREE.HemisphereLight(0xc2d8f5, 0x4f4032, 1.38);
    this.scene.add(hemi);

    // Warm clerestory sunlight key light streaming down from high side-angle
    this.moonLight = new THREE.DirectionalLight(0xfff1d8, 2.45);
    this.moonLight.position.set(-15, 25, 9);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(1024, 1024);
    this.moonLight.shadow.camera.near = 2;
    this.moonLight.shadow.camera.far = 56;
    const d = 9.6;
    this.moonLight.shadow.camera.left = -d;
    this.moonLight.shadow.camera.right = d;
    this.moonLight.shadow.camera.top = d;
    this.moonLight.shadow.camera.bottom = -d;
    this.moonLight.shadow.bias = -0.0004;
    this.moonLight.shadow.normalBias = 0.025;
    this.scene.add(this.moonLight);

    // Opposite cool sky-window bounce so Black's army is crisply sculpted from every angle
    const skyBounce = new THREE.DirectionalLight(0xc0d8f8, 1.05);
    skyBounce.position.set(16, 17, -11);
    this.scene.add(skyBounce);

    // Soft overhead oculus skylight pool sweeping gently over the arena
    this.oculusLight = new THREE.SpotLight(0xfff4e0, 58, 46, Math.PI / 4.2, 0.9, 1.15);
    this.oculusLight.position.set(-2, 22, 1);
    this.oculusLight.target.position.set(0, 0, 0);
    this.scene.add(this.oculusLight);
    this.scene.add(this.oculusLight.target);
  }

  _buildChamber() {
    const flagstone = createFlagstoneTextureSet();

    const floorMat = new THREE.MeshStandardMaterial({
      map: flagstone.map,
      bumpMap: flagstone.bumpMap,
      bumpScale: 0.06,
      roughnessMap: flagstone.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.22
    });

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(78, 78), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.68;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Batched dais geometry
    const daisMat = new THREE.MeshStandardMaterial({
      color: 0x2d3444,
      bumpMap: flagstone.bumpMap,
      bumpScale: 0.03,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.25
    });

    const lowerDaisGeo = new THREE.CylinderGeometry(10.6, 11.4, 0.22, 8);
    const upperDaisGeo = new THREE.CylinderGeometry(9.2, 9.8, 0.2, 8);
    const daisMerged = mergeBakedGeometries([
      {
        geo: lowerDaisGeo,
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0, -0.57, 0),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 8, 0)),
          new THREE.Vector3(1, 1, 1)
        )
      },
      {
        geo: upperDaisGeo,
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0, -0.37, 0),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 8, 0)),
          new THREE.Vector3(1, 1, 1)
        )
      }
    ]);
    lowerDaisGeo.dispose();
    upperDaisGeo.dispose();

    const daisMesh = new THREE.Mesh(daisMerged, daisMat);
    daisMesh.receiveShadow = true;
    this.scene.add(daisMesh);

    // Batched Ancient Gothic Colonnade & Overhead Vault Ribs
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x3d4659,
      bumpMap: flagstone.bumpMap,
      bumpScale: 0.04,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.25
    });
    const trimStoneMat = new THREE.MeshStandardMaterial({
      color: 0x4f5a70,
      roughness: 0.84,
      metalness: 0.06,
      envMapIntensity: 0.28
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x1e2534,
      roughness: 0.92,
      metalness: 0.04
    });

    const pillarCount = 10;
    const radius = 16.5;
    const pillarPositions = [];

    const pillarBatch = [];
    const trimBatch = [];
    const wallBatch = [];

    const plinthGeo = new THREE.BoxGeometry(2.1, 0.75, 2.1);
    const moldingGeo = new THREE.BoxGeometry(1.75, 0.4, 1.75);
    const shaftGeo = new THREE.CylinderGeometry(0.62, 0.72, 12.2, 12);
    const ribGeo = new THREE.CylinderGeometry(0.14, 0.15, 12.0, 8);
    const capGeo = new THREE.CylinderGeometry(1.12, 0.68, 0.95, 8);
    const abacusGeo = new THREE.BoxGeometry(2.3, 0.38, 2.3);

    const dummy = new THREE.Object3D();
    const child = new THREE.Object3D();

    for (let i = 0; i < pillarCount; i++) {
      const angle = (i / pillarCount) * Math.PI * 2 + Math.PI / 10;
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      pillarPositions.push(new THREE.Vector3(px, 0, pz));

      dummy.position.set(px, -0.68, pz);
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();

      const pushBaked = (batch, geo, x, y, z, ry = 0) => {
        child.position.set(x, y, z);
        child.rotation.set(0, ry, 0);
        child.scale.set(1, 1, 1);
        child.updateMatrix();
        const m = dummy.matrix.clone().multiply(child.matrix);
        batch.push({ geo, matrix: m });
      };

      pushBaked(trimBatch, plinthGeo, 0, 0.375, 0);
      pushBaked(pillarBatch, moldingGeo, 0, 0.95, 0);
      pushBaked(pillarBatch, shaftGeo, 0, 7.25, 0);
      for (let r = 0; r < 4; r++) {
        const ra = (r / 4) * Math.PI * 2;
        pushBaked(trimBatch, ribGeo, Math.cos(ra) * 0.64, 7.2, Math.sin(ra) * 0.64);
      }
      pushBaked(trimBatch, capGeo, 0, 13.7, 0, Math.PI / 8);
      pushBaked(trimBatch, abacusGeo, 0, 14.35, 0);
    }

    for (let i = 0; i < pillarCount; i++) {
      const pA = pillarPositions[i];
      const pB = pillarPositions[(i + 1) % pillarCount];
      const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
      const span = pA.distanceTo(pB);
      const rotY = Math.atan2(pB.x - pA.x, pB.z - pA.z);

      const wallGeo = new THREE.BoxGeometry(0.9, 6.2, span);
      dummy.position.set(mid.x * 1.12, 2.4, mid.z * 1.12);
      dummy.rotation.set(0, rotY, 0);
      dummy.updateMatrix();
      wallBatch.push({ geo: wallGeo, matrix: dummy.matrix.clone() });

      const beamGeo = new THREE.BoxGeometry(0.85, 1.1, span);
      dummy.position.set(mid.x, 14.1, mid.z);
      dummy.rotation.set(0, rotY, 0);
      dummy.updateMatrix();
      trimBatch.push({ geo: beamGeo, matrix: dummy.matrix.clone() });
    }

    const pillarMesh = new THREE.Mesh(mergeBakedGeometries(pillarBatch), pillarMat);
    pillarMesh.receiveShadow = true;
    this.scene.add(pillarMesh);

    const trimMesh = new THREE.Mesh(mergeBakedGeometries(trimBatch), trimStoneMat);
    trimMesh.receiveShadow = true;
    this.scene.add(trimMesh);

    const wallMesh = new THREE.Mesh(mergeBakedGeometries(wallBatch), wallMat);
    this.scene.add(wallMesh);

    [plinthGeo, moldingGeo, shaftGeo, ribGeo, capGeo, abacusGeo].forEach((g) => g.dispose());
    for (const item of wallBatch) item.geo.dispose();
  }

  _buildBraziers() {
    const glowTex = createSoftGlowTexture();
    const coords = [
      [-7.45, -7.45],
      [7.45, -7.45],
      [-7.45, 7.45],
      [7.45, 7.45]
    ];

    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x222630,
      roughness: 0.48,
      metalness: 0.80
    });
    const bronzeTrimMat = new THREE.MeshStandardMaterial({
      color: 0x99733f,
      roughness: 0.34,
      metalness: 0.86
    });
    const emberMat = new THREE.MeshStandardMaterial({
      color: 0x3b1206,
      emissive: 0xff4a12,
      emissiveIntensity: 2.1,
      roughness: 0.8
    });

    const padGeo = new THREE.CylinderGeometry(0.85, 1.0, 0.2, 8);
    const legGeo = new THREE.CylinderGeometry(0.06, 0.085, 1.35, 8);
    const collarGeo = new THREE.TorusGeometry(0.4, 0.045, 8, 16);
    const bowlProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.32, 0.04),
      new THREE.Vector2(0.62, 0.22),
      new THREE.Vector2(0.76, 0.42),
      new THREE.Vector2(0.68, 0.46),
      new THREE.Vector2(0.52, 0.24),
      new THREE.Vector2(0.0, 0.16)
    ];
    const bowlGeo = new THREE.LatheGeometry(bowlProfile, 12);
    const rimGeo = new THREE.TorusGeometry(0.72, 0.045, 8, 16);
    const coalGeo = new THREE.SphereGeometry(0.5, 10, 6);

    const ironBatch = [];
    const bronzeBatch = [];
    const coalBatch = [];

    const parentObj = new THREE.Object3D();
    const childObj = new THREE.Object3D();

    coords.forEach(([bx, bz], idx) => {
      parentObj.position.set(bx, -0.68, bz);
      parentObj.rotation.set(0, 0, 0);
      parentObj.scale.set(1, 1, 1);
      parentObj.updateMatrix();

      const addPart = (batch, geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
        childObj.position.set(x, y, z);
        childObj.rotation.set(rx, ry, rz);
        childObj.scale.set(sx, sy, sz);
        childObj.updateMatrix();
        batch.push({ geo, matrix: parentObj.matrix.clone().multiply(childObj.matrix) });
      };

      addPart(ironBatch, padGeo, 0, 0.1, 0);
      for (let l = 0; l < 3; l++) {
        const a = (l / 3) * Math.PI * 2 + Math.PI / 6;
        addPart(
          ironBatch,
          legGeo,
          Math.cos(a) * 0.44,
          0.78,
          Math.sin(a) * 0.44,
          -Math.sin(a) * 0.18,
          0,
          Math.cos(a) * 0.18
        );
      }
      addPart(bronzeBatch, collarGeo, 0, 0.82, 0, Math.PI / 2, 0, 0);
      addPart(ironBatch, bowlGeo, 0, 1.28, 0);
      addPart(bronzeBatch, rimGeo, 0, 1.72, 0, Math.PI / 2, 0, 0);
      addPart(coalBatch, coalGeo, 0, 1.66, 0, 0, 0, 0, 1.0, 0.38, 1.0);

      // Warm flickering PointLight
      const light = new THREE.PointLight(0xff8230, 14.5, 21, 1.85);
      light.position.set(bx, 1.38, bz);
      this.scene.add(light);
      this.brazierLights.push({
        light,
        basePos: new THREE.Vector3(bx, 1.38, bz),
        phase: idx * 1.73
      });

      // Rising fire & ember particles
      const maxCount = 42;
      const positions = new Float32Array(maxCount * 3);
      const colors = new Float32Array(maxCount * 3);
      const meta = [];

      for (let p = 0; p < maxCount; p++) {
        meta.push({
          age: Math.random(),
          speed: 0.75 + Math.random() * 0.85,
          angle: Math.random() * Math.PI * 2,
          radius: Math.random() * 0.36,
          spin: (Math.random() - 0.5) * 3.5,
          isEmber: p > maxCount * 0.72
        });
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      const mat = new THREE.PointsMaterial({
        size: 0.56,
        map: glowTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });

      const points = new THREE.Points(geo, mat);
      points.position.set(bx, 1.05, bz);
      points.frustumCulled = false;
      this.scene.add(points);
      this.fireSystems.push({ points, geo, meta, maxCount, activeCount: maxCount });
    });

    const ironMesh = new THREE.Mesh(mergeBakedGeometries(ironBatch), ironMat);
    ironMesh.receiveShadow = true;
    this.scene.add(ironMesh);

    const bronzeMesh = new THREE.Mesh(mergeBakedGeometries(bronzeBatch), bronzeTrimMat);
    this.scene.add(bronzeMesh);

    const coalMesh = new THREE.Mesh(mergeBakedGeometries(coalBatch), emberMat);
    this.scene.add(coalMesh);

    [padGeo, legGeo, collarGeo, bowlGeo, rimGeo, coalGeo].forEach((g) => g.dispose());
  }

  _buildDustMotes() {
    const glowTex = createSoftGlowTexture();
    const count = 220;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const seeds = [];

    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 32;
      const y = 0.25 + Math.random() * 11.5;
      const z = (Math.random() - 0.5) * 32;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      const warm = Math.random() > 0.6;
      colors[i * 3] = warm ? 0.95 : 0.55;
      colors[i * 3 + 1] = warm ? 0.78 : 0.75;
      colors[i * 3 + 2] = warm ? 0.45 : 0.98;

      seeds.push({
        bx: x,
        by: y,
        bz: z,
        phase: Math.random() * Math.PI * 2,
        speed: 0.18 + Math.random() * 0.35,
        amp: 0.25 + Math.random() * 0.55
      });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.13,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.dustSystem = { points, geo, seeds, count };
  }

  _buildLightShafts() {
    const beamTex = createSunbeamTexture();
    this.lightShaftsGroup = new THREE.Group();
    this.lightShafts = [];

    const baseMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: 0xffecc9,
      transparent: true,
      opacity: 0.06,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    const beamGeo = new THREE.CylinderGeometry(2.2, 5.4, 28, 16, 1, true);
    const beamConfigs = [
      { pos: [-4.6, 9.6, 2.0], scale: 1.0, baseOpacity: 0.068, phase: 0.0, speed: 0.24, driftX: 2.3, driftZ: 2.0, sway: 0.055 },
      { pos: [-8.0, 10.2, -3.2], scale: 0.88, baseOpacity: 0.056, phase: 2.15, speed: 0.19, driftX: 2.1, driftZ: 2.5, sway: 0.05 },
      { pos: [-1.0, 9.8, 4.6], scale: 0.84, baseOpacity: 0.062, phase: 4.3, speed: 0.28, driftX: 2.5, driftZ: 2.1, sway: 0.06 }
    ];

    // Tilt shafts along the clerestory sunlight direction (-15, 25, 9) -> (0, 0, 0)
    const quat = new THREE.Quaternion().setFromUnitVectors(this._shaftDown, this._shaftBaseDir);

    beamConfigs.forEach((cfg, idx) => {
      const mat = idx === 0 ? baseMat : baseMat.clone();
      mat.opacity = cfg.baseOpacity;

      const shaft = new THREE.Mesh(beamGeo, mat);
      shaft.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      shaft.quaternion.copy(quat);
      shaft.scale.setScalar(cfg.scale);
      this.lightShaftsGroup.add(shaft);

      this.lightShafts.push({
        mesh: shaft,
        mat,
        basePos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        baseOpacity: cfg.baseOpacity,
        phase: cfg.phase,
        speed: cfg.speed,
        driftX: cfg.driftX,
        driftZ: cfg.driftZ,
        sway: cfg.sway
      });
    });

    this.scene.add(this.lightShaftsGroup);
  }

  /**
   * Smoothly transition camera to one of the 3 tactical presets.
   * @param {'1'|'2'|'3'} presetId
   * @param {'w'|'b'} perspective
   */
  setPreset(presetId = '1', perspective = 'w') {
    if (this._combatLocked) return Promise.resolve();
    const sign = perspective === 'b' ? -1 : 1;
    let toPos;
    let toTarget;

    if (presetId === '2') {
      // Top-down tactical view with subtle ~83-degree tilt so pieces & crests remain legible
      toPos = new THREE.Vector3(0, 19.2, sign * 2.2);
      toTarget = new THREE.Vector3(0, 0, 0);
    } else if (presetId === '3') {
      // Cinematic low angle
      toPos = new THREE.Vector3(9.4 * sign, 4.3, 10.6 * sign);
      toTarget = new THREE.Vector3(0, 0.95, 0);
    } else {
      // Player View (default)
      toPos = new THREE.Vector3(0, 18, 13.6 * sign);
      toTarget = new THREE.Vector3(0, 0.35, 0);
    }

    return this._animateCamera(toPos, toTarget, 0.72, easeOutCubic);
  }

  focusOnCombat(attackerPos, targetPos, duration = 0.52) {
    this._savedCamState = {
      position: this.camera.position.clone(),
      target: this.controls.target.clone()
    };
    this._combatLocked = true;
    this.controls.enabled = false;

    const dir = new THREE.Vector3().subVectors(targetPos, attackerPos);
    dir.y = 0;
    if (dir.lengthSq() < 0.001) dir.set(0, 0, -1);
    dir.normalize();

    const perpA = new THREE.Vector3(-dir.z, 0, dir.x);
    const perpB = perpA.clone().negate();
    const toCam = new THREE.Vector3().subVectors(this.camera.position, targetPos);
    const side = perpA.dot(toCam) >= perpB.dot(toCam) ? perpA : perpB;

    const focusTarget = new THREE.Vector3().lerpVectors(attackerPos, targetPos, 0.66);
    focusTarget.y = 0.95;

    const camOffset = side.multiplyScalar(4.6).addScaledVector(dir, -2.5);
    camOffset.y = 2.85;

    const destCamPos = focusTarget.clone().add(camOffset);
    destCamPos.x = THREE.MathUtils.clamp(destCamPos.x, -12.5, 12.5);
    destCamPos.z = THREE.MathUtils.clamp(destCamPos.z, -12.5, 12.5);

    return this._animateCamera(destCamPos, focusTarget, duration, easeInOutCubic);
  }

  async restoreCamera(duration = 0.68) {
    if (!this._savedCamState) {
      this._combatLocked = false;
      this.controls.enabled = true;
      return;
    }
    const { position, target } = this._savedCamState;
    this._savedCamState = null;
    await this._animateCamera(position, target, duration, easeInOutCubic);
    this._combatLocked = false;
    this.controls.enabled = true;
  }

  _animateCamera(toPos, toTarget, duration, easingFn) {
    if (this._camAnim?.resolve) {
      this._camAnim.resolve();
    }
    return new Promise((resolve) => {
      this._camAnim = {
        fromPos: this.camera.position.clone(),
        fromTarget: this.controls.target.clone(),
        toPos: toPos.clone(),
        toTarget: toTarget.clone(),
        elapsed: 0,
        duration: Math.max(0.05, duration),
        easingFn,
        resolve
      };
    });
  }

  triggerShake(intensity = 0.24, duration = 0.36) {
    this._shakeState.intensity = Math.max(this._shakeState.intensity, intensity);
    this._shakeState.duration = duration;
    this._shakeState.timeLeft = duration;
  }

  update(dt, elapsed) {
    // 1. Flicker brazier lights
    for (const b of this.brazierLights) {
      const f1 = Math.sin(elapsed * 7.3 + b.phase);
      const f2 = Math.sin(elapsed * 13.7 + b.phase * 1.9);
      const f3 = Math.cos(elapsed * 21.1 + b.phase * 0.7);
      const flicker = f1 * 0.5 + f2 * 0.35 + f3 * 0.15;
      b.light.intensity = 14.5 + flicker * 3.0;
      b.light.position.x = b.basePos.x + f2 * 0.04;
      b.light.position.y = b.basePos.y + flicker * 0.05;
      b.light.position.z = b.basePos.z + f3 * 0.04;
    }

    // 2. Animate brazier fire & rising embers
    for (const sys of this.fireSystems) {
      const posAttr = sys.geo.attributes.position;
      const colAttr = sys.geo.attributes.color;
      for (let i = 0; i < sys.activeCount; i++) {
        const m = sys.meta[i];
        m.age += dt * m.speed;
        if (m.age >= 1) {
          m.age -= 1;
          m.angle = Math.random() * Math.PI * 2;
          m.radius = Math.random() * (m.isEmber ? 0.42 : 0.32);
        }

        const t = m.age;
        const height = m.isEmber ? 2.6 : 1.55;
        const taper = m.isEmber ? 1.0 + t * 0.5 : 1.0 - t * 0.78;
        const swirl = m.angle + t * m.spin + Math.sin(elapsed * 3.5 + i) * 0.35;

        const px = Math.cos(swirl) * m.radius * taper;
        const py = t * height;
        const pz = Math.sin(swirl) * m.radius * taper;
        posAttr.setXYZ(i, px, py, pz);

        const fade = Math.sin(Math.min(1, t) * Math.PI);
        const r = (1.0 - t * 0.2) * fade;
        const g = Math.max(0, (0.78 - t * 0.72)) * fade;
        const b = Math.max(0, (0.32 - t * 0.55)) * fade;
        colAttr.setXYZ(i, r * 1.4, g * 1.15, b);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }

    // 3. Ambient drifting dust motes (skipped in performance mode)
    if (this.dustSystem && this.dustSystem.points.visible) {
      const posAttr = this.dustSystem.geo.attributes.position;
      for (let i = 0; i < this.dustSystem.count; i++) {
        const s = this.dustSystem.seeds[i];
        const x = s.bx + Math.sin(elapsed * s.speed + s.phase) * s.amp;
        const y = s.by + Math.cos(elapsed * s.speed * 0.8 + s.phase * 1.3) * (s.amp * 0.65);
        const z = s.bz + Math.sin(elapsed * s.speed * 0.7 + s.phase * 0.6) * s.amp;
        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;
    }

    // 3b. Dynamic overhead oculus skylight pool & swaying volumetric shafts
    if (this.oculusLight) {
      const tx = Math.sin(elapsed * 0.24) * 4.2 + Math.cos(elapsed * 0.13) * 1.4;
      const tz = Math.cos(elapsed * 0.19) * 4.2 + Math.sin(elapsed * 0.11) * 1.2;
      this.oculusLight.target.position.set(tx, 0, tz);
      this.oculusLight.target.updateMatrixWorld();
      this.oculusLight.position.set(
        -2 + Math.sin(elapsed * 0.18) * 2.6,
        22,
        1 + Math.cos(elapsed * 0.15) * 2.4
      );
      this.oculusLight.intensity = 58 + Math.sin(elapsed * 0.42) * 12 + Math.sin(elapsed * 0.91) * 5;
    }

    if (this.moonLight) {
      this.moonLight.intensity = 2.45 + Math.sin(elapsed * 0.33) * 0.20 + Math.cos(elapsed * 0.71) * 0.08;
    }

    if (this.lightShaftsGroup && this.lightShaftsGroup.visible) {
      for (const s of this.lightShafts) {
        s.mesh.position.x = s.basePos.x + Math.sin(elapsed * s.speed + s.phase) * s.driftX;
        s.mesh.position.z = s.basePos.z + Math.cos(elapsed * s.speed * 0.82 + s.phase * 1.3) * s.driftZ;

        this._shaftDir.copy(this._shaftBaseDir);
        this._shaftDir.x += Math.sin(elapsed * s.speed * 0.9 + s.phase) * s.sway;
        this._shaftDir.z += Math.cos(elapsed * s.speed * 0.75 + s.phase * 1.2) * s.sway;
        this._shaftDir.normalize();

        this._shaftQuat.setFromUnitVectors(this._shaftDown, this._shaftDir);
        this._shaftSpinQuat.setFromAxisAngle(this._shaftYAxis, elapsed * 0.08 + s.phase);
        s.mesh.quaternion.copy(this._shaftQuat).multiply(this._shaftSpinQuat);

        s.mat.opacity = s.baseOpacity * (0.58 + 0.42 * (0.5 + 0.5 * Math.sin(elapsed * (s.speed * 1.65) + s.phase)));
      }
    }

    // 4. Camera animation, menu idle orbit, or OrbitControls damping
    if (this._camAnim) {
      const anim = this._camAnim;
      anim.elapsed += dt;
      const rawT = Math.min(1, anim.elapsed / anim.duration);
      const t = anim.easingFn(rawT);

      this.camera.position.lerpVectors(anim.fromPos, anim.toPos, t);
      this.controls.target.lerpVectors(anim.fromTarget, anim.toTarget, t);
      this.controls.update();

      if (rawT >= 1) {
        const done = anim.resolve;
        this._camAnim = null;
        done?.();
      }
    } else if (this.menuIdleOrbit) {
      this._menuOrbitAngle += dt * 0.075;
      const radius = 16.4;
      const cx = Math.sin(this._menuOrbitAngle) * radius;
      const cz = Math.cos(this._menuOrbitAngle) * radius;
      this.camera.position.set(cx, 11.4, cz);

      // Shift look target slightly screen-left so the live chessboard sits cleanly right of the Chamber panel
      const forward = new THREE.Vector3(-cx, 0, -cz).normalize();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      this.controls.target.copy(right).multiplyScalar(-1.8).setY(0.35);
      this.controls.update();
    } else {
      this.controls.update();
    }

    // 5. Micro-camera shake (applied temporarily for rendering so OrbitControls never drifts)
    let shook = false;
    if (this._shakeState.timeLeft > 0) {
      this._shakeState.timeLeft = Math.max(0, this._shakeState.timeLeft - dt);
      const decay = this._shakeState.timeLeft / this._shakeState.duration;
      const mag = this._shakeState.intensity * decay * decay;
      this._shakeOffset.set(
        (Math.random() - 0.5) * 2 * mag,
        (Math.random() - 0.5) * 1.6 * mag,
        (Math.random() - 0.5) * 2 * mag
      );
      this.camera.position.add(this._shakeOffset);
      shook = true;
      if (this._shakeState.timeLeft === 0) {
        this._shakeState.intensity = 0;
      }
    }

    if (this.quality === 'performance') {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }

    if (shook) {
      this.camera.position.sub(this._shakeOffset);
    }
  }

  _handleResize() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(
      Math.max(1, Math.floor(width * 0.5)),
      Math.max(1, Math.floor(height * 0.5))
    );
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.envRT?.dispose();
    this.controls.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
