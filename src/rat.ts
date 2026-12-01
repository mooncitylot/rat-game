import * as THREE from 'three';
import type { Collider } from './collider';

export const RAT_SCALE = 0.45; // the model is drawn ~1.4 m long; at this scale it is a ~0.65 m rat next to 2.6 m doors
export const RAT_RADIUS = 0.12;
const STEP = 0.25; // max ledge the rat scrambles up without jumping (a curb is 0.22)
const GRAVITY = 26;
const TURN_RATE = 3.4; // rad/s at full left/right input
const JUMP = 8.2;
export const MAX_FUEL = 3; // seconds of rotor lift
export const MAX_CLOAK = 5; // seconds of active camouflage
const RECLOAK = 0.8; // cloak/sec regained while uncloaked
const CLOAK_COOLDOWN = 2.5; // lockout seconds if cloak drains to zero
const HUB_Y = 0.63; // tail rotor hub height above the back
const HUB_Z = -0.03;
const FLY_SPEED_MULT = 1.7; // top-speed boost while the rotor spins
const THRUST = 52; // upward accel while flying (gravity is 26)
const MAX_RISE = 6.5;
const REFUEL = 0.75; // fuel/sec regained on the ground (4s for a full tank, as before)

export interface Pipe {
  x: number;
  z: number;
  nx: number;
  nz: number;
  top: number;
}
export interface Level {
  collider: Collider;
  pipes: Pipe[];
}

export interface MoveInput {
  x: number; // turn (rat-relative) or strafe (camera-relative) (-1 left .. 1 right)
  z: number; // forward (-1 back .. 1 forward)
  sprint: boolean;
  jump: boolean;
  camYaw?: number; // when set (desktop), move & turn relative to camera (GTA-style)
}

export class Rat {
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();
  vy = 0;
  yaw = 0;
  grounded = true;
  speed = 0;
  mode: 'walk' | 'climb' = 'walk';
  hurt = 0; // invulnerability timer after a hit
  fuel = MAX_FUEL;
  flying = false;
  jumped = false; // set for one frame when a jump starts (for sound)
  cloak = MAX_CLOAK;
  cloaked = false;
  cloakCooldown = 0;
  /** True while 4 rats are stacked inside the trench coat & fedora human disguise. */
  disguised = false;
  /** True while disguised or actively cloaked (pass undetected by cats, humans, cows, bulls). */
  get hidden(): boolean {
    return this.cloaked || this.disguised;
  }

  private disguisePhase: 'off' | 'summon' | 'active' | 'scatter' = 'off';
  private disguiseT = 0;
  private disguiseRoot = new THREE.Group();
  private coatGroup = new THREE.Group();
  private coatArms: THREE.Object3D[] = [];
  private coatFeet: THREE.Object3D[] = [];
  private coatTails: THREE.Object3D[] = [];
  private helpers: { group: THREE.Group; legs: THREE.Mesh[]; angle: number }[] = [];

  private cloakMat: THREE.MeshToonMaterial;
  private cloakParts: { mesh: THREE.Mesh; mat: THREE.Material | THREE.Material[]; shadow: boolean }[] = [];
  private wasCloaked = false;
  private cloakTime = 0;

  private pipe: Pipe | null = null;
  private cd = 0; // can't re-attach to a pipe for a moment after leaving one
  private prevJump = false;
  private knock = new THREE.Vector2();
  private climbPhase = 0;
  private back = false; // backing up (moving opposite the facing)

  private body: THREE.Group = new THREE.Group();
  private legs: THREE.Mesh[] = [];
  private tail: THREE.Object3D[] = [];
  private t = 0;
  private mast: THREE.Mesh; // post lifting the tail into rotor position
  private blur: THREE.Mesh; // faint disc: the spinning tail's motion blur
  private spin = 0; // rotor spool-up, 0..1
  private rotor = 0; // rotor angle
  private tiara = new THREE.Group();

  /** America's Next Top Rat */
  crown(): void {
    this.tiara.visible = true;
  }

  /** Toggle Predator-style active camouflage. Returns whether cloak state changed. */
  toggleCloak(): boolean {
    if (this.cloaked) {
      this.cloaked = false;
      return true;
    }
    if (this.cloakCooldown > 0 || this.cloak < 0.35) return false;
    if (this.disguisePhase !== 'off') this.cancelDisguise();
    this.cloaked = true;
    return true;
  }

  /** Summon 3 helper rats to stack into a trench coat & fedora human disguise (or scatter them). */
  toggleDisguise(): boolean {
    if (this.mode === 'climb') return false;
    if (this.disguisePhase === 'active' || this.disguisePhase === 'summon') {
      this.cancelDisguise();
      return true;
    }
    if (this.disguisePhase === 'scatter') return false;
    this.cloaked = false;
    this.flying = false;
    this.disguisePhase = 'summon';
    this.disguiseT = 0;
    this.disguised = true;
    this.disguiseRoot.visible = true;
    this.coatGroup.visible = false;
    for (const h of this.helpers) h.group.visible = true;
    return true;
  }

  /** Scatter the 3 helper rats and drop the trench coat disguise. */
  cancelDisguise(): void {
    if (this.disguisePhase === 'off' || this.disguisePhase === 'scatter') return;
    this.disguised = false;
    this.disguisePhase = 'scatter';
    this.disguiseT = 0;
    this.body.visible = true;
    this.coatGroup.visible = false;
    for (const h of this.helpers) h.group.visible = true;
  }

  constructor(gradient: THREE.DataTexture) {
    this.cloakMat = new THREE.MeshToonMaterial({
      color: 0x70f0ff,
      emissive: 0x1a5870,
      emissiveIntensity: 0.45,
      gradientMap: gradient,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    const toon = (color: number) => new THREE.MeshToonMaterial({ color, gradientMap: gradient });
    const fur = toon(0x7d746c);
    const belly = toon(0xb9aea0);
    const pink = toon(0xe79aa6);
    const black = new THREE.MeshBasicMaterial({ color: 0x14121c });

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = this.body) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      parent.add(m);
      return m;
    };

    // torso: a long egg
    const torso = add(new THREE.SphereGeometry(1, 16, 12), fur);
    torso.scale.set(0.27, 0.25, 0.55);
    torso.position.set(0, 0.28, -0.05);
    const under = add(new THREE.SphereGeometry(1, 12, 8), belly);
    under.scale.set(0.2, 0.16, 0.42);
    under.position.set(0, 0.2, -0.02);

    // head + snout
    const head = add(new THREE.SphereGeometry(1, 14, 10), fur);
    head.scale.set(0.17, 0.16, 0.2);
    head.position.set(0, 0.32, 0.5);
    const snout = add(new THREE.ConeGeometry(0.12, 0.28, 10), fur);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.29, 0.72);
    const nose = add(new THREE.SphereGeometry(0.045, 8, 6), pink);
    nose.position.set(0, 0.29, 0.87);

    // ears + eyes
    for (const s of [-1, 1]) {
      const ear = add(new THREE.SphereGeometry(1, 10, 8), pink);
      ear.scale.set(0.12, 0.13, 0.03);
      ear.position.set(s * 0.12, 0.47, 0.4);
      ear.rotation.y = s * 0.5;
      const eye = add(new THREE.SphereGeometry(0.035, 6, 6), black);
      eye.position.set(s * 0.1, 0.36, 0.62);
    }

    // the crown: hidden until the rat wins
    const gold = toon(0xffcf40);
    this.tiara.position.set(0, 0.46, 0.48);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.014, 5, 18), gold);
    band.rotation.x = Math.PI / 2;
    this.tiara.add(band);
    for (let i = -2; i <= 2; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.018, i === 0 ? 0.11 : 0.07, 5), gold);
      const a = i * 0.45 - Math.PI / 2;
      spike.position.set(Math.cos(a) * -0.09, 0.04, Math.sin(a) * -0.09);
      this.tiara.add(spike);
    }
    const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 5), toon(0x3ad0ff));
    jewel.position.set(0, 0.015, 0.095);
    this.tiara.add(jewel);
    this.tiara.visible = false;
    this.body.add(this.tiara);

    // paws
    const pawGeo = new THREE.SphereGeometry(0.075, 8, 6);
    for (const [x, z] of [[-0.14, 0.3], [0.14, 0.3], [-0.14, -0.3], [0.14, -0.3]]) {
      const paw = add(pawGeo, pink);
      paw.scale.set(1, 0.7, 1.5);
      paw.position.set(x, 0.07, z);
      this.legs.push(paw);
    }

    // helicopter tail: a mast on the back lifts the tail into a spinning rotor
    this.mast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.36, 6), pink);
    this.mast.position.set(0, 0.45, -0.03);
    this.mast.visible = false;
    this.body.add(this.mast);
    this.blur = new THREE.Mesh(
      new THREE.CircleGeometry(1.2, 28),
      new THREE.MeshBasicMaterial({ color: 0xe79aa6, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.blur.rotation.x = -Math.PI / 2;
    this.blur.position.set(0, HUB_Y, HUB_Z);
    this.blur.visible = false;
    this.body.add(this.blur);

    // tail: chain of segments that whip as we move
    let parent: THREE.Object3D = this.body;
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0.24 : 0, i === 0 ? -0.55 : -0.2);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035 - i * 0.004, 0.04 - i * 0.004, 0.22, 6), pink);
      m.rotation.x = Math.PI / 2;
      m.position.z = -0.1;
      m.castShadow = true;
      seg.add(m);
      parent.add(seg);
      this.tail.push(seg);
      parent = seg;
    }

    this.group.rotation.order = 'YXZ';
    this.group.scale.setScalar(RAT_SCALE);
    this.group.add(this.body);

    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh && o !== this.blur) {
        this.cloakParts.push({ mesh: o, mat: o.material, shadow: o.castShadow });
      }
    });

    // ---- 3 summoned helper rats + classic trench coat & fedora human disguise (world-metre scale) ----
    this.disguiseRoot.scale.setScalar(1 / RAT_SCALE);
    this.disguiseRoot.visible = false;
    this.group.add(this.disguiseRoot);

    const helperFurs = [0x8c8176, 0x6b625a, 0x998b7c];
    const helperAngles = [-2.15, 0.0, 2.15];
    for (let hi = 0; hi < 3; hi++) {
      const hg = new THREE.Group();
      hg.scale.setScalar(RAT_SCALE * 0.96);
      const hFur = toon(helperFurs[hi]);
      const hAdd = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        hg.add(m);
        return m;
      };
      const ht = hAdd(new THREE.SphereGeometry(1, 12, 10), hFur);
      ht.scale.set(0.27, 0.25, 0.54);
      ht.position.set(0, 0.28, -0.05);
      const hh = hAdd(new THREE.SphereGeometry(1, 10, 8), hFur);
      hh.scale.set(0.17, 0.16, 0.2);
      hh.position.set(0, 0.32, 0.5);
      const hs = hAdd(new THREE.ConeGeometry(0.11, 0.26, 8), hFur);
      hs.rotation.x = Math.PI / 2;
      hs.position.set(0, 0.29, 0.72);
      const hn = hAdd(new THREE.SphereGeometry(0.045, 6, 6), pink);
      hn.position.set(0, 0.29, 0.86);
      for (const s of [-1, 1]) {
        const ear = hAdd(new THREE.SphereGeometry(1, 8, 6), pink);
        ear.scale.set(0.11, 0.12, 0.03);
        ear.position.set(s * 0.12, 0.46, 0.4);
        const eye = hAdd(new THREE.SphereGeometry(0.032, 6, 6), black);
        eye.position.set(s * 0.09, 0.36, 0.62);
      }
      const hLegs: THREE.Mesh[] = [];
      for (const [lx, lz] of [[-0.18, 0.28], [0.18, 0.28], [-0.18, -0.28], [0.18, -0.28]]) {
        const leg = hAdd(new THREE.SphereGeometry(0.09, 6, 6), pink);
        leg.position.set(lx, 0.08, lz);
        hLegs.push(leg);
      }
      const hTail = hAdd(new THREE.CylinderGeometry(0.025, 0.045, 0.85, 6), pink);
      hTail.rotation.x = Math.PI / 2 - 0.18;
      hTail.position.set(0, 0.22, -0.92);

      hg.visible = false;
      this.disguiseRoot.add(hg);
      this.helpers.push({ group: hg, legs: hLegs, angle: helperAngles[hi] });
    }

    // ---- Trench coat + wide-brimmed fedora hat + sneaky rat details ----
    const coatMat = toon(0xcab48a); // classic khaki trench coat
    const coatDark = toon(0xb59c72); // upturned collar, lapels & storm flap
    coatDark.side = THREE.DoubleSide;
    const beltMat = toon(0x6c5135);
    const buckleMat = toon(0xe0b844);
    const hatMat = toon(0x5a4130); // classic brown fedora
    const bandMat = toon(0x281e18);
    const shadesMat = new THREE.MeshBasicMaterial({ color: 0x16161e });
    const cAdd = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = this.coatGroup) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // contoured flared trench coat body (wider across shoulders, slightly oval front-to-back)
    const coatLower = cAdd(new THREE.CylinderGeometry(0.24, 0.36, 0.9, 16), coatMat);
    coatLower.scale.set(1.08, 1, 0.82);
    coatLower.position.set(0, 0.55, 0);
    const coatUpper = cAdd(new THREE.CylinderGeometry(0.29, 0.24, 0.46, 16), coatMat);
    coatUpper.scale.set(1.12, 1, 0.78);
    coatUpper.position.set(0, 1.22, 0);
    // smooth rounded shoulders & tailored storm-flap yoke (no boxy blocks)
    const shoulders = cAdd(new THREE.SphereGeometry(0.32, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), coatDark);
    shoulders.scale.set(1.12, 0.52, 0.76);
    shoulders.position.set(0, 1.4, 0);
    // double-breasted notched lapels framing the upper chest
    for (const s of [-1, 1]) {
      const lapel = cAdd(new THREE.ConeGeometry(0.085, 0.28, 4), coatDark);
      lapel.scale.set(1.0, 1.0, 0.28);
      lapel.position.set(s * 0.11, 1.38, 0.21);
      lapel.rotation.z = -s * 0.34;
      lapel.rotation.x = -0.18;
    }
    // upturned mystery collar flaring slightly around the top rat's neck
    const collar = cAdd(new THREE.CylinderGeometry(0.22, 0.18, 0.18, 16, 1, true), coatDark);
    collar.scale.set(1.02, 1, 0.92);
    collar.position.set(0, 1.56, 0);
    // waist belt + brass buckle
    const belt = cAdd(new THREE.CylinderGeometry(0.255, 0.255, 0.08, 16), beltMat);
    belt.scale.set(1.08, 1, 0.82);
    belt.position.set(0, 1.0, 0);
    const buckle = cAdd(new THREE.BoxGeometry(0.11, 0.095, 0.035), buckleMat);
    buckle.position.set(0, 1.0, 0.215);
    // double-breasted coat buttons
    for (const bx of [-0.085, 0.085]) {
      for (const by of [0.82, 1.12, 1.3]) {
        const btn = cAdd(new THREE.SphereGeometry(0.023, 6, 6), beltMat);
        btn.position.set(bx, by, 0.22);
      }
    }
    // two swinging trench-coat sleeves with smooth rounded shoulder caps
    for (const s of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(s * 0.31, 1.41, 0);
      const shoulderCap = cAdd(new THREE.SphereGeometry(0.098, 12, 10), coatMat, arm);
      shoulderCap.scale.set(1.05, 0.92, 0.95);
      const sleeve = cAdd(new THREE.CylinderGeometry(0.086, 0.072, 0.54, 12), coatMat, arm);
      sleeve.position.set(0.015 * s, -0.27, 0);
      sleeve.rotation.z = s * 0.05;
      const cuff = cAdd(new THREE.CylinderGeometry(0.078, 0.078, 0.06, 12), coatDark, arm);
      cuff.position.set(0.028 * s, -0.52, 0);
      const paw = cAdd(new THREE.SphereGeometry(0.052, 8, 6), pink, arm);
      paw.position.set(0.028 * s, -0.57, 0.01);
      this.coatGroup.add(arm);
      this.coatArms.push(arm);
    }
    // tiny scurrying rat feet peeking beneath the coat hem
    for (const fx of [-0.14, 0.14]) {
      const foot = new THREE.Group();
      foot.position.set(fx, 0.09, 0);
      const shoe = cAdd(new THREE.SphereGeometry(0.075, 8, 6), pink, foot);
      shoe.scale.set(0.9, 0.55, 1.55);
      shoe.position.set(0, -0.04, 0.06);
      this.coatGroup.add(foot);
      this.coatFeet.push(foot);
    }
    // 3 sneaky pink rat tails poking out the back slit of the trench coat
    for (let ti = 0; ti < 3; ti++) {
      const tPivot = new THREE.Group();
      tPivot.position.set((ti - 1) * 0.09, 0.32 + ti * 0.12, -0.32);
      const tMesh = cAdd(new THREE.CylinderGeometry(0.014, 0.022, 0.34, 6), pink, tPivot);
      tMesh.rotation.x = Math.PI / 2 - 0.35;
      tMesh.position.set(0, -0.04, -0.16);
      this.coatGroup.add(tPivot);
      this.coatTails.push(tPivot);
    }
    // top rat head peeking above the upturned collar + cool sunglasses + wide-brimmed fedora
    const topHead = cAdd(new THREE.SphereGeometry(0.145, 12, 10), fur);
    topHead.scale.set(1, 0.92, 1.15);
    topHead.position.set(0, 1.66, 0.04);
    const topSnout = cAdd(new THREE.ConeGeometry(0.075, 0.18, 8), fur);
    topSnout.rotation.x = Math.PI / 2;
    topSnout.position.set(0, 1.64, 0.22);
    const topNose = cAdd(new THREE.SphereGeometry(0.03, 6, 6), pink);
    topNose.position.set(0, 1.64, 0.31);
    for (const s of [-1, 1]) {
      const ear = cAdd(new THREE.SphereGeometry(0.075, 8, 6), pink);
      ear.scale.set(0.85, 0.95, 0.25);
      ear.position.set(s * 0.12, 1.74, -0.01);
      const lens = cAdd(new THREE.BoxGeometry(0.085, 0.055, 0.025), shadesMat);
      lens.position.set(s * 0.058, 1.68, 0.19);
    }
    const bridge = cAdd(new THREE.BoxGeometry(0.04, 0.018, 0.02), shadesMat);
    bridge.position.set(0, 1.685, 0.19);
    // classic detective fedora tilted slightly forward
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 1.77, 0.02);
    hatGroup.rotation.x = 0.08;
    const brim = cAdd(new THREE.CylinderGeometry(0.32, 0.34, 0.032, 16), hatMat, hatGroup);
    brim.position.y = 0;
    const crown = cAdd(new THREE.CylinderGeometry(0.15, 0.185, 0.19, 14), hatMat, hatGroup);
    crown.position.y = 0.1;
    const ribbon = cAdd(new THREE.CylinderGeometry(0.188, 0.19, 0.045, 14), bandMat, hatGroup);
    ribbon.position.y = 0.035;
    this.coatGroup.add(hatGroup);

    this.coatGroup.visible = false;
    this.disguiseRoot.add(this.coatGroup);
  }

  spawn(p: THREE.Vector3): void {
    this.pos.copy(p);
    this.vy = 0;
    this.fuel = MAX_FUEL;
    this.cloak = MAX_CLOAK;
    this.cloaked = false;
    this.cloakCooldown = 0;
    this.disguised = false;
    this.disguisePhase = 'off';
    this.disguiseT = 0;
    this.disguiseRoot.visible = false;
    this.coatGroup.visible = false;
    this.body.visible = true;
    for (const h of this.helpers) h.group.visible = false;
    this.grounded = true;
    this.mode = 'walk';
    this.pipe = null;
    this.knock.set(0, 0);
    this.speed = 0;
  }

  /** Grab a pipe (optionally at a given height). */
  attach(p: Pipe, y = this.pos.y): void {
    this.mode = 'climb';
    this.pipe = p;
    this.pos.set(p.x + p.nx * 0.11, y, p.z + p.nz * 0.11);
    this.vy = 0;
    this.speed = 0;
    this.knock.set(0, 0);
    this.yaw = Math.atan2(-p.nx, -p.nz);
  }

  /** Returns false while invulnerable. */
  hit(fromX: number, fromZ: number): boolean {
    if (this.hurt > 0) return false;
    this.hurt = 1.8;
    if (this.disguisePhase !== 'off') this.cancelDisguise();
    if (this.mode === 'climb') {
      this.mode = 'walk';
      this.pipe = null;
      this.cd = 0.8;
    }
    const dx = this.pos.x - fromX, dz = this.pos.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    this.knock.set((dx / l) * 6, (dz / l) * 6);
    this.vy = 5;
    this.grounded = false;
    return true;
  }

  update(dt: number, input: MoveInput, level: Level): void {
    this.hurt = Math.max(0, this.hurt - dt);
    this.cd = Math.max(0, this.cd - dt);
    this.updateCloak(dt);
    const jumpEdge = input.jump && !this.prevJump;
    this.prevJump = input.jump;

    if (this.mode === 'climb') {
      this.climb(dt, input, jumpEdge, level);
      this.animate(dt);
      return;
    }

    let len: number;
    if (input.camYaw !== undefined) {
      // camera-relative steering (GTA-style): WASD moves relative to camera, rat turns toward movement direction
      const fx = -Math.sin(input.camYaw), fz = -Math.cos(input.camYaw);
      const rx = Math.cos(input.camYaw), rz = -Math.sin(input.camYaw);
      const mx = rx * input.x + fx * input.z;
      const mz = rz * input.x + fz * input.z;
      len = Math.min(1, Math.hypot(mx, mz));
      this.back = false;
      if (len > 0.05) {
        const target = Math.atan2(mx, mz);
        let dy = target - this.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += dy * Math.min(1, dt * 14);
      }
    } else {
      // rat-relative steering (touch / gamepad): x turns, z runs forward (or backs up). The camera follows the facing.
      const turn = THREE.MathUtils.clamp(input.x, -1, 1);
      this.yaw -= turn * TURN_RATE * dt;
      const fwd = THREE.MathUtils.clamp(input.z, -1, 1);
      len = Math.abs(fwd);
      if (len > 0.05) this.back = fwd < 0;
    }
    const top = (input.sprint ? 7.5 : 4.4) * (this.flying ? FLY_SPEED_MULT : 1) * (this.back ? 0.5 : 1) * (this.disguised ? 0.85 : 1); // flying flag is last frame's
    const want = len * top;
    this.speed += (want - this.speed) * Math.min(1, dt * 14); // snappy accel, rat-like
    const mag = len > 0.05 ? len : 0;
    // keep gliding along the facing direction while speed decays, so stops aren't instant
    const sgn = this.back ? -1 : 1;
    const dirX = Math.sin(this.yaw) * sgn;
    const dirZ = Math.cos(this.yaw) * sgn;
    this.pos.x += dirX * this.speed * dt + this.knock.x * dt;
    this.pos.z += dirZ * this.speed * dt + this.knock.y * dt;
    this.knock.multiplyScalar(Math.exp(-dt * (this.grounded ? 8 : 1.2)));

    level.collider.pushOut(this.pos, RAT_RADIUS, STEP);

    // run at a drainpipe to start climbing (not while stacked in a trench coat)
    if (!this.disguised && this.cd <= 0 && this.speed > 1.5 && mag > 0.05) {
      for (const p of level.pipes) {
        if (this.pos.y > p.top - 0.6) continue;
        const ax = p.x + p.nx * 0.32, az = p.z + p.nz * 0.32;
        if (Math.hypot(this.pos.x - ax, this.pos.z - az) < 0.34 && dirX * -p.nx + dirZ * -p.nz > 0.5) {
          this.attach(p);
          return;
        }
      }
    }

    const ground = level.collider.ground(this.pos.x, this.pos.z, this.pos.y, RAT_RADIUS * 0.6, STEP);

    if (input.jump && this.grounded) {
      this.vy = JUMP;
      this.grounded = false;
      this.jumped = true;
    }
    // tail-rotor flight: hold space in the air (disabled while inside the trench coat)
    this.flying = !this.disguised && input.jump && !this.grounded && this.fuel > 0;
    if (this.flying) {
      this.fuel = Math.max(0, this.fuel - dt);
      this.vy = Math.min(MAX_RISE, this.vy + THRUST * dt);
    } else if (this.grounded) {
      this.fuel = Math.min(MAX_FUEL, this.fuel + REFUEL * dt);
    }
    this.vy -= GRAVITY * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= ground) {
      this.pos.y = ground;
      this.vy = 0;
      this.grounded = true;
    } else if (this.pos.y > ground + 0.05) {
      this.grounded = false;
    }

    this.updateDisguise(dt);
    this.animate(dt);
  }

  private updateDisguise(dt: number): void {
    if (this.disguisePhase === 'off') return;
    this.disguiseT += dt;
    const run = Math.min(1, this.speed / 4.2);

    if (this.disguisePhase === 'summon') {
      const SUMMON_DUR = 0.85;
      const u = Math.min(1, this.disguiseT / SUMMON_DUR);
      if (u < 0.52) {
        // 3 helper rats pop in around the player rat, sprint inward, and leap into a 4-rat totem stack
        const k = u / 0.52;
        const ease = 1 - (1 - k) * (1 - k);
        this.body.visible = true;
        this.coatGroup.visible = false;
        this.helpers.forEach((h, i) => {
          const r = (1 - ease) * 2.1;
          const hop = Math.sin(k * Math.PI) * (0.45 + i * 0.28);
          const stackY = ease * (0.34 + i * 0.34);
          h.group.visible = true;
          h.group.scale.setScalar(RAT_SCALE * 0.96 * Math.min(1, k * 3));
          h.group.position.set(Math.sin(h.angle) * r, stackY + hop * (1 - ease * 0.4), Math.cos(h.angle) * r);
          h.group.rotation.y = h.angle + Math.PI;
          h.legs.forEach((leg, li) => {
            leg.position.z = (li < 2 ? 0.28 : -0.28) + Math.sin(this.disguiseT * 28 + li * 1.6) * 0.14;
          });
        });
      } else {
        // Trench coat + fedora pops/unfolds over the 4-rat stack with an elastic bounce!
        const k = (u - 0.52) / 0.48;
        const pop = k < 0.7 ? (k / 0.7) * 1.1 : 1.1 - ((k - 0.7) / 0.3) * 0.1;
        this.body.visible = false;
        for (const h of this.helpers) h.group.visible = false;
        this.coatGroup.visible = true;
        this.coatGroup.scale.set(pop, pop, pop);
        this.coatGroup.rotation.z = Math.sin(k * Math.PI * 2) * 0.08 * (1 - k);
      }
      if (u >= 1) {
        this.disguisePhase = 'active';
        this.coatGroup.scale.set(1, 1, 1);
      }
    } else if (this.disguisePhase === 'active') {
      this.body.visible = false;
      this.coatGroup.visible = true;
      const walkPh = this.t * 1.35;
      // Comical top-heavy trench coat wobble + tiny scurrying feet + wiggling back tails
      this.coatGroup.rotation.z = Math.sin(walkPh) * (0.04 + 0.09 * run);
      this.coatGroup.rotation.x = run * 0.06;
      this.coatGroup.position.y = Math.abs(Math.sin(walkPh)) * 0.045 * run;
      this.coatArms.forEach((arm, i) => {
        arm.rotation.x = Math.sin(walkPh + i * Math.PI) * 0.45 * run;
        arm.rotation.z = (i === 0 ? -1 : 1) * (0.08 + 0.06 * run);
      });
      this.coatFeet.forEach((foot, i) => {
        const ph = walkPh * 1.6 + i * Math.PI;
        foot.position.z = Math.sin(ph) * 0.14 * run;
        foot.position.y = 0.09 + Math.max(0, Math.cos(ph)) * 0.06 * run;
      });
      this.coatTails.forEach((tail, i) => {
        tail.rotation.y = Math.sin(this.t * 2.4 + i * 1.7) * (0.28 + 0.25 * run);
      });
    } else if (this.disguisePhase === 'scatter') {
      const SCATTER_DUR = 0.55;
      const u = Math.min(1, this.disguiseT / SCATTER_DUR);
      this.body.visible = true;
      this.coatGroup.visible = false;
      this.helpers.forEach((h, i) => {
        const r = u * 2.8;
        const hop = Math.sin(Math.min(1, u * 1.4) * Math.PI) * (0.55 + i * 0.18);
        const fadeScale = u > 0.72 ? 1 - (u - 0.72) / 0.28 : 1;
        h.group.visible = true;
        h.group.scale.setScalar(RAT_SCALE * 0.96 * Math.max(0.01, fadeScale));
        h.group.position.set(Math.sin(h.angle) * r, hop, Math.cos(h.angle) * r);
        h.group.rotation.y = h.angle;
        h.legs.forEach((leg, li) => {
          leg.position.z = (li < 2 ? 0.28 : -0.28) + Math.sin(this.disguiseT * 30 + li * 1.6) * 0.15;
        });
      });
      if (u >= 1) {
        this.disguisePhase = 'off';
        this.disguiseRoot.visible = false;
        for (const h of this.helpers) h.group.visible = false;
      }
    }
  }

  private updateCloak(dt: number): void {
    this.cloakTime += dt;
    if (this.cloaked) {
      this.cloak = Math.max(0, this.cloak - dt);
      if (this.cloak <= 0) {
        this.cloaked = false;
        this.cloakCooldown = CLOAK_COOLDOWN;
      }
    } else if (this.cloakCooldown > 0) {
      this.cloakCooldown = Math.max(0, this.cloakCooldown - dt);
    } else {
      this.cloak = Math.min(MAX_CLOAK, this.cloak + RECLOAK * dt);
    }

    if (this.cloaked !== this.wasCloaked) {
      this.wasCloaked = this.cloaked;
      for (const p of this.cloakParts) {
        p.mesh.material = this.cloaked ? this.cloakMat : p.mat;
        p.mesh.castShadow = this.cloaked ? false : p.shadow;
      }
    }
    if (this.cloaked) {
      // Predator active-camo shimmer: slightly more visible when moving fast or low on charge
      const move = Math.min(1, this.speed / 7.5);
      const low = this.cloak < 1.0 ? 0.14 * Math.abs(Math.sin(this.cloakTime * 28)) : 0;
      this.cloakMat.opacity = 0.13 + move * 0.08 + Math.sin(this.cloakTime * 18) * 0.03 + low;
    }
  }

  private climb(dt: number, input: MoveInput, jumpEdge: boolean, level: Level): void {
    const p = this.pipe!;
    const ax = p.x + p.nx * 0.11, az = p.z + p.nz * 0.11;
    const k = Math.min(1, dt * 20);
    this.pos.x += (ax - this.pos.x) * k;
    this.pos.z += (az - this.pos.z) * k;

    const v = input.z * (input.sprint ? 4.2 : 2.6);
    this.pos.y += v * dt;
    this.climbPhase += v * dt * 5;

    if (jumpEdge) {
      // kick off the wall into the alley
      this.mode = 'walk';
      this.pipe = null;
      this.cd = 0.5;
      this.knock.set(p.nx * 4.2, p.nz * 4.2);
      this.vy = 6;
      this.grounded = false;
      this.yaw = Math.atan2(p.nx, p.nz);
      this.jumped = true;
      return;
    }
    if (v > 0 && this.pos.y >= p.top - 0.1) {
      // scramble over the parapet onto the roof
      this.pos.set(p.x - p.nx * 0.7, p.top, p.z - p.nz * 0.7);
      this.mode = 'walk';
      this.pipe = null;
      this.cd = 0.6;
      this.vy = 0;
      this.grounded = true;
      return;
    }
    const g = level.collider.ground(ax, az, this.pos.y, 0.2, STEP);
    if (v < 0 && this.pos.y <= g) {
      // back down at the bottom
      this.pos.set(p.x + p.nx * 0.35, g, p.z + p.nz * 0.35);
      this.mode = 'walk';
      this.pipe = null;
      this.cd = 0.5;
      this.vy = 0;
      this.grounded = true;
      this.yaw = Math.atan2(p.nx, p.nz);
    }
  }

  private animate(dt: number): void {
    const climbing = this.mode === 'climb';
    this.t += dt * (2 + this.speed * 1.6);
    const run = Math.min(1, this.speed / 5);
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    this.group.visible = this.hurt <= 0 || Math.floor(this.hurt * 14) % 2 === 0; // blink while invulnerable

    if (climbing) {
      // nose to the sky, belly on the pipe
      this.group.rotation.x = -Math.PI / 2;
      this.group.position.y += 0.55 * RAT_SCALE;
      this.body.position.y = 0;
      this.body.rotation.x = 0;
      this.legs.forEach((leg, i) => {
        const ph = this.climbPhase + (i % 2) * Math.PI;
        leg.position.z = (i < 2 ? 0.3 : -0.3) + Math.sin(ph) * 0.14;
        leg.position.y = 0.07;
      });
      this.spin = 0;
      this.mast.visible = false;
      this.blur.visible = false;
      this.tail[0].position.set(0, 0.24, -0.55);
      this.tail.forEach((seg, i) => {
        seg.rotation.y = Math.sin(this.t * 1.5 - i * 0.7) * 0.15;
        seg.rotation.x = -0.05;
      });
      return;
    }

    this.group.rotation.x = 0;
    // bounding gait
    const air = this.grounded ? 0 : 1;
    this.body.position.y = Math.abs(Math.sin(this.t * 2)) * 0.07 * run * (1 - air);
    this.body.rotation.x = air ? THREE.MathUtils.clamp(-this.vy * 0.04, -0.5, 0.4) : Math.sin(this.t * 2) * 0.05 * run;
    this.legs.forEach((leg, i) => {
      const ph = this.t * 2 + (i < 2 ? 0 : Math.PI) + (i % 2) * 0.4;
      leg.position.z = (i < 2 ? 0.3 : -0.3) + Math.sin(ph) * 0.12 * run;
      leg.position.y = 0.07 + Math.max(0, Math.cos(ph)) * 0.07 * run;
    });
    // helicopter tail: spool the rotor up while flying, down otherwise
    this.spin = THREE.MathUtils.clamp(this.spin + (this.flying ? 6 : -4) * dt, 0, 1);
    this.rotor = (this.rotor + this.spin * 32 * dt) % (Math.PI * 2);
    const k = this.spin;
    this.mast.visible = k > 0;
    this.mast.scale.y = k;
    this.mast.position.y = 0.27 + 0.18 * k;
    this.blur.visible = k > 0.3;
    (this.blur.material as THREE.MeshBasicMaterial).opacity = 0.22 * k * k;
    this.tail.forEach((seg, i) => {
      const walkY = Math.sin(this.t * 2 - i * 0.7) * (0.12 + run * 0.25);
      const walkX = i === 0 ? -0.35 : -0.04 - air * 0.08;
      if (i === 0) {
        seg.position.set(0, THREE.MathUtils.lerp(0.24, HUB_Y, k), THREE.MathUtils.lerp(-0.55, HUB_Z, k));
        seg.rotation.y = k > 0 ? this.rotor : walkY;
      } else {
        seg.rotation.y = THREE.MathUtils.lerp(walkY, 0.08, k); // slight sweep, trailing the spin
      }
      seg.rotation.x = THREE.MathUtils.lerp(walkX, 0, k);
    });
  }
}
