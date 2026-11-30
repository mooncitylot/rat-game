import * as THREE from 'three';
import type { Rat } from './rat';
import { pedestrianGo } from './signals';
import { CURB, LANE, SIDEWALK_Y, SKIN, HAIR, JACKET, PANTS, type Edge, type Net, type Node } from './human';
import {
  SHOES,
  crowdArmGeo,
  crowdHairGeo,
  crowdHeadGeo,
  crowdHipsGeo,
  crowdLegGeo,
  crowdShoeGeo,
  crowdTorsoGeo,
} from './pedmodel';

/**
 * Background pedestrians. Thousands of them, drawn with a handful of InstancedMeshes (torso, hips, head, hair,
 * legs, shoes, arms) using lightweight sculpted proportions matching the close-up `Human` rigs, and simulated
 * with just enough logic to follow the sidewalk graph and obey the walk signals.
 */

const SCALE = 1.2;
const MAX_VISIBLE = 900;

interface Walker {
  edge: Edge;
  s: number;
  dir: { dir: 1 | -1 };
  pace: number;
  x: number;
  z: number;
  y: number;
  px: number;
  pz: number;
  yaw: number;
  phase: number;
  stride: number;
  speed: number;
  scale: number;
  active: boolean;
  cloth: THREE.Color;
  armC: THREE.Color;
  skin: THREE.Color;
  hair: THREE.Color;
  legC: THREE.Color;
  shoeC: THREE.Color;
  hipX: number;
  shX: number;
  wait: number;
}

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export class Crowd {
  readonly group = new THREE.Group();
  private walkers: Walker[] = [];
  private torso: THREE.InstancedMesh;
  private hips: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private hair: THREE.InstancedMesh;
  private legs: THREE.InstancedMesh;
  private shoes: THREE.InstancedMesh;
  private arms: THREE.InstancedMesh;

  constructor(gradient: THREE.DataTexture, private net: Net, starts: Node[], count: number, private radius: number) {
    const mat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient });
    const body = crowdTorsoGeo(false);
    const hipG = crowdHipsGeo();
    const skull = crowdHeadGeo();
    const hairG = crowdHairGeo();
    const leg = crowdLegGeo();
    const shoe = crowdShoeGeo();
    const arm = crowdArmGeo();

    const make = (g: THREE.BufferGeometry, n: number, shadow: boolean) => {
      const m = new THREE.InstancedMesh(g, mat, n);
      m.count = 0;
      m.castShadow = shadow;
      m.frustumCulled = false; // instances span the whole city; the bounding sphere is just the origin
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
      return m;
    };
    this.torso = make(body, MAX_VISIBLE, true);
    this.hips = make(hipG, MAX_VISIBLE, false);
    this.head = make(skull, MAX_VISIBLE, false);
    this.hair = make(hairG, MAX_VISIBLE, false);
    this.legs = make(leg, MAX_VISIBLE * 2, true);
    this.shoes = make(shoe, MAX_VISIBLE * 2, true);
    this.arms = make(arm, MAX_VISIBLE * 2, false);
    // torso, hips, head and hair share one matrix buffer; legs and shoes share one matrix buffer
    this.hips.instanceMatrix = this.torso.instanceMatrix;
    this.head.instanceMatrix = this.torso.instanceMatrix;
    this.hair.instanceMatrix = this.torso.instanceMatrix;
    this.shoes.instanceMatrix = this.legs.instanceMatrix;

    const r = rng(0x9e3779b1);
    const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];
    for (let i = 0; i < count && starts.length; i++) {
      const start = starts[Math.floor(r() * starts.length)];
      const dir: 1 | -1 = r() < 0.5 ? 1 : -1;
      const edge = net.first(start, dir);
      const kind = pick(['coat', 'coat', 'jacket', 'jacket', 'puffer', 'hoodie', 'tee']);
      const skin = new THREE.Color(pick(SKIN));
      const cloth = new THREE.Color(pick(JACKET));
      const bald = r() < 0.1;
      const hasHat = !bald && r() < 0.24;
      const height = 0.92 + r() * 0.18;
      const w: Walker = {
        edge,
        s: r() * edge.len,
        dir: { dir },
        pace: 1.45 + r() * 0.78,
        x: 0, z: 0, y: SIDEWALK_Y, px: 0, pz: 0,
        yaw: Math.atan2(edge.hx, edge.hz),
        phase: r() * 6.28,
        stride: 0.8 * height,
        speed: 0,
        scale: SCALE * height,
        active: false,
        cloth,
        armC: kind === 'tee' ? skin : cloth,
        skin,
        hair: bald ? skin : new THREE.Color(hasHat ? pick(JACKET) : pick(HAIR)),
        legC: new THREE.Color(pick(PANTS)),
        shoeC: new THREE.Color(pick(SHOES)),
        hipX: 0.092,
        shX: 0.194 * (0.95 + r() * 0.1),
        wait: 0,
      };
      this.edgePoint(w, w.s);
      w.x = w.px = this.tx;
      w.z = w.pz = this.tz;
      this.walkers.push(w);
    }
  }

  get size(): number {
    return this.walkers.length;
  }

  private tx = 0;
  private tz = 0;
  private edgePoint(w: Walker, s: number): void {
    const e = w.edge;
    this.tx = e.a.x + e.hx * s - e.hz * LANE;
    this.tz = e.a.y + e.hz * s + e.hx * LANE;
  }

  private sim(w: Walker, dt: number, t: number, rat: Rat, d2: number): void {
    let go = w.pace;
    const e = w.edge;
    if (e.kind === 'cross') {
      const atCurb = w.s > CURB - 0.6 && w.s < CURB - 0.2;
      if (atCurb && !e.free && !pedestrianGo(t, e.axis)) go = 0; // wait for the walk signal
      if (w.s > CURB && w.s < e.len - CURB) go = w.pace * 1.2;
    }
    if (!rat.cloaked && d2 < 1.4 * 1.4 && Math.abs(rat.pos.y - w.y) < 0.7) go = 0; // a rat underfoot: stop and stare
    w.s += go * dt;
    if (w.s >= e.len) {
      w.s = e.len;
      w.edge = this.net.next(e, w.dir);
      w.s = 0;
    }
    this.edgePoint(w, w.s);
    w.px = w.x;
    w.pz = w.z;
    const k = Math.min(1, dt * 9);
    w.x += (this.tx - w.x) * k;
    w.z += (this.tz - w.z) * k;
    const mx = w.x - w.px, mz = w.z - w.pz;
    w.speed = Math.hypot(mx, mz) / Math.max(dt, 1e-4);
    if (w.speed < 0.05) w.speed = 0;
    else if (w.speed > 0.2) {
      const want = Math.atan2(mx, mz);
      w.yaw += Math.atan2(Math.sin(want - w.yaw), Math.cos(want - w.yaw)) * Math.min(1, dt * 7);
    }
    w.y = this.net.height(w.x, w.z, w.edge.kind, w.s, w.edge.len);
    w.phase += dt * Math.PI * (w.speed / w.stride);
  }

  private B = new THREE.Matrix4();
  private L = new THREE.Matrix4();
  private M = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private q = new THREE.Quaternion();
  private qx = new THREE.Quaternion();
  private ax = new THREE.Vector3(1, 0, 0);

  update(dt: number, t: number, rat: Rat): void {
    const R2 = this.radius * this.radius, R2h = R2 * 1.32;
    let n = 0;
    const { torso, hips, head, hair, legs, shoes, arms } = this;
    for (const w of this.walkers) {
      const dx = w.x - rat.pos.x, dz = w.z - rat.pos.z;
      const d2 = dx * dx + dz * dz;
      const on = d2 < (w.active ? R2h : R2);
      w.active = on;
      if (!on) continue;
      this.sim(w, dt, t, rat, d2);
      if (n >= MAX_VISIBLE) continue;

      const a = THREE.MathUtils.clamp(w.speed / 1.85, 0, 1.25);
      const bob = Math.cos(w.phase * 2) * 0.02 * a * w.scale;

      // figure transform (grounded at w.y + subtle natural stride bob)
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, w.yaw);
      this.pos.set(w.x, w.y + bob, w.z);
      this.sc.setScalar(w.scale);
      this.B.compose(this.pos, this.q, this.sc);
      torso.setMatrixAt(n, this.B);
      torso.setColorAt(n, w.cloth);
      hips.setColorAt(n, w.legC);
      head.setColorAt(n, w.skin);
      hair.setColorAt(n, w.hair);

      // limbs swing naturally about the hips (y = 0.94) and shoulders (y = 1.39)
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1;
        const th = w.phase + (i ? Math.PI : 0);
        this.qx.setFromAxisAngle(this.ax, -Math.sin(th) * 0.48 * a);
        this.L.compose(this.pos.set(side * w.hipX, 0.94, 0), this.qx, this.one);
        this.M.multiplyMatrices(this.B, this.L);
        legs.setMatrixAt(n * 2 + i, this.M);
        legs.setColorAt(n * 2 + i, w.legC);
        shoes.setColorAt(n * 2 + i, w.shoeC);

        const ta = w.phase + (i ? 0 : Math.PI);
        this.qx.setFromAxisAngle(this.ax, -Math.sin(ta) * 0.42 * a);
        this.L.compose(this.pos.set(side * w.shX, 1.39, -0.004), this.qx, this.one);
        this.M.multiplyMatrices(this.B, this.L);
        arms.setMatrixAt(n * 2 + i, this.M);
        arms.setColorAt(n * 2 + i, w.armC);
      }
      n++;
    }
    torso.count = hips.count = head.count = hair.count = n;
    legs.count = shoes.count = arms.count = n * 2;
    for (const m of [torso, hips, head, hair, legs, shoes, arms]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    // (hips, head & hair share torso's matrix buffer; shoes share legs' matrix buffer)
    this.visible = n;
  }

  /** how many are drawn this frame (for the stats overlay) */
  visible = 0;
}
