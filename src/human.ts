import * as THREE from 'three';
import type { Rat } from './rat';
import { pedestrianGo } from './signals';
import type { Ring } from './world';
import {
  BAG,
  HAIR,
  JACKET,
  PANTS,
  SCARF,
  SHIRT,
  SHOES,
  SKIN,
  SOCKS,
  SOLES,
  backpackGeo,
  bareUpperArmLowerGeo,
  beanieGeo,
  beltGeo,
  browsGeo,
  buckleGeo,
  capGeo,
  coatSkirtGeo,
  coffeeCupGeos,
  collarLapelGeo,
  crossbodyGeo,
  earsGeo,
  faceDarkGeo,
  foreArmGeo,
  glassesGeo,
  hairGeo,
  handGeo,
  headGeo,
  hipsGeo,
  hoodieExtrasGeo,
  innerShirtGeo,
  neckGeo,
  noseGeo,
  pufferCollarGeo,
  scarfGeo,
  shinBareGeo,
  shinPantsGeo,
  shoeGeos,
  shortSleeveGeo,
  shortsKneeGeo,
  shortsUpperGeo,
  skirtGeo,
  sockGeo,
  thighGeo,
  torsoGeo,
  toteBagGeo,
  upperArmGeo,
  type HairStyle,
  type HatStyle,
  type ShoeStyle,
  type TorsoStyle,
} from './pedmodel';

export { SKIN, HAIR, JACKET, PANTS };

const SCALE = 1.2; // a ~1.8 m figure becomes ~2.2 m next to 2.6 m doors
const REACH = 5.0; // how close the rat must be before a pedestrian draws and shoots
export const SIDEWALK_Y = 0.22;
export const CURB = 1.6; // ring corner -> curb (half the sidewalk)
export const LANE = 0.55; // everyone keeps to the right

// ------------------------------------------------------------------------------------------------
// Sidewalk network: each block has a loop of 4 corners; zebra crossings link facing corners of neighbours.
// ------------------------------------------------------------------------------------------------

export interface Node {
  c: number;
  r: number;
  k: number; // 0 NW, 1 NE, 2 SE, 3 SW (clockwise)
}
export interface Edge {
  a: THREE.Vector2;
  b: THREE.Vector2;
  len: number;
  hx: number;
  hz: number;
  kind: 'side' | 'cross';
  axis: 'x' | 'z';
  to: Node;
  free?: boolean; // crossing with no signal to wait for
}

const SX = [-1, 1, 1, -1];
const SZ = [-1, -1, 1, 1];
// per corner: which neighbour block it faces across each street, and which of its corners it lands on
const CROSS: { dc: number; dr: number; k: number; axis: 'x' | 'z' }[][] = [
  [{ dc: -1, dr: 0, k: 1, axis: 'x' }, { dc: 0, dr: -1, k: 3, axis: 'z' }],
  [{ dc: 1, dr: 0, k: 0, axis: 'x' }, { dc: 0, dr: -1, k: 2, axis: 'z' }],
  [{ dc: 1, dr: 0, k: 3, axis: 'x' }, { dc: 0, dr: 1, k: 1, axis: 'z' }],
  [{ dc: -1, dr: 0, k: 2, axis: 'x' }, { dc: 0, dr: 1, k: 0, axis: 'z' }],
];

/** A pedestrian graph. The grid world is block loops with zebra crossings; the city is the mapped footways. */
export interface Net {
  /** the first edge leaving a start node */
  first(n: Node, dir: 1 | -1): Edge;
  /** the edge to take after arriving at `edge.to` (walker.dir may be changed) */
  next(arrived: Edge, walker: { dir: 1 | -1 }): Edge;
  /** feet height for a walker at (x, z) on an edge `s` metres along it */
  height(x: number, z: number, kind: 'side' | 'cross', s: number, len: number): number;
}

export class SidewalkNet implements Net {
  readonly cols: number;
  readonly rows: number;
  private grid: Ring[][] = [];

  constructor(rings: Ring[]) {
    this.cols = Math.max(...rings.map((r) => r.c)) + 1;
    this.rows = Math.max(...rings.map((r) => r.r)) + 1;
    for (const r of rings) (this.grid[r.c] ??= [])[r.r] = r;
  }

  corner(n: Node): THREE.Vector2 {
    const g = this.grid[n.c][n.r];
    return new THREE.Vector2(g.cx + SX[n.k] * g.half, g.cz + SZ[n.k] * g.half);
  }

  private edge(from: Node, to: Node, kind: 'side' | 'cross', axis: 'x' | 'z'): Edge {
    const a = this.corner(from), b = this.corner(to);
    const len = a.distanceTo(b);
    return { a, b, len, hx: (b.x - a.x) / len, hz: (b.y - a.y) / len, kind, axis, to };
  }

  side(n: Node, dir: 1 | -1): Edge {
    const to = { c: n.c, r: n.r, k: (n.k + dir + 4) % 4 };
    // sides alternate x, z, x, z going round the block
    const axis = (dir === 1 ? n.k : to.k) % 2 === 0 ? 'x' : 'z';
    return this.edge(n, to, 'side', axis);
  }

  first(n: Node, dir: 1 | -1): Edge {
    return this.side(n, dir);
  }

  next(arrived: Edge, walker: { dir: 1 | -1 }): Edge {
    const r = Math.random();
    const here = arrived.to;
    if (arrived.kind === 'cross') {
      walker.dir = Math.random() < 0.5 ? 1 : -1;
      return this.side(here, walker.dir);
    }
    const options = this.crossings(here);
    if (options.length && r < 0.4) return options[Math.floor(Math.random() * options.length)];
    if (r > 0.92) walker.dir = walker.dir === 1 ? -1 : 1;
    return this.side(here, walker.dir);
  }

  height(_x: number, _z: number, kind: 'side' | 'cross', s: number, len: number): number {
    if (kind === 'side') return SIDEWALK_Y;
    const t1 = THREE.MathUtils.clamp((s - (CURB - 0.1)) / 0.3, 0, 1);
    const t2 = THREE.MathUtils.clamp((len - CURB + 0.1 - s) / 0.3, 0, 1);
    return SIDEWALK_Y * (1 - Math.min(t1, t2));
  }

  crossings(n: Node): Edge[] {
    const out: Edge[] = [];
    for (const o of CROSS[n.k]) {
      const c = n.c + o.dc, r = n.r + o.dr;
      if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
      out.push(this.edge(n, { c, r, k: o.k }, 'cross', o.axis));
    }
    return out;
  }
}

// ------------------------------------------------------------------------------------------------
// Shared materials & RNG
// ------------------------------------------------------------------------------------------------

const mats = new Map<string, THREE.MeshToonMaterial>();
const basicMats = new Map<number, THREE.MeshBasicMaterial>();
const phoneGeo = new THREE.BoxGeometry(0.056, 0.11, 0.011);
const phoneScreenGeo = new THREE.PlaneGeometry(0.048, 0.096);
const gunSlideGeo = new THREE.BoxGeometry(0.032, 0.17, 0.042);
const gunGripGeo = new THREE.BoxGeometry(0.028, 0.044, 0.095);
const gunBarrelGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.03, 6);
const muzzleFlashGeo = new THREE.SphereGeometry(0.055, 6, 5);
const tracerGeo = new THREE.CylinderGeometry(0.014, 0.014, 1, 5);

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function damp(cur: number, target: number, rate: number, dt: number): number {
  return dt <= 0 ? target : cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

type State = 'walk' | 'cross' | 'pause' | 'notice' | 'windup' | 'recover' | 'startle';
type PauseKind = 'phone' | 'look' | 'stand';
type OutfitKind = 'coat' | 'jacket' | 'puffer' | 'hoodie' | 'tee' | 'dress' | 'shorts';

/**
 * A pedestrian: an articulated figure that walks the sidewalks, waits at the curb for the walk signal, crosses
 * on the zebra, now and then stops to check a phone or look in a shop window, and reacts to a rat underfoot.
 */
export class Human {
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3(); // where the feet are (includes the stomp lunge)
  active = true;

  // path following
  private edge: Edge;
  private s = 0;
  private base = new THREE.Vector2();
  private prevBase = new THREE.Vector2();
  private yaw = 0;
  private pace: number; // preferred speed
  private speed = 0; // measured speed
  private lastPause = 0;
  private waitingAtCurb = false;

  // behaviour
  private walker: { dir: 1 | -1 } = { dir: 1 };
  private state: State = 'walk';
  private resume: State = 'walk';
  private pauseKind: PauseKind = 'stand';
  private timer = 0;
  private cooldown = 0;
  private time = Math.random() * 50;
  private phase = 0;
  private target = new THREE.Vector3();
  private lunge = new THREE.Vector2();
  private ring: THREE.Mesh;

  // look & props
  private phone: THREE.Group;
  private gun: THREE.Group;
  private muzzle: THREE.Object3D;
  private muzzleFlash: THREE.Mesh;
  private flashTimer = 0;
  private tracer: THREE.Mesh;
  private tracerTimer = 0;
  private muzzleWorld = new THREE.Vector3();
  private tracerDir = new THREE.Vector3();
  private coffee: THREE.Group | null = null;
  private skirt: THREE.Mesh | null = null;
  private stepLen: number;
  private stanceSide: -1 | 1;

  // rig
  private root = new THREE.Group();
  private pelvis = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private thigh: THREE.Group[] = [];
  private knee: THREE.Group[] = [];
  private foot: THREE.Group[] = [];
  private arm: THREE.Group[] = [];
  private elbow: THREE.Group[] = [];

  constructor(gradient: THREE.DataTexture, private net: Net, start: Node, dir: 1 | -1, scene: THREE.Scene, seed: number) {
    const r = rng(seed * 2654435761 + 7);
    const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];
    const toon = (c: number) => {
      const key = String(c);
      let m = mats.get(key);
      if (!m) mats.set(key, (m = new THREE.MeshToonMaterial({ color: c, gradientMap: gradient })));
      return m;
    };
    const basic = (c: number) => {
      let m = basicMats.get(c);
      if (!m) basicMats.set(c, (m = new THREE.MeshBasicMaterial({ color: c })));
      return m;
    };
    const part = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0, shadow = true) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = shadow;
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const joint = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      parent.add(g);
      return g;
    };

    // ---- who they are ----
    const skin = toon(pick(SKIN));
    const hairColor = pick(HAIR);
    const hairM = toon(hairColor);
    const kind: OutfitKind = pick([
      'coat', 'coat',
      'jacket', 'jacket', 'jacket',
      'puffer', 'puffer',
      'hoodie', 'hoodie',
      'tee', 'dress', 'shorts',
    ]);
    const topC = pick(JACKET);
    const innerC = pick(SHIRT);
    const pantsC = pick(PANTS);
    const shoeC = pick(SHOES);
    const soleC = pick(SOLES);
    const sockC = pick(SOCKS);

    const cloth = toon(topC);
    const innerCloth = toon(innerC);
    const wearingTights = kind === 'dress' && r() < 0.45;
    const pants = kind === 'dress'
      ? (wearingTights ? toon(pick([0x1e1f26, 0x323644, 0x453540])) : skin)
      : toon(pantsC);
    const shoeM = toon(shoeC);
    const soleM = toon(soleC);
    const sockM = toon(sockC);

    const build = 0.92 + r() * 0.18; // height variation
    const girth = kind === 'dress' ? 0.88 + r() * 0.16 : 0.92 + r() * 0.24;
    const isSlim = kind === 'dress' || girth < 0.98;
    const isBulky = kind === 'puffer' || kind === 'coat';
    const shortSleeves = kind === 'tee' || kind === 'shorts' || kind === 'dress';

    this.pace = 1.45 + r() * 0.78;
    this.stepLen = 0.8 * build;
    this.stanceSide = r() < 0.5 ? -1 : 1;

    const hairStyle: HairStyle = pick([
      'short', 'short', 'parted', 'parted',
      'bob', 'long', 'long', 'ponytail', 'bun',
      'curly', 'buzz', 'bald',
    ]);
    const hat: HatStyle = pick(['none', 'none', 'none', 'none', 'beanie', 'cap', 'cap']);
    const shoeStyle: ShoeStyle =
      kind === 'shorts' || kind === 'hoodie'
        ? 'sneaker'
        : kind === 'coat' || kind === 'puffer'
          ? pick(['boot', 'boot', 'sneaker', 'loafer'])
          : pick(['sneaker', 'sneaker', 'loafer', 'boot']);
    const glasses = r() < 0.24;

    // ---- skeleton ----
    this.group.add(this.root);
    this.root.add(this.pelvis);
    this.pelvis.position.y = 0.94; // hip height = 0.44 thigh + 0.43 shin + 0.07 sole -> flat shoe sits flush at y = 0

    // pelvis / hips + optional belt
    const hipMesh = part(hipsGeo(isSlim), kind === 'dress' ? cloth : pants, this.pelvis);
    hipMesh.scale.set(girth, 1, girth);
    if (kind === 'jacket' || kind === 'tee' || kind === 'shorts') {
      const beltColor = toon(pick([0x1c1a1e, 0x4f321e, 0x352b26]));
      part(beltGeo(), beltColor, this.pelvis, 0, 0, 0, false).scale.set(girth, 1, girth);
      part(buckleGeo(), toon(0xb8b2a2), this.pelvis, 0, 0, 0, false).scale.set(girth, 1, girth);
    }

    // coat tails or pleated dress skirt
    if (kind === 'coat') {
      this.skirt = part(coatSkirtGeo(), cloth, this.pelvis, 0, 0, 0);
      this.skirt.scale.set(girth, 1, girth);
    } else if (kind === 'dress') {
      this.skirt = part(skirtGeo(), cloth, this.pelvis, 0, 0, 0);
      this.skirt.scale.set(girth, 1, girth);
    }

    // legs: thigh -> knee -> shin -> foot (sculpted anatomy + 2-tone footwear)
    const { upper: shoeUpper, sole: shoeSole } = shoeGeos(shoeStyle);
    const hipHalf = 0.095 * Math.min(1.08, Math.max(0.92, girth));
    for (const side of [-1, 1]) {
      const th = joint(this.pelvis, side * hipHalf, 0, 0);
      if (kind === 'shorts') {
        part(shortsUpperGeo(), pants, th);
        part(shortsKneeGeo(), skin, th);
      } else {
        part(thighGeo(kind === 'dress' || isSlim), pants, th);
      }

      const kn = joint(th, 0, -0.44, 0);
      if (kind === 'shorts') {
        part(shinBareGeo(), skin, kn);
        part(sockGeo(shoeStyle === 'sneaker'), sockM, kn, 0, 0, 0, false);
      } else if (kind === 'dress') {
        part(shinBareGeo(), pants, kn);
        if (!wearingTights && shoeStyle === 'sneaker') part(sockGeo(false), sockM, kn, 0, 0, 0, false);
      } else {
        part(shinPantsGeo(), pants, kn);
        if (shoeStyle !== 'boot') part(sockGeo(false), sockM, kn, 0, 0, 0, false);
      }

      const ft = joint(kn, 0, -0.43, 0);
      part(shoeUpper, shoeM, ft);
      part(shoeSole, shoeStyle === 'sneaker' ? soleM : toon(0x1a191f), ft, 0, 0, 0, false);

      this.thigh.push(th);
      this.knee.push(kn);
      this.foot.push(ft);
    }

    // torso, layered clothing details, neck, head
    this.pelvis.add(this.torso);
    this.torso.position.y = 0.05;
    const torsoStyle: TorsoStyle = kind === 'shorts' ? 'tee' : kind;
    const chest = part(torsoGeo(torsoStyle), cloth, this.torso);
    chest.scale.set(girth, 1, girth);

    if (kind === 'jacket' || kind === 'coat') {
      part(innerShirtGeo(), innerCloth, this.torso, 0, 0, 0, false).scale.set(girth, 1, girth);
      part(collarLapelGeo(), cloth, this.torso, 0, 0, 0, false).scale.set(girth, 1, girth);
    } else if (kind === 'puffer') {
      part(pufferCollarGeo(), cloth, this.torso, 0, 0, 0, false).scale.set(girth, 1, girth);
    } else if (kind === 'hoodie') {
      part(hoodieExtrasGeo(), cloth, this.torso, 0, 0, 0, false).scale.set(girth, 1, girth);
    }

    part(neckGeo(), skin, this.torso);

    // head & sculpted face
    this.torso.add(this.head);
    this.head.position.set(0, 0.6, 0.008);
    part(headGeo(), skin, this.head);
    part(noseGeo(), skin, this.head, 0, 0, 0, false);
    part(earsGeo(), skin, this.head, 0, 0, 0, false);
    part(faceDarkGeo(), basic(0x18151e), this.head, 0, 0, 0, false);
    part(browsGeo(), hairStyle === 'bald' ? toon(0x3a2c22) : hairM, this.head, 0, 0, 0, false);
    if (glasses) {
      part(glassesGeo(), basic(0x181820), this.head, 0, 0, 0, false);
    }

    // hair & headwear
    const showHair = hairStyle !== 'bald' && hat !== 'beanie';
    if (showHair) {
      // Under a baseball cap, long/bob/ponytail hair still peeks out, while puffy curls tuck cleanly
      const effectiveHair: HairStyle = hat === 'cap' && (hairStyle === 'curly' || hairStyle === 'parted' || hairStyle === 'bun') ? 'short' : hairStyle;
      const hg = hairGeo(effectiveHair);
      if (hg) part(hg, hairM, this.head);
    }
    if (hat === 'beanie') {
      const beanieC = toon(pick(JACKET));
      part(beanieGeo(r() < 0.35), beanieC, this.head);
      // Long hair still drapes below a beanie
      if (hairStyle === 'long' || hairStyle === 'bob') {
        const hg = hairGeo(hairStyle);
        if (hg) part(hg, hairM, this.head);
      }
    } else if (hat === 'cap') {
      // Classic Wrigleyville cap palette (Cubs royal blue, red, charcoal, cream, forest)
      const capC = toon(pick([0x14387d, 0x14387d, 0xb8292f, 0x24262e, 0xe4decb, 0x26543c, 0x4b4e58]));
      part(capGeo(), capC, this.head);
    }

    // arms: shoulder -> elbow -> sculpted hand
    const shoulderX = (kind === 'puffer' ? 0.208 : kind === 'dress' ? 0.184 : 0.194) * girth;
    for (const side of [-1, 1] as const) {
      const sh = joint(this.torso, side * shoulderX, 0.415, -0.005);
      if (shortSleeves) {
        part(shortSleeveGeo(), cloth, sh);
        part(bareUpperArmLowerGeo(), skin, sh);
      } else {
        part(upperArmGeo(isBulky), cloth, sh);
      }
      const el = joint(sh, 0, -0.3, 0);
      part(foreArmGeo(!shortSleeves, isBulky), shortSleeves ? skin : cloth, el);
      part(handGeo(side), skin, el, 0, -0.265, 0);
      this.arm.push(sh);
      this.elbow.push(el);
    }

    // grounded accessories (with real straps!)
    const extra = r();
    const bagMat = toon(pick(BAG));
    if (extra < 0.28) {
      part(backpackGeo(), bagMat, this.torso).scale.set(girth, 1, girth);
    } else if (extra < 0.46) {
      part(crossbodyGeo(), bagMat, this.torso).scale.set(girth, 1, girth);
    } else if (extra < 0.6) {
      part(toteBagGeo(), bagMat, this.torso).scale.set(girth, 1, girth);
    }

    // winter scarf on outer layers
    if ((kind === 'coat' || kind === 'jacket' || kind === 'puffer') && r() < 0.34) {
      part(scarfGeo(), toon(pick(SCARF)), this.torso, 0, 0, 0, false).scale.set(girth, 1, girth);
    }

    // commuter coffee cup in left hand (~22% of pedestrians)
    if (r() < 0.22) {
      const cupGroup = new THREE.Group();
      const { cup, lid } = coffeeCupGeos();
      part(cup, toon(pick([0xf2ede0, 0xd8c3a2, 0x2f5e46])), cupGroup, 0, 0, 0, false);
      part(lid, toon(0x1b1a20), cupGroup, 0, 0, 0, false);
      // Positioned in the curled left hand, oriented upright when forearm is raised
      cupGroup.position.set(0.008, -0.32, 0.04);
      cupGroup.rotation.x = Math.PI * 0.45;
      this.elbow[0].add(cupGroup);
      this.coffee = cupGroup;
    }

    // smartphone (dark body + lit screen) held in right hand when checking phone
    this.phone = new THREE.Group();
    part(phoneGeo, basic(0x1b1d24), this.phone, 0, 0, 0, false);
    const screen = new THREE.Mesh(phoneScreenGeo, basic(0xcfe8ff));
    screen.position.z = 0.0062;
    this.phone.add(screen);
    this.phone.position.set(-0.01, -0.31, 0.045);
    this.phone.rotation.x = -0.35;
    this.phone.visible = false;
    this.elbow[1].add(this.phone);

    // handgun held in right hand when drawing/firing at the rat (local -Y = forward, +Z = up)
    this.gun = new THREE.Group();
    const gunMetal = toon(0x26282e);
    const gunGripM = toon(0x16161a);
    part(gunSlideGeo, gunMetal, this.gun, 0, -0.075, 0.028, false);
    const grip = part(gunGripGeo, gunGripM, this.gun, 0, -0.005, -0.025, false);
    grip.rotation.x = 0.2;
    part(gunBarrelGeo, basic(0x111216), this.gun, 0, -0.168, 0.032, false);
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, -0.185, 0.032);
    this.gun.add(this.muzzle);
    this.muzzleFlash = new THREE.Mesh(muzzleFlashGeo, new THREE.MeshBasicMaterial({ color: 0xffe47a }));
    this.muzzleFlash.position.copy(this.muzzle.position);
    this.muzzleFlash.visible = false;
    this.gun.add(this.muzzleFlash);
    this.gun.position.set(-0.008, -0.32, 0.018);
    this.gun.visible = false;
    this.elbow[1].add(this.gun);

    this.tracer = new THREE.Mesh(
      tracerGeo,
      new THREE.MeshBasicMaterial({ color: 0xffdf6b, transparent: true, opacity: 0.9 }),
    );
    this.tracer.visible = false;
    scene.add(this.tracer);

    this.group.scale.setScalar(SCALE * build);

    // stomp telegraph (a red ring where the foot will land)
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.5, 28),
      new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    scene.add(this.ring);

    // ---- start somewhere along the sidewalk ----
    this.walker.dir = dir;
    this.edge = net.first(start, dir);
    this.s = r() * this.edge.len;
    this.placeOnEdge(true);
    this.yaw = Math.atan2(this.edge.hx, this.edge.hz);
    this.lastPause = -r() * 10;
    this.pos.set(this.base.x, SIDEWALK_Y, this.base.y);
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    this.pose(0, 0);
  }

  private home: THREE.Object3D | null = null;
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.group.visible = on;
    // off-screen pedestrians leave the scene graph
    if (on) this.home?.add(this.group);
    else {
      this.home = this.group.parent;
      this.group.removeFromParent();
    }
    if (!on) {
      this.ring.visible = false;
      this.tracer.visible = false;
      this.muzzleFlash.visible = false;
      this.gun.visible = false;
      this.flashTimer = 0;
      this.tracerTimer = 0;
      if (this.state === 'windup' || this.state === 'notice' || this.state === 'recover' || this.state === 'startle') this.state = this.resume;
    }
  }

  // ------------------------------------------------------------------------------------------------
  // movement along the current edge
  // ------------------------------------------------------------------------------------------------

  private edgePoint(s: number, out: THREE.Vector2): THREE.Vector2 {
    const e = this.edge;
    // keep right: right-hand side of the heading
    out.set(e.a.x + e.hx * s - e.hz * LANE, e.a.y + e.hz * s + e.hx * LANE);
    return out;
  }

  private tmp = new THREE.Vector2();

  private placeOnEdge(snap: boolean): void {
    this.edgePoint(this.s, this.tmp);
    if (snap) this.base.copy(this.tmp);
  }

  private groundY(): number {
    return this.net.height(this.base.x, this.base.y, this.edge.kind, this.s, this.edge.len);
  }

  private nextEdge(): void {
    this.edge = this.net.next(this.edge, this.walker);
    this.state = this.edge.kind === 'cross' ? 'cross' : 'walk';
    this.s = 0;
  }

  /** Advance along the edge. Returns false if holding at the curb. */
  private advance(dt: number, t: number): boolean {
    let go = this.pace;
    this.waitingAtCurb = false;
    if (this.edge.kind === 'cross') {
      const atCurb = this.s > CURB - 0.6 && this.s < CURB - 0.2;
      if (atCurb && !this.edge.free && !pedestrianGo(t, this.edge.axis)) {
        go = 0; // wait for the walk signal
        this.waitingAtCurb = true;
      }
      if (this.s > CURB && this.s < this.edge.len - CURB) go = this.pace * 1.2; // hurry across the street
    }
    this.s += go * dt;
    if (this.s >= this.edge.len) {
      this.s = this.edge.len;
      this.nextEdge();
    }
    return go > 0;
  }

  // ------------------------------------------------------------------------------------------------
  // per-frame
  // ------------------------------------------------------------------------------------------------

  /** Returns `{ fired, hit }` on frames the pedestrian shoots or lands a shot on the rat. */
  update(dt: number, rat: Rat, t: number): { fired: boolean; hit: boolean } {
    if (!this.active) return { fired: false, hit: false };
    this.time += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    let fired = false;
    let hit = false;

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.muzzleFlash.visible = false;
    }
    if (this.tracerTimer > 0) {
      this.tracerTimer -= dt;
      if (this.tracerTimer <= 0) this.tracer.visible = false;
      else (this.tracer.material as THREE.MeshBasicMaterial).opacity = (this.tracerTimer / 0.16) * 0.9;
    }

    const dx = rat.pos.x - this.pos.x, dz = rat.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const busy = this.state === 'notice' || this.state === 'windup' || this.state === 'recover' || this.state === 'startle';
    if (!busy && !rat.cloaked && this.cooldown <= 0 && dist < REACH && Math.abs(rat.pos.y - this.pos.y) < 1.5) {
      this.resume = this.state === 'pause' ? 'walk' : this.state;
      this.state = 'notice';
      this.timer = 0.28;
    }

    this.prevBase.copy(this.base);
    switch (this.state) {
      case 'walk':
      case 'cross': {
        this.advance(dt, t);
        // the occasional stop: check a phone, look in a shop window, just stand
        if (this.state === 'walk' && this.edge.kind === 'side' && this.s > 1.5 && this.edge.len - this.s > 3 && this.time - this.lastPause > 14 && Math.random() < dt * 0.05) {
          this.state = 'pause';
          this.pauseKind = Math.random() < 0.45 ? 'phone' : Math.random() < 0.6 ? 'look' : 'stand';
          this.timer = 3 + Math.random() * 5;
        }
        break;
      }
      case 'pause':
        this.waitingAtCurb = false;
        this.timer -= dt;
        if (this.timer <= 0) {
          this.state = 'walk';
          this.lastPause = this.time;
        }
        break;
      case 'notice': {
        this.waitingAtCurb = false;
        if (rat.cloaked) {
          this.state = this.resume === 'cross' ? 'cross' : 'walk';
          this.cooldown = Math.max(this.cooldown, 0.6);
          break;
        }
        this.timer -= dt;
        if (this.timer <= 0) {
          this.state = 'windup';
          this.timer = 0.65;
          this.target.set(rat.pos.x, rat.pos.y + 0.08, rat.pos.z); // aimed where you are NOW. Move.
          this.ring.visible = true;
          this.ring.position.set(this.target.x, Math.max(this.target.y, this.pos.y + 0.05) + 0.03, this.target.z);
        }
        break;
      }
      case 'windup': {
        if (rat.cloaked) {
          this.ring.visible = false;
          this.state = this.resume === 'cross' ? 'cross' : 'walk';
          this.cooldown = Math.max(this.cooldown, 0.8);
          break;
        }
        this.timer -= dt;
        const k = 1 - this.timer / 0.65;
        this.ring.scale.setScalar(1.3 - 0.35 * k);
        (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.5 * Math.abs(Math.sin(t * 20));
        if (this.timer <= 0) {
          this.ring.visible = false;
          this.state = 'recover';
          this.timer = 0.85;
          fired = true;
          this.flashTimer = 0.08;
          this.muzzleFlash.visible = true;
          this.muzzle.getWorldPosition(this.muzzleWorld);
          this.tracerDir.subVectors(this.target, this.muzzleWorld);
          const len = this.tracerDir.length();
          if (len > 0.05) {
            this.tracer.position.copy(this.muzzleWorld).addScaledVector(this.tracerDir, 0.5);
            this.tracer.scale.set(1, len, 1);
            this.tracer.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this.tracerDir.normalize());
            this.tracer.visible = true;
            this.tracerTimer = 0.16;
            (this.tracer.material as THREE.MeshBasicMaterial).opacity = 0.9;
          }
          if (Math.hypot(rat.pos.x - this.target.x, rat.pos.z - this.target.z) < 0.55 && rat.pos.y < this.target.y + 0.7) hit = true;
        }
        break;
      }
      case 'startle':
      case 'recover':
        this.timer -= dt;
        if (this.timer <= 0) {
          this.state = this.resume === 'cross' ? 'cross' : 'walk';
          this.cooldown = Math.max(this.cooldown, 1.4);
          this.lastPause = this.time;
        }
        break;
    }

    // ease toward the ideal path point (smooths corners and lane changes)
    this.edgePoint(this.s, this.tmp);
    this.base.lerp(this.tmp, Math.min(1, dt * 9));
    this.speed = this.base.distanceTo(this.prevBase) / Math.max(dt, 1e-4);
    if (this.speed < 0.05) this.speed = 0;

    // facing
    let wantYaw = this.yaw;
    const moving = this.speed > 0.2 && (this.state === 'walk' || this.state === 'cross');
    if (moving) wantYaw = Math.atan2(this.base.x - this.prevBase.x, this.base.y - this.prevBase.y);
    else if (this.state === 'notice' || this.state === 'startle') wantYaw = Math.atan2(dx, dz);
    else if (this.state === 'windup' || this.state === 'recover') wantYaw = Math.atan2(this.target.x - this.pos.x, this.target.z - this.pos.z);
    else if (this.state === 'pause' && this.pauseKind === 'look') {
      const inward = this.walker.dir === 1 ? 1 : -1; // inside of the loop is to the right when walking clockwise
      wantYaw = Math.atan2(-this.edge.hz * inward, this.edge.hx * inward);
    }
    this.yaw += Math.atan2(Math.sin(wantYaw - this.yaw), Math.cos(wantYaw - this.yaw)) * Math.min(1, dt * (moving ? 7 : 12));

    // settle any offset back to the sidewalk path
    this.lunge.x += -this.lunge.x * Math.min(1, dt * 6);
    this.lunge.y += -this.lunge.y * Math.min(1, dt * 6);

    this.pos.set(this.base.x + this.lunge.x, this.groundY(), this.base.y + this.lunge.y);
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;

    this.phase += dt * Math.PI * (this.speed / this.stepLen);
    this.pose(dt, t);
    return { fired, hit };
  }

  // ------------------------------------------------------------------------------------------------
  // natural biomechanical animation
  // ------------------------------------------------------------------------------------------------

  private pose(dt: number, _t: number): void {
    const a = THREE.MathUtils.clamp(this.speed / 1.85, 0, 1.25); // walk amplitude
    const idle = 1 - Math.min(1, a * 1.6);
    const w = this.phase;
    const tt = this.time;
    const blend = 14; // smooth joint damping rate (snappy yet organic)

    // target pose registers
    let rootY = Math.cos(w * 2) * 0.024 * a - 0.012 * a;
    let pelvX = 0;
    let pelvY = Math.sin(w) * 0.11 * a;
    let pelvZ = Math.cos(w) * 0.032 * a + (this.stanceSide * 0.04 + Math.sin(tt * 0.55) * 0.015) * idle;

    let torsoX = 0.06 * a + Math.sin(tt * 1.6) * 0.008;
    let torsoY = -Math.sin(w) * 0.16 * a;
    let torsoZ = -pelvZ * 0.7;

    let headX = Math.sin(w * 2) * 0.014 * a;
    let headY = this.waitingAtCurb
      ? Math.sin(tt * 0.9) * 0.52 // glance left & right for traffic while waiting at curb
      : Math.sin(tt * 0.55) * 0.42 * (a > 0.2 ? 0.28 : 1) * Math.max(0, Math.sin(tt * 0.23));
    let headZ = -torsoZ * 0.5;

    const thX = [0, 0];
    const thZ = [0, 0];
    const knX = [0, 0];
    const ftX = [0, 0];
    const armX = [0, 0];
    const armZ = [-0.055, 0.055];
    const elX = [-0.14, -0.14];

    // ----- walking gait with heel-strike, stance cushion, and toe-off roll -----
    for (let i = 0; i < 2; i++) {
      const th = w + (i ? Math.PI : 0);
      const s = Math.sin(th);
      const c = Math.cos(th);
      // Forward leg swings forward (-X rot), stance leg pushes back (+X rot)
      const swing = s * 0.48 * a;
      // Swing-phase knee lift (c > 0) + light stance-phase shock-absorption bend
      const swingBend = Math.max(0, c) * 0.88 * a;
      const stanceBend = Math.max(0, -c) * 0.12 * a;
      const bend = swingBend + stanceBend + 0.04 * a;

      // Natural ankle pitch: dorsiflex (toe up) near heel strike, plantarflex (toe push-off) behind body
      const heelStrike = Math.max(0, s) * -0.18 * a;
      const toeOff = Math.max(0, -s) * 0.26 * a;
      const footLevel = -(-swing + bend) * 0.65;

      // Relaxed contrapposto when idle: non-weight-bearing leg bends gently forward
      const relaxed = (i === (this.stanceSide > 0 ? 0 : 1) ? 1 : 0) * idle;
      thX[i] = -swing - 0.08 * relaxed;
      thZ[i] = (i ? 1 : -1) * 0.025 * idle;
      knX[i] = bend + 0.16 * relaxed;
      ftX[i] = footLevel + heelStrike + toeOff - 0.08 * relaxed;
    }

    // ----- relaxed arm swing -----
    for (let i = 0; i < 2; i++) {
      const ta = w + (i ? 0 : Math.PI); // opposite to same-side leg
      const g = Math.sin(ta) * 0.42 * a;
      armX[i] = -g;
      armZ[i] = (i ? 1 : -1) * (0.055 + 0.02 * idle);
      elX[i] = -(0.16 + 0.34 * a * Math.max(0, Math.sin(ta + 0.35)) + 0.08 * idle);
    }

    // Holding a commuter coffee cup in left hand: keep forearm raised and cup level
    const holdingPhone = this.state === 'pause' && this.pauseKind === 'phone';
    if (this.coffee) {
      this.coffee.visible = !holdingPhone && this.state !== 'startle';
      if (this.coffee.visible) {
        armX[0] = -0.14 - Math.sin(w) * 0.05 * a;
        armZ[0] = -0.05;
        elX[0] = -1.28 + Math.sin(w * 2) * 0.03 * a;
      }
    }

    this.phone.visible = false;
    this.gun.visible = false;

    // ----- state overrides -----
    switch (this.state) {
      case 'pause':
        if (this.pauseKind === 'phone') {
          headX = 0.48;
          headY = Math.sin(tt * 0.4) * 0.08;
          torsoX = 0.09;
          armX[1] = -0.58;
          armZ[1] = -0.12;
          elX[1] = -1.28;
          // Left hand lightly gesturing / cradling
          armX[0] = -0.45;
          armZ[0] = 0.14;
          elX[0] = -1.18 + Math.sin(tt * 2.2) * 0.05;
          this.phone.visible = true;
        } else if (this.pauseKind === 'look') {
          headX = 0.03;
          headY = Math.sin(tt * 0.7) * 0.52;
        } else {
          pelvZ = Math.sin(tt * 0.55) * 0.045;
        }
        break;
      case 'notice':
        this.gun.visible = true;
        headX = 0.36;
        headY = 0;
        torsoX = 0.04;
        torsoY = -0.15;
        armX[0] = -0.25;
        armZ[0] = -0.18;
        elX[0] = -0.5;
        armX[1] = -0.55;
        armZ[1] = 0.08;
        elX[1] = -0.7;
        break;
      case 'startle': {
        const k = 1 - this.timer / 0.9;
        headX = 0.34;
        headY = 0;
        torsoX = -0.26 * Math.sin(Math.min(1, k * 2) * Math.PI);
        armX[0] = -1.05;
        armZ[0] = -0.78;
        elX[0] = -0.85;
        armX[1] = -1.05;
        armZ[1] = 0.78;
        elX[1] = -0.85;
        thX[0] = -0.48;
        knX[0] = 0.85;
        thX[1] = -0.22;
        knX[1] = 0.45;
        break;
      }
      case 'windup': {
        this.gun.visible = true;
        // Aim handgun down at the rat in a braced stance
        thX[0] = -0.14;
        knX[0] = 0.22;
        thX[1] = 0.14;
        knX[1] = 0.14;
        rootY = -0.025;
        torsoX = 0.08;
        torsoY = -0.22;
        headX = 0.42;
        headY = 0.22;
        armX[0] = -0.78;
        armZ[0] = 0.32;
        elX[0] = -0.55;
        armX[1] = -0.98;
        armZ[1] = -0.06;
        elX[1] = -0.14;
        break;
      }
      case 'recover': {
        this.gun.visible = true;
        const k = 1 - this.timer / 0.85;
        const kick = k < 0.22 ? 1 - k / 0.22 : 0;
        torsoX = 0.06 - 0.12 * kick;
        torsoY = -0.22 * (1 - k);
        headX = 0.38 - 0.14 * kick;
        headY = 0.22 * (1 - k);
        armX[0] = -0.78 * (1 - k * 0.5);
        armZ[0] = 0.32 * (1 - k);
        elX[0] = -0.55 * (1 - k * 0.5);
        armX[1] = -0.98 - 0.42 * kick + 0.55 * k;
        armZ[1] = -0.06 * (1 - k);
        elX[1] = -0.14 - 0.25 * kick;
        break;
      }
    }

    // ----- apply with smooth damping -----
    const rate = this.state === 'windup' || this.state === 'recover' || this.state === 'startle' ? 22 : blend;
    this.root.position.y = damp(this.root.position.y, rootY, rate, dt);
    this.pelvis.rotation.set(
      damp(this.pelvis.rotation.x, pelvX, rate, dt),
      damp(this.pelvis.rotation.y, pelvY, rate, dt),
      damp(this.pelvis.rotation.z, pelvZ, rate, dt),
    );
    this.torso.rotation.set(
      damp(this.torso.rotation.x, torsoX, rate, dt),
      damp(this.torso.rotation.y, torsoY, rate, dt),
      damp(this.torso.rotation.z, torsoZ, rate, dt),
    );
    this.torso.scale.y = 1 + Math.sin(tt * 1.8) * 0.005;
    this.head.rotation.set(
      damp(this.head.rotation.x, headX, rate, dt),
      damp(this.head.rotation.y, headY, rate, dt),
      damp(this.head.rotation.z, headZ, rate, dt),
    );

    for (let i = 0; i < 2; i++) {
      this.thigh[i].rotation.set(
        damp(this.thigh[i].rotation.x, thX[i], rate, dt),
        0,
        damp(this.thigh[i].rotation.z, thZ[i], rate, dt),
      );
      this.knee[i].rotation.set(damp(this.knee[i].rotation.x, knX[i], rate, dt), 0, 0);
      this.foot[i].rotation.set(damp(this.foot[i].rotation.x, ftX[i], rate, dt), 0, 0);
      this.arm[i].rotation.set(
        damp(this.arm[i].rotation.x, armX[i], rate, dt),
        0,
        damp(this.arm[i].rotation.z, armZ[i], rate, dt),
      );
      this.elbow[i].rotation.set(damp(this.elbow[i].rotation.x, elX[i], rate, dt), 0, 0);
    }

    // Subtle coat/skirt stride sway so hems move organically with the legs
    if (this.skirt) {
      const swayX = -Math.abs(Math.sin(w)) * 0.07 * a;
      const swayZ = Math.sin(w) * 0.04 * a;
      this.skirt.rotation.x = damp(this.skirt.rotation.x, swayX, 12, dt);
      this.skirt.rotation.z = damp(this.skirt.rotation.z, swayZ, 12, dt);
    }
  }
}
