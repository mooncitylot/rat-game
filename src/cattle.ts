import * as THREE from 'three';
import { markHeat } from './ink';

type P2 = [number, number];

interface PastureBounds {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

type CowState = 'graze' | 'wander' | 'flee';
type BullState = 'graze' | 'wander' | 'windup' | 'charge' | 'recover';

interface Animal {
  kind: 'cow' | 'bull';
  group: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legs: THREE.Object3D[];
  tail: THREE.Object3D;
  mark: THREE.Mesh;
  pasture: PastureBounds;
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  state: CowState | BullState;
  timer: number;
  gait: number;
  hitCooldown: number;
}

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Procedural black-and-white Holstein cow spot texture. */
function holsteinTexture(seed: number, spotColor: string, baseColor = '#f4f0e8'): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const r = rng(seed);
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = spotColor;
  for (let i = 0; i < 14; i++) {
    const cx = r() * S, cy = r() * S;
    const rx = 18 + r() * 34, ry = 14 + r() * 28;
    const rot = r() * Math.PI;
    // wrap across tile seams so spots never clip harshly
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        ctx.beginPath();
        ctx.ellipse(cx + ox, cy + oy, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function angleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Livestock herds living in the hay fields (pastures):
 * - Cows graze and wander peacefully, but spook and flee when the rat approaches.
 * - Bulls patrol the pasture, lower their horns & paw the ground when they spot the rat, then charge.
 */
export class Livestock {
  readonly group = new THREE.Group();
  private animals: Animal[] = [];
  private rand = rng(51509);

  constructor(
    parks: { k: string; p: P2[] }[],
    private terrainAt: (x: number, z: number) => number,
    gradient: THREE.DataTexture,
  ) {
    const toon = (c: number, map?: THREE.Texture) =>
      new THREE.MeshToonMaterial({ color: c, gradientMap: gradient, map: map ?? null });

    const cowTex1 = holsteinTexture(101, '#262528', '#f6f2ea');
    const cowTex2 = holsteinTexture(202, '#6b4228', '#f2e8d4');
    const cowMats = [toon(0xffffff, cowTex1), toon(0xffffff, cowTex2), toon(0xc89a68)];
    const bullMats = [toon(0x272424), toon(0x4b261a)];
    const snoutPink = toon(0xe6a5a8);
    const snoutDark = toon(0x3a3230);
    const hornMat = toon(0xe8dec6);
    const hoofMat = toon(0x23201e);
    const udderMat = toon(0xf0b2b8);
    const brassMat = toon(0xdcb03a);
    const eyeWhite = new THREE.MeshBasicMaterial({ color: 0x161418 });
    const eyeFierce = new THREE.MeshBasicMaterial({ color: 0xffd24c });
    const alertMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
    const spookMat = new THREE.MeshBasicMaterial({ color: 0xffd84a });

    const pastures: PastureBounds[] = [];
    for (const p of parks) {
      if (p.k !== 'pasture' || p.p.length < 3) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of p.p) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      pastures.push({ x0: x0 + 3.2, x1: x1 - 3.2, z0: z0 + 3.2, z1: z1 - 3.2 });
    }

    const buildMesh = (kind: 'cow' | 'bull', coatMat: THREE.Material) => {
      const root = new THREE.Group();
      const body = new THREE.Group();
      root.add(body);
      const isBull = kind === 'bull';

      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = body) => {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        m.receiveShadow = true;
        parent.add(m);
        return m;
      };

      // barrel torso
      const torsoW = isBull ? 0.96 : 0.84;
      const torsoH = isBull ? 0.94 : 0.86;
      const torsoL = isBull ? 2.15 : 1.98;
      const torso = add(new THREE.BoxGeometry(torsoW, torsoH, torsoL), coatMat);
      torso.position.set(0, 1.24, 0);

      // muscular shoulder hump for bulls, soft rump/udder for cows
      if (isBull) {
        const hump = add(new THREE.BoxGeometry(torsoW + 0.14, 0.42, 0.95), coatMat);
        hump.position.set(0, 1.66, 0.48);
        const dewlap = add(new THREE.BoxGeometry(0.46, 0.44, 0.56), coatMat);
        dewlap.position.set(0, 0.92, 0.84);
      } else {
        const udder = add(new THREE.SphereGeometry(0.24, 10, 8), udderMat);
        udder.scale.set(1.05, 0.72, 1.15);
        udder.position.set(0, 0.78, -0.45);
      }

      // articulated head group (pivots at neck so cows can graze and bulls can lower horns to charge)
      const head = new THREE.Group();
      head.position.set(0, isBull ? 1.52 : 1.44, torsoL * 0.52);
      body.add(head);

      const neck = add(new THREE.BoxGeometry(isBull ? 0.62 : 0.48, isBull ? 0.56 : 0.48, 0.48), coatMat, head);
      neck.position.set(0, -0.02, 0.12);

      const skull = add(new THREE.BoxGeometry(isBull ? 0.58 : 0.48, isBull ? 0.52 : 0.46, 0.64), coatMat, head);
      skull.position.set(0, 0.04, 0.48);

      const snout = add(new THREE.BoxGeometry(isBull ? 0.46 : 0.4, 0.3, 0.28), isBull ? snoutDark : snoutPink, head);
      snout.position.set(0, -0.06, 0.84);

      // eyes & ears
      for (const s of [-1, 1]) {
        const ear = add(new THREE.BoxGeometry(0.26, 0.12, 0.14), coatMat, head);
        ear.position.set(s * (isBull ? 0.38 : 0.32), 0.14, 0.36);
        ear.rotation.z = -s * 0.25;

        const eye = add(new THREE.SphereGeometry(0.055, 8, 6), isBull ? eyeFierce : eyeWhite, head);
        eye.position.set(s * (isBull ? 0.28 : 0.23), 0.12, 0.66);
      }

      // horns (bulls get large sweeping curved ivory horns + brass nose ring; cows get short nubs)
      if (isBull) {
        for (const s of [-1, 1]) {
          const hornBase = add(new THREE.ConeGeometry(0.085, 0.48, 7), hornMat, head);
          hornBase.position.set(s * 0.38, 0.28, 0.46);
          hornBase.rotation.z = -s * 1.15;
          hornBase.rotation.x = 0.25;
          const hornTip = add(new THREE.ConeGeometry(0.06, 0.38, 7), hornMat, head);
          hornTip.position.set(s * 0.6, 0.42, 0.6);
          hornTip.rotation.x = 0.85;
          hornTip.rotation.z = -s * 0.25;
        }
        const ring = add(new THREE.TorusGeometry(0.095, 0.022, 6, 14), brassMat, head);
        ring.position.set(0, -0.14, 0.98);
      } else {
        for (const s of [-1, 1]) {
          const horn = add(new THREE.ConeGeometry(0.045, 0.22, 6), hornMat, head);
          horn.position.set(s * 0.2, 0.3, 0.42);
          horn.rotation.z = -s * 0.45;
        }
      }

      // 4 articulated legs with dark hooves (pivot at hip/shoulder)
      const legs: THREE.Object3D[] = [];
      const lx = torsoW * 0.36;
      const lz = torsoL * 0.36;
      for (const [x, z] of [[-lx, lz], [lx, lz], [-lx, -lz], [lx, -lz]]) {
        const hip = new THREE.Group();
        hip.position.set(x, 0.86, z);
        const upper = add(new THREE.BoxGeometry(isBull ? 0.22 : 0.18, 0.72, isBull ? 0.22 : 0.18), coatMat, hip);
        upper.position.y = -0.36;
        const hoof = add(new THREE.BoxGeometry(isBull ? 0.23 : 0.19, 0.16, isBull ? 0.24 : 0.2), hoofMat, hip);
        hoof.position.y = -0.78;
        body.add(hip);
        legs.push(hip);
      }

      // swishing tail + tuft
      const tail = new THREE.Group();
      tail.position.set(0, 1.48, -torsoL * 0.5);
      const tailRope = add(new THREE.CylinderGeometry(0.032, 0.024, 0.78, 6), coatMat, tail);
      tailRope.position.set(0, -0.36, -0.06);
      tailRope.rotation.x = 0.18;
      const tuft = add(new THREE.SphereGeometry(0.085, 7, 6), hoofMat, tail);
      tuft.scale.set(0.8, 1.4, 0.8);
      tuft.position.set(0, -0.76, -0.12);
      body.add(tail);

      // overhead alert/spook marker ("!")
      const mark = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.6, 6), isBull ? alertMat : spookMat);
      mark.rotation.x = Math.PI;
      mark.position.set(0, 2.55, torsoL * 0.55);
      mark.visible = false;
      root.add(mark);

      if (isBull) root.scale.setScalar(1.12);
      return { root, body, head, legs, tail, mark };
    };

    for (const pasture of pastures) {
      const w = pasture.x1 - pasture.x0;
      const d = pasture.z1 - pasture.z0;
      const area = w * d;
      const cowCount = Math.max(4, Math.min(7, Math.round(area / 2400)));
      const bullCount = area > 12000 ? 2 : 1;

      const spawn = (kind: 'cow' | 'bull', idx: number) => {
        const coatMat = kind === 'bull'
          ? bullMats[idx % bullMats.length]
          : cowMats[idx % cowMats.length];
        const parts = buildMesh(kind, coatMat);
        const x = pasture.x0 + this.rand() * w;
        const z = pasture.z0 + this.rand() * d;
        const yaw = this.rand() * Math.PI * 2;
        parts.root.position.set(x, this.terrainAt(x, z), z);
        parts.root.rotation.y = yaw;
        this.group.add(parts.root);
        this.animals.push({
          kind,
          group: parts.root,
          body: parts.body,
          head: parts.head,
          legs: parts.legs,
          tail: parts.tail,
          mark: parts.mark,
          pasture,
          x,
          z,
          yaw,
          tx: x,
          tz: z,
          state: 'graze',
          timer: 1 + this.rand() * 4,
          gait: this.rand() * Math.PI * 2,
          hitCooldown: 0,
        });
      };

      for (let i = 0; i < cowCount; i++) spawn('cow', i);
      for (let i = 0; i < bullCount; i++) spawn('bull', i);
    }

    markHeat(this.group);
  }

  /** Step all cows & bulls; returns hit coordinates if a charging bull rams the rat. */
  update(dt: number, rat: { pos: THREE.Vector3; hidden: boolean }): { hitX: number; hitZ: number } | null {
    const step = Math.min(dt, 0.05);
    let hit: { hitX: number; hitZ: number } | null = null;

    for (const a of this.animals) {
      const p = a.pasture;
      const dxRat = rat.pos.x - a.x;
      const dzRat = rat.pos.z - a.z;
      const distRat = Math.hypot(dxRat, dzRat);

      // skip simulation when far away from the rat
      if (distRat > 150) continue;

      if (a.hitCooldown > 0) a.hitCooldown = Math.max(0, a.hitCooldown - step);
      const groundY = this.terrainAt(a.x, a.z);
      const ratNearGround = rat.pos.y < groundY + 3.2;
      const ratVisible = !rat.hidden && ratNearGround;

      let speed = 0;
      let targetYaw = a.yaw;
      let turnRate = 3.2;
      let headPitch = 0;

      if (a.kind === 'cow') {
        // ---- COW: afraid of the rat, bolts away when the rat gets close ----
        if (ratVisible && distRat < 11.5) {
          a.state = 'flee';
          a.timer = 2.4;
        }
        if (a.state === 'flee') {
          a.timer -= step;
          a.mark.visible = distRat < 12;
          // steer directly away from the rat, nudging inward from pasture fences so cows don't corner-lock
          let fx = -dxRat / Math.max(distRat, 0.01);
          let fz = -dzRat / Math.max(distRat, 0.01);
          if (a.x < p.x0 + 5) fx += 1.2;
          if (a.x > p.x1 - 5) fx -= 1.2;
          if (a.z < p.z0 + 5) fz += 1.2;
          if (a.z > p.z1 - 5) fz -= 1.2;
          targetYaw = Math.atan2(fx, fz);
          turnRate = 7.0;
          speed = 6.8;
          headPitch = -0.22; // head up, startled
          if (distRat > 17.5 && a.timer <= 0) {
            a.state = 'wander';
            a.tx = p.x0 + this.rand() * (p.x1 - p.x0);
            a.tz = p.z0 + this.rand() * (p.z1 - p.z0);
            a.timer = 3 + this.rand() * 3;
          }
        } else if (a.state === 'wander') {
          a.mark.visible = false;
          const dtx = a.tx - a.x, dtz = a.tz - a.z;
          const d = Math.hypot(dtx, dtz);
          if (d < 1.5 || (a.timer -= step) <= 0) {
            a.state = 'graze';
            a.timer = 3 + this.rand() * 4.5;
          } else {
            targetYaw = Math.atan2(dtx, dtz);
            speed = 1.55;
            headPitch = 0.08;
          }
        } else {
          // graze
          a.mark.visible = false;
          headPitch = 0.58 + Math.sin(a.gait * 2.5) * 0.08;
          if ((a.timer -= step) <= 0) {
            a.state = 'wander';
            a.tx = p.x0 + this.rand() * (p.x1 - p.x0);
            a.tz = p.z0 + this.rand() * (p.z1 - p.z0);
            a.timer = 4 + this.rand() * 5;
          }
        }
      } else {
        // ---- BULL: territorial, lowers horns & paws ground, then charges the rat ----
        const ratInOrNearPasture =
          rat.pos.x > p.x0 - 8 && rat.pos.x < p.x1 + 8 && rat.pos.z > p.z0 - 8 && rat.pos.z < p.z1 + 8;

        if ((a.state === 'graze' || a.state === 'wander') && ratVisible && ratInOrNearPasture && distRat < 19) {
          a.state = 'windup';
          a.timer = 0.55;
        }

        if (a.state === 'windup') {
          a.mark.visible = true;
          targetYaw = Math.atan2(dxRat, dzRat);
          turnRate = 8.5;
          speed = 0;
          headPitch = 0.52; // lower horns aggressively
          if ((a.timer -= step) <= 0) {
            a.state = 'charge';
            a.timer = 3.6;
          }
        } else if (a.state === 'charge') {
          a.mark.visible = true;
          targetYaw = Math.atan2(dxRat, dzRat);
          turnRate = 2.9; // heavy momentum so a nimble rat can matador-dodge!
          speed = 10.6;
          headPitch = 0.62; // horns forward
          a.timer -= step;

          // check ram collision against rat
          if (a.hitCooldown <= 0 && distRat < 1.4 && rat.pos.y < groundY + 1.8) {
            hit = { hitX: a.x, hitZ: a.z };
            a.hitCooldown = 1.8;
            a.state = 'recover';
            a.timer = 1.6;
          } else if (a.timer <= 0 || !ratVisible || distRat > 25) {
            a.state = 'recover';
            a.timer = 1.4;
          }
        } else if (a.state === 'recover') {
          a.mark.visible = false;
          speed = 0;
          headPitch = 0.18;
          if ((a.timer -= step) <= 0) {
            a.state = 'wander';
            a.tx = p.x0 + this.rand() * (p.x1 - p.x0);
            a.tz = p.z0 + this.rand() * (p.z1 - p.z0);
            a.timer = 3 + this.rand() * 4;
          }
        } else if (a.state === 'wander') {
          a.mark.visible = false;
          const dtx = a.tx - a.x, dtz = a.tz - a.z;
          const d = Math.hypot(dtx, dtz);
          if (d < 1.5 || (a.timer -= step) <= 0) {
            a.state = 'graze';
            a.timer = 2.5 + this.rand() * 4;
          } else {
            targetYaw = Math.atan2(dtx, dtz);
            speed = 1.5;
            headPitch = 0.05;
          }
        } else {
          // graze
          a.mark.visible = false;
          headPitch = 0.5 + Math.sin(a.gait * 2.2) * 0.06;
          if ((a.timer -= step) <= 0) {
            a.state = 'wander';
            a.tx = p.x0 + this.rand() * (p.x1 - p.x0);
            a.tz = p.z0 + this.rand() * (p.z1 - p.z0);
            a.timer = 4 + this.rand() * 4;
          }
        }
      }

      // smooth turn & move within pasture boundaries
      const dYaw = angleDiff(targetYaw, a.yaw);
      a.yaw += Math.sign(dYaw) * Math.min(Math.abs(dYaw), turnRate * step);

      if (speed > 0.01) {
        const nx = a.x + Math.sin(a.yaw) * speed * step;
        const nz = a.z + Math.cos(a.yaw) * speed * step;
        const clampedX = Math.max(p.x0, Math.min(p.x1, nx));
        const clampedZ = Math.max(p.z0, Math.min(p.z1, nz));
        // if a charging bull slams into the fence edge, stop and recover
        if (a.state === 'charge' && (clampedX !== nx || clampedZ !== nz)) {
          a.state = 'recover';
          a.timer = 1.2;
        }
        a.x = clampedX;
        a.z = clampedZ;
      }

      // animate gait, head pitch, pawing, and tail swish
      a.gait += step * (speed > 0.1 ? speed * 2.2 : 1.4);
      const stride = speed > 0.1 ? Math.min(0.68, speed * 0.085) : 0;
      if (a.state === 'windup') {
        // front-right hoof aggressively paws the ground
        a.legs[0].rotation.x = 0;
        a.legs[1].rotation.x = Math.sin(a.gait * 8) * 0.55;
        a.legs[2].rotation.x = 0;
        a.legs[3].rotation.x = 0;
      } else {
        const s0 = Math.sin(a.gait) * stride;
        const s1 = Math.sin(a.gait + Math.PI) * stride;
        a.legs[0].rotation.x = s0;
        a.legs[1].rotation.x = s1;
        a.legs[2].rotation.x = s1;
        a.legs[3].rotation.x = s0;
      }
      a.body.position.y = speed > 4 ? Math.abs(Math.sin(a.gait * 2)) * 0.1 : 0;
      a.head.rotation.x += (headPitch - a.head.rotation.x) * Math.min(1, step * 8);
      a.tail.rotation.z = Math.sin(a.gait * (speed > 4 ? 3.5 : 1.6)) * (speed > 4 ? 0.45 : 0.22);

      a.group.position.set(a.x, this.terrainAt(a.x, a.z), a.z);
      a.group.rotation.y = a.yaw;
    }

    return hit;
  }
}
