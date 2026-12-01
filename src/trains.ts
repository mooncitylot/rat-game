import * as THREE from 'three';
import { cube, merge } from './transit';

type P2 = [number, number];

const CAR_LEN = 15, CAR_GAP = 0.7, CARS = 6;
const TRAIN_LEN = CARS * (CAR_LEN + CAR_GAP);
const DECK = 10.15; // the elevated deck's top sits 10 m over the terrain; wheels rest on it
const CRUISE = 17, ACCEL = 1.5, BRAKE = 1.7, DWELL = 11;

/**
 * One elevated track, resampled every 2 m. A closed loop (first point = last) wraps around; an open line gets
 * straight run-outs past both ends so trains can slide off-map.
 */
class Track {
  readonly p: THREE.Vector2[] = [];
  readonly cum: number[] = [0];
  readonly len: number;
  readonly closed: boolean;
  /** where the head of a stopping train halts, one per station */
  stops: { s: number; name: string }[] = [];
  platformSide = 1;

  constructor(pts: P2[]) {
    this.closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1;
    const pad = this.closed ? 0 : 220;
    const first = pts[0], second = pts[1], last = pts[pts.length - 1], prev = pts[pts.length - 2];
    const norm = (a: P2, b: P2): P2 => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    };
    const d0 = norm(second, first), d1 = norm(prev, last);
    const ext: P2[] = this.closed ? pts : [[first[0] + d0[0] * pad, first[1] + d0[1] * pad], ...pts, [last[0] + d1[0] * pad, last[1] + d1[1] * pad]];
    // resample every 2 m
    for (let i = 0; i + 1 < ext.length; i++) {
      const a = ext[i], b = ext[i + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(L / 2));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) this.p.push(new THREE.Vector2(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n));
    }
    for (let i = 1; i < this.p.length; i++) this.cum.push(this.cum[i - 1] + this.p[i].distanceTo(this.p[i - 1]));
    this.len = this.cum[this.cum.length - 1];
  }

  /** position and unit tangent at arc length s (clamped) */
  at(s: number, out: { x: number; z: number; tx: number; tz: number }): void {
    s = this.closed ? this.wrap(s) : THREE.MathUtils.clamp(s, 0, this.len - 1e-3);
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const a = this.p[lo], b = this.p[hi];
    const seg = this.cum[hi] - this.cum[lo] || 1;
    const t = (s - this.cum[lo]) / seg;
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.y + (b.y - a.y) * t;
    out.tx = (b.x - a.x) / seg;
    out.tz = (b.y - a.y) / seg;
  }

  /** arc length folded into 0..len (closed loops) */
  wrap(s: number): number {
    return ((s % this.len) + this.len) % this.len;
  }

  /** how far ahead (along the direction of travel) `to` is from `from`; on a loop, slightly behind reads as negative */
  ahead(from: number, to: number): number {
    if (!this.closed) return to - from;
    const d = this.wrap(to - from);
    return d > this.len - 5 ? d - this.len : d;
  }

  /** arc length of the track point nearest (x, z) */
  nearest(x: number, z: number): number {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.p.length; i++) {
      const d = (this.p[i].x - x) ** 2 + (this.p[i].y - z) ** 2;
      if (d < bd) { bd = d; best = this.cum[i]; }
    }
    return best;
  }
}

/** Stitch the mapped rail pieces into long runs, always continuing in the direction of travel. */
function chain(seed: number, polys: P2[][], used: Set<number>): P2[] {
  let run = polys[seed].slice();
  used.add(seed);
  const near = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 4;
  const dir = (a: P2, b: P2): P2 => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  };
  for (let grew = true; grew; ) {
    grew = false;
    for (let i = 0; i < polys.length && !grew; i++) {
      if (used.has(i)) continue;
      const p = polys[i];
      const end = run[run.length - 1], tail = dir(run[run.length - 2], end);
      const head = run[0], headDir = dir(run[1], head); // heading out of the start
      for (const cand of [p, [...p].reverse()]) {
        // append: cand starts where the run ends and keeps going the same way
        if (near(cand[0], end)) {
          const d = dir(cand[0], cand[1]);
          if (d[0] * tail[0] + d[1] * tail[1] > 0.5) { run = [...run, ...cand.slice(1)]; used.add(i); grew = true; break; }
        }
        // prepend: cand ends where the run starts
        if (near(cand[cand.length - 1], head)) {
          const d = dir(cand[cand.length - 2], cand[cand.length - 1]);
          if (d[0] * headDir[0] + d[1] * headDir[1] > 0.5) { run = [...cand.slice(0, -1), ...run]; used.add(i); grew = true; break; }
        }
      }
    }
  }
  return run;
}

// ---- the cars ----

interface Parts { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; lamps: THREE.BufferGeometry; tails: THREE.BufferGeometry; trucks: THREE.BufferGeometry }
function carParts(stripe: number): Parts {
  const SILVER = 0xc8ccd2, FLUTE = 0xb4b8c0, ROOF = 0x90949c, DARK = 0x26282e, DOOR = 0xd4d8de;
  const H = 3.6;
  const bodyParts: THREE.BufferGeometry[] = [
    cube(3.2, H - 0.9, CAR_LEN, 0, 0.9 + (H - 0.9) / 2, 0, SILVER), // main carbody
    cube(3.23, 0.28, CAR_LEN - 0.1, 0, 1.05, 0, FLUTE), // fluted stainless lower skirt
    cube(3.24, 0.42, CAR_LEN - 0.15, 0, 1.48, 0, stripe), // line-colour livery band
    cube(3.22, 0.14, CAR_LEN - 0.2, 0, 3.32, 0, FLUTE), // upper roofline trim
    // contoured roof + twin HVAC pods + ventilation ribs
    cube(2.96, 0.22, CAR_LEN - 0.3, 0, H + 0.08, 0, ROOF),
    cube(2.5, 0.14, CAR_LEN - 0.8, 0, H + 0.22, 0, 0x848890),
    cube(1.85, 0.26, 2.8, 0, H + 0.36, -3.4, 0x7a7e86), // rear HVAC
    cube(1.85, 0.26, 2.8, 0, H + 0.36, 3.4, 0x7a7e86), // front HVAC
    // end gangway bellows (inter-car diaphragm) + dark rubber bumpers
    cube(1.45, 2.25, 0.32, 0, 2.08, CAR_LEN / 2 + 0.14, DARK),
    cube(1.45, 2.25, 0.32, 0, 2.08, -CAR_LEN / 2 - 0.14, DARK),
    cube(3.15, 0.22, 0.16, 0, 0.96, CAR_LEN / 2 + 0.06, DARK),
    cube(3.15, 0.22, 0.16, 0, 0.96, -CAR_LEN / 2 - 0.06, DARK),
  ];
  // two pairs of sliding double doors per side + window mullions separating individual panes
  for (const dz of [-3.6, 3.6]) {
    bodyParts.push(
      cube(3.25, 2.15, 1.42, 0, 2.05, dz, DOOR), // door leaf pair
      cube(3.27, 2.15, 0.05, 0, 2.05, dz, DARK), // center door seam
      cube(3.26, 2.18, 0.06, 0, 2.05, dz - 0.72, DARK), // door frame edges
      cube(3.26, 2.18, 0.06, 0, 2.05, dz + 0.72, DARK),
    );
  }
  for (const mz of [-6.0, -1.6, 0, 1.6, 6.0]) {
    bodyParts.push(cube(3.26, 1.05, 0.22, 0, 2.55, mz, SILVER)); // window pillars
  }

  const glassParts: THREE.BufferGeometry[] = [
    cube(3.24, 0.96, CAR_LEN - 1.5, 0, 2.55, 0, 0x1d2a36), // side window band (segmented by pillars)
    cube(3.28, 0.92, 0.48, 0, 2.55, -3.6 - 0.34, 0x1d2a36), // door glass panes
    cube(3.28, 0.92, 0.48, 0, 2.55, -3.6 + 0.34, 0x1d2a36),
    cube(3.28, 0.92, 0.48, 0, 2.55, 3.6 - 0.34, 0x1d2a36),
    cube(3.28, 0.92, 0.48, 0, 2.55, 3.6 + 0.34, 0x1d2a36),
    // front & rear cab windshields (flanking gangway)
    cube(0.7, 1.1, 0.06, -1.05, 2.6, CAR_LEN / 2 + 0.02, 0x1d2a36),
    cube(0.7, 1.1, 0.06, 1.05, 2.6, CAR_LEN / 2 + 0.02, 0x1d2a36),
    cube(0.7, 1.1, 0.06, -1.05, 2.6, -CAR_LEN / 2 - 0.02, 0x1d2a36),
    cube(0.7, 1.1, 0.06, 1.05, 2.6, -CAR_LEN / 2 - 0.02, 0x1d2a36),
  ];

  const truckParts: THREE.BufferGeometry[] = [
    cube(2.9, 0.14, CAR_LEN - 0.5, 0, 0.86, 0, 0x34353c), // underframe
    cube(2.2, 0.48, 2.6, 0, 0.58, 0, 0x26282e), // center under-car traction/air equipment
    cube(0.45, 0.25, 0.7, 0, 0.65, CAR_LEN / 2 + 0.3, DARK), // couplers
    cube(0.45, 0.25, 0.7, 0, 0.65, -CAR_LEN / 2 - 0.3, DARK),
  ];
  for (const bz of [-4.6, 4.6]) {
    truckParts.push(
      cube(2.5, 0.45, 2.9, 0, 0.58, bz, 0x2a2b31), // bogie frame
      cube(2.65, 0.22, 2.7, 0, 0.48, bz, 0x3a3c44), // side beams
    );
    // wheelsets
    for (const wz of [-0.95, 0.95]) {
      for (const wx of [-0.72, 0.72]) {
        truckParts.push(cube(0.14, 0.62, 0.62, wx, 0.32, bz + wz, 0x4a4d56));
      }
    }
  }

  return {
    body: merge(bodyParts),
    glass: merge(glassParts),
    lamps: merge([
      cube(0.36, 0.2, 0.06, -0.95, 1.22, CAR_LEN / 2 + 0.04, 0xfff3c8), // headlights
      cube(0.36, 0.2, 0.06, 0.95, 1.22, CAR_LEN / 2 + 0.04, 0xfff3c8),
      cube(1.15, 0.24, 0.06, 0, 3.35, CAR_LEN / 2 + 0.04, 0xffb84d), // front destination headsign
    ]),
    tails: merge([
      cube(0.28, 0.18, 0.06, -0.95, 1.22, -CAR_LEN / 2 - 0.04, 0xff3a2a),
      cube(0.28, 0.18, 0.06, 0.95, 1.22, -CAR_LEN / 2 - 0.04, 0xff3a2a),
    ]),
    trucks: merge(truckParts),
  };
}

class Train {
  s: number;
  speed = 0;
  dwell = 0;
  lastStop = -1; // the station it last stopped at (not stopped at again until it is well on its way)
  readonly group = new THREE.Group();
  private cars: THREE.Group[] = [];
  private tmp = { x: 0, z: 0, tx: 0, tz: 0 };
  private a = { x: 0, z: 0, tx: 0, tz: 0 };
  private b = { x: 0, z: 0, tx: 0, tz: 0 };

  constructor(readonly track: Track, s: number, parts: Parts, mats: { body: THREE.Material; glass: THREE.Material; lamps: THREE.Material; tails: THREE.Material; trucks: THREE.Material }) {
    this.s = s;
    for (let i = 0; i < CARS; i++) {
      const g = new THREE.Group();
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, shadow = false) => {
        const mesh = new THREE.Mesh(geo, m);
        mesh.castShadow = shadow;
        mesh.frustumCulled = false;
        g.add(mesh);
      };
      add(parts.body, mats.body, true);
      add(parts.glass, mats.glass);
      add(parts.trucks, mats.trucks);
      if (i === 0) add(parts.lamps, mats.lamps);
      if (i === CARS - 1) add(parts.tails, mats.tails);
      this.cars.push(g);
      this.group.add(g);
    }
  }

  /** pose every car along the track under the head position */
  place(terrainAt: (x: number, z: number) => number): void {
    for (let i = 0; i < CARS; i++) {
      const centre = this.s - (i + 0.5) * (CAR_LEN + CAR_GAP) + CAR_GAP / 2;
      const t = this.track;
      t.at(centre, this.tmp);
      t.at(centre + CAR_LEN * 0.4, this.a);
      t.at(centre - CAR_LEN * 0.4, this.b);
      const g = this.cars[i];
      const ya = terrainAt(this.a.x, this.a.z) + DECK, yb = terrainAt(this.b.x, this.b.z) + DECK;
      g.position.set(this.tmp.x, (ya + yb) / 2, this.tmp.z);
      const dx = this.a.x - this.b.x, dz = this.a.z - this.b.z;
      g.rotation.set(0, Math.atan2(dx, dz), 0);
      g.rotateX(-Math.atan2(ya - yb, Math.hypot(dx, dz)));
    }
  }
}

/** The L: two tracks round the loop, trains running opposite ways, stopping at every station. */
export class Trains {
  readonly group = new THREE.Group();
  readonly trains: Train[] = [];
  private winMat = new THREE.MeshBasicMaterial({ color: 0x1d2a36 });
  private day = new THREE.Color(0x1d2a36);
  private night = new THREE.Color(0xffe39a);

  constructor(
    rails: P2[][],
    private terrainAt: (x: number, z: number) => number,
    gradient: THREE.DataTexture,
    stations: { p: P2; name: string }[] = [],
    private addPoly?: (pts: P2[], top: number, bottom?: number) => void,
    private avoidStair?: (x: number, z: number) => boolean,
  ) {
    const polys = rails.filter((r) => r.length >= 2);
    if (!polys.length) return;
    const order = polys.map((_, i) => i).sort((a, b) => polys[b].length - polys[a].length);
    const used = new Set<number>();
    const runs: P2[][] = [];
    for (const i of order) {
      if (used.has(i) || runs.length >= 2) continue;
      runs.push(chain(i, polys, used));
    }
    const tracks = runs.map((r) => new Track(r));
    // run the second track the opposite way
    if (tracks[1]) {
      const rev = new Track([...runs[1]].reverse());
      tracks[1] = rev;
    }

    const bodyMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient, vertexColors: true });
    const trucks = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient, vertexColors: true });
    const lamps = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
    const tails = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
    const glass = this.winMat;
    glass.vertexColors = true;
    const lines = [0x2a8c4a, 0xd88a1c]; // Green Line, Orange Line

    const stops = stations.length ? stations : [{ p: [0, 0] as P2, name: 'CENTRAL' }];
    tracks.forEach((t, ti) => {
      t.stops = stops.map((st) => ({ s: t.closed ? t.wrap(t.nearest(st.p[0], st.p[1]) + TRAIN_LEN / 2) : t.nearest(st.p[0], st.p[1]) + TRAIN_LEN / 2, name: st.name }));
      // platforms go on the side away from the other track
      const other = tracks[1 - ti];
      if (other) {
        const o = { x: 0, z: 0, tx: 0, tz: 0 }, c = { x: 0, z: 0, tx: 0, tz: 0 };
        t.at(t.stops[0].s - TRAIN_LEN / 2, c);
        other.at(other.nearest(c.x, c.z), o);
        const nx = -c.tz, nz = c.tx;
        t.platformSide = (o.x - c.x) * nx + (o.z - c.z) * nz > 0 ? 1 : -1; // local +x is the right-hand normal
      }
      const parts = carParts(lines[ti % 2]);
      const per = 2;
      for (let k = 0; k < per; k++) {
        const tr = new Train(t, (t.len * (k + 0.3)) / per, parts, { body: bodyMat, glass, lamps, tails, trucks });
        this.trains.push(tr);
        this.group.add(tr.group);
      }
      for (const st of t.stops) this.group.add(this.buildStation(t, ti, st.s, st.name));
    });
    this.trains.forEach((tr) => tr.place(this.terrainAt));
  }

  private buildStation(t: Track, ti: number, stopS: number, name: string): THREE.Object3D {
    const g = new THREE.Group();
    const centre = { x: 0, z: 0, tx: 0, tz: 0 };
    t.at(stopS - TRAIN_LEN / 2, centre);
    const yaw = Math.atan2(centre.tx, centre.tz);
    const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
    const y = this.terrainAt(centre.x, centre.z) + DECK;
    const side = t.platformSide;
    const L = TRAIN_LEN + 6;
    const PLAT_Y = 0.96; // top of platform surface in local station coords
    const lineCol = ti % 2 ? 0xd88a1c : 0x2a8c4a;
    const STEEL = 0x3a3f46, DARK = 0x23262d, WOOD = 0x8a5c3c, CONC = 0xb9b4a8;

    /** Transform a box in body-local coords (x, z) to world CCW polygon and register with collider. */
    const toWorld = (lx: number, lz: number): P2 => {
      const gx = lx + side * 4.2;
      return [centre.x + gx * cosY + lz * sinY, centre.z - gx * sinY + lz * cosY];
    };
    const addLocalBox = (lx: number, lz: number, w: number, d: number, topY: number, botY?: number): void => {
      if (!this.addPoly) return;
      const hw = w / 2, hd = d / 2;
      const pts: P2[] = [
        toWorld(lx - hw, lz - hd),
        toWorld(lx + hw, lz - hd),
        toWorld(lx + hw, lz + hd),
        toWorld(lx - hw, lz + hd),
      ];
      let a2 = 0;
      for (let k = 0; k < 4; k++) a2 += pts[k][0] * pts[(k + 1) % 4][1] - pts[(k + 1) % 4][0] * pts[k][1];
      this.addPoly(a2 < 0 ? [...pts].reverse() : pts, topY, botY);
    };

    const parts: THREE.BufferGeometry[] = [
      cube(4.0, 2.4, L, 0, -0.3, 0, 0x8d8a84), // platform block, sunk below deck level
      cube(4.0, 0.12, L, 0, 0.9, 0, CONC), // platform surface
      cube(0.25, 0.1, L, 1.9 * -side, 0.97, 0, 0xe8c84a), // tactile edge strip
    ];
    // walkable platform collider
    addLocalBox(0, 0, 4.0, L, y + PLAT_Y, y - 1.5);

    // ---- pick staircase position (stairZ, stairDir) along platform that avoids roads & buildings ----
    const STAIR_W = 2.4;
    const RUN = 8.4; // horizontal length of each flight
    const xUpper = side * (2.0 + STAIR_W / 2 + 0.1);
    const xLower = side * (2.0 + STAIR_W + 0.2 + STAIR_W / 2);
    const midX = (xUpper + xLower) / 2;
    let stairZ = 0, stairDir = 1;
    if (this.avoidStair) {
      let bestScore = Infinity;
      const zCands = [0, -14, 14, -24, 24, -34, 34];
      for (const zc of zCands) {
        for (const dir of [1, -1]) {
          let score = 0;
          const samples: [number, number][] = [
            [xLower, zc + dir * 1.4], // stair foot / entrance arch
            [xLower, zc + dir * 0.2], // sidewalk apron in front of entrance
            [xLower, zc + dir * 5.0], // lower flight midpoint
            [midX, zc + dir * (1.6 + RUN + 1.3)], // mid landing
            [xLower, zc + dir * (1.6 + RUN + 1.3)], // outer mid column
            [xUpper, zc + dir * (1.6 + RUN + 1.3)], // inner mid column
          ];
          for (const [sx, sz] of samples) {
            const [wx, wz] = toWorld(sx, sz);
            if (this.avoidStair(wx, wz)) score += 1;
          }
          // slight preference for central placements when tied
          const total = score * 100 + Math.abs(zc) * 0.1;
          if (total < bestScore) {
            bestScore = total;
            stairZ = zc;
            stairDir = dir;
          }
        }
      }
    }

    // platform safety railings (outer street edge with opening at stairZ +- 1.5, plus both ends)
    const rx = 1.92 * side;
    const openLo = Math.max(-L / 2 + 0.2, stairZ - 1.5);
    const openHi = Math.min(L / 2 - 0.2, stairZ + 1.5);
    for (const [z0, z1] of [[-L / 2, openLo], [openHi, L / 2]] as [number, number][]) {
      if (z1 - z0 < 0.2) continue;
      const rl = z1 - z0, zm = (z0 + z1) / 2;
      parts.push(
        cube(0.06, 0.06, rl, rx, PLAT_Y + 1.05, zm, STEEL),
        cube(0.05, 0.05, rl, rx, PLAT_Y + 0.55, zm, STEEL),
      );
      for (let z = z0; z <= z1 + 0.01; z += 3.0) {
        parts.push(cube(0.07, 1.08, 0.07, rx, PLAT_Y + 0.54, Math.min(z, z1), STEEL));
      }
    }
    for (const ez of [-L / 2 + 0.08, L / 2 - 0.08]) {
      parts.push(
        cube(3.9, 0.06, 0.06, 0, PLAT_Y + 1.05, ez, STEEL),
        cube(3.9, 0.05, 0.05, 0, PLAT_Y + 0.55, ez, STEEL),
      );
    }

    // platform furnishings: slatted benches with armrests, trash bins, route map kiosk, fare turnstiles + TVM
    const benchZs = [-28, -14, 14, 28].filter((bz) => Math.abs(bz - stairZ) > 4.5);
    for (const bz of benchZs) {
      // wooden slats (seat + backrest) + cast-iron legs & armrests
      for (const sx of [-0.16, 0, 0.16]) {
        parts.push(cube(0.11, 0.05, 2.3, (1.1 + sx) * side, PLAT_Y + 0.46, bz, WOOD));
      }
      for (const sy of [0.64, 0.8]) {
        parts.push(cube(0.06, 0.11, 2.3, 1.38 * side, PLAT_Y + sy, bz, WOOD));
      }
      for (const lz of [-1.02, 0, 1.02]) {
        parts.push(
          cube(0.52, 0.44, 0.07, 1.12 * side, PLAT_Y + 0.22, bz + lz, DARK),
          cube(0.5, 0.06, 0.06, 1.12 * side, PLAT_Y + 0.65, bz + lz, DARK), // armrest
        );
      }
    }
    for (const tz of [-20, 20]) {
      if (Math.abs(tz - stairZ) < 3.5) continue;
      parts.push(
        cube(0.46, 0.86, 0.46, 1.48 * side, PLAT_Y + 0.43, tz, DARK),
        cube(0.48, 0.08, 0.48, 1.48 * side, PLAT_Y + 0.88, tz, STEEL),
      );
    }
    // route map kiosk
    const kioskZ = stairZ + (stairZ > 0 ? -5.5 : 5.5);
    parts.push(
      cube(0.18, 2.1, 1.4, 1.35 * side, PLAT_Y + 1.05, kioskZ, STEEL),
      cube(0.22, 1.1, 1.2, 1.35 * side, PLAT_Y + 1.35, kioskZ, 0xf0ead8),
    );
    // realistic fare turnstile array (stainless cabinets, glowing card readers, barrier paddles) + ticket vending machine
    const STAINLESS = 0xb8bec6;
    for (const gz of [-1.1, 0, 1.1]) {
      const z = stairZ + gz;
      parts.push(
        cube(0.95, 0.96, 0.22, 1.42 * side, PLAT_Y + 0.48, z, STAINLESS), // cabinet body
        cube(0.97, 0.08, 0.24, 1.42 * side, PLAT_Y + 0.98, z, lineCol), // top line accent
        cube(0.22, 0.06, 0.16, 1.72 * side, PLAT_Y + 1.03, z, 0x3ad66b), // glowing green tap-card reader
      );
      if (gz < 1.0) {
        // barrier paddles spanning the aisle between turnstile cabinets
        parts.push(
          cube(0.05, 0.52, 0.36, 1.42 * side, PLAT_Y + 0.62, z + 0.34, 0xd84438),
          cube(0.05, 0.52, 0.36, 1.42 * side, PLAT_Y + 0.62, z + 0.76, 0xd84438),
        );
      }
    }
    // ticket vending machine (TVM) next to the turnstile array
    const tvmZ = stairZ + (stairZ >= 0 ? -2.35 : 2.35);
    parts.push(
      cube(0.62, 1.85, 0.95, 1.52 * side, PLAT_Y + 0.92, tvmZ, 0x2a3444),
      cube(0.06, 0.55, 0.62, 1.2 * side, PLAT_Y + 1.28, tvmZ, 0x8cd2f0), // lit touchscreen
      cube(0.64, 0.18, 0.97, 1.52 * side, PLAT_Y + 1.82, tvmZ, lineCol), // header band
    );

    // ---- switchback staircase from street level up to the platform ----
    const footZ = stairZ + stairDir * 1.6;
    const midStartZ = stairZ + stairDir * (1.6 + RUN);
    const midCenterZ = stairZ + stairDir * (1.6 + RUN + 1.3);
    const footWorld = toWorld(xLower, footZ);
    const groundY = this.terrainAt(footWorld[0], footWorld[1]);
    const platWorldY = y + PLAT_Y;
    const totalRise = Math.max(2.0, platWorldY - groundY);
    const midWorldY = groundY + totalRise * 0.5;
    const midLocalY = midWorldY - y;
    const groundLocalY = groundY - y;

    // upper landing connecting to platform opening (z in [stairZ - 1.6, stairZ + 1.6])
    parts.push(
      cube(STAIR_W + 0.2, 0.28, 3.2, xUpper, PLAT_Y - 0.14, stairZ, CONC),
      cube(0.06, 0.06, 3.2, xUpper + side * (STAIR_W / 2), PLAT_Y + 1.05, stairZ, STEEL),
      cube(STAIR_W + 0.2, 0.06, 0.06, xUpper, PLAT_Y + 1.05, stairZ - stairDir * 1.58, STEEL),
    );
    addLocalBox(xUpper, stairZ, STAIR_W + 0.2, 3.2, platWorldY, platWorldY - 0.6);

    // mid landing spanning both flights + support columns to ground
    const midSpan = Math.abs(xLower - xUpper) + STAIR_W + 0.2;
    parts.push(
      cube(midSpan, 0.3, 2.6, midX, midLocalY - 0.15, midCenterZ, CONC),
      cube(midSpan, 0.06, 0.06, midX, midLocalY + 1.05, midCenterZ + stairDir * 1.26, STEEL),
      cube(0.06, 0.06, 2.6, midX + side * (midSpan / 2 - 0.04), midLocalY + 1.05, midCenterZ, STEEL),
      cube(0.06, 0.06, 2.6, midX - side * (midSpan / 2 - 0.04), midLocalY + 1.05, midCenterZ, STEEL),
    );
    addLocalBox(midX, midCenterZ, midSpan, 2.6, midWorldY, midWorldY - 0.6);
    const colH = Math.max(0.5, midLocalY - groundLocalY);
    for (const cx of [midX - midSpan * 0.42, midX + midSpan * 0.42]) {
      for (const cz of [midCenterZ - 1.1, midCenterZ + 1.1]) {
        parts.push(cube(0.32, colH, 0.32, cx, groundLocalY + colH / 2, cz, STEEL));
      }
    }

    // build each flight with rat-steppable risers (<= 0.20 m each, under rat STEP = 0.25)
    const buildFlight = (fx: number, zStart: number, zEnd: number, yStartW: number, yEndW: number) => {
      const steps = Math.max(12, Math.ceil(Math.abs(yEndW - yStartW) / 0.2));
      const dz = (zEnd - zStart) / steps;
      const dy = (yEndW - yStartW) / steps;
      const treadD = Math.abs(dz) + 0.04;
      for (let s = 0; s < steps; s++) {
        const cz = zStart + (s + 0.5) * dz;
        const topW = yStartW + (s + 1) * dy;
        const topL = topW - y;
        parts.push(cube(STAIR_W, 0.18, treadD, fx, topL - 0.09, cz, CONC));
        addLocalBox(fx, cz, STAIR_W, treadD, topW, topW - 0.55);
      }
      // angled side stringers + handrails
      const len = Math.hypot(zEnd - zStart, yEndW - yStartW);
      const pitch = Math.atan2(yStartW - yEndW, zEnd - zStart);
      const midZ = (zStart + zEnd) / 2;
      const midYL = (yStartW + yEndW) / 2 - y;
      for (const sx of [-STAIR_W / 2 - 0.04, STAIR_W / 2 + 0.04]) {
        const sg = cube(0.1, 0.35, len, 0, 0, 0, STEEL).rotateX(pitch).translate(fx + sx, midYL - 0.15, midZ);
        const hr = cube(0.06, 0.06, len, 0, 0, 0, STEEL).rotateX(pitch).translate(fx + sx, midYL + 0.98, midZ);
        parts.push(sg, hr);
      }
    };
    // upper flight: footZ (platWorldY) -> midStartZ (midWorldY)
    buildFlight(xUpper, footZ, midStartZ, platWorldY, midWorldY);
    // lower flight: midStartZ (midWorldY) -> footZ (groundY)
    buildFlight(xLower, midStartZ, footZ, midWorldY, groundY);

    // ground-level station entrance arch at the foot of the lower flight
    const archZ = footZ - stairDir * 0.1;
    parts.push(
      cube(0.24, 3.2, 0.24, xLower - STAIR_W / 2 - 0.1, groundLocalY + 1.6, archZ, STEEL),
      cube(0.24, 3.2, 0.24, xLower + STAIR_W / 2 + 0.1, groundLocalY + 1.6, archZ, STEEL),
      cube(STAIR_W + 0.6, 0.55, 0.45, xLower, groundLocalY + 3.25, archZ, DARK),
      cube(STAIR_W + 0.62, 0.16, 0.48, xLower, groundLocalY + 3.55, archZ, lineCol),
      cube(STAIR_W, 0.08, 0.28, xLower, groundLocalY + 2.94, archZ, 0xfff1b0), // entrance light
    );

    // canopy: roof on posts + glowing unlit station lights (canopy strips, platform end posts, stair/entrance lights)
    const canopy: THREE.BufferGeometry[] = [cube(4.6, 0.22, L - 10, 0.2 * side, 5.0, 0, 0x4a5058)];
    for (let z = -L / 2 + 8; z <= L / 2 - 8; z += 11) canopy.push(cube(0.18, 4.0, 0.18, 1.5 * side, 3.0, z, STEEL));
    const glowParts: THREE.BufferGeometry[] = [];
    for (let z = -L / 2 + 7; z <= L / 2 - 7; z += 9) {
      canopy.push(cube(1.8, 0.08, 0.34, 0, 4.86, z, DARK)); // light fixture housing
      glowParts.push(cube(1.65, 0.07, 0.24, 0, 4.81, z, 0xfff2b8)); // glowing fluorescent tube
    }
    // lamp posts at both open ends of the platform
    for (const ez of [-L / 2 + 2.5, L / 2 - 2.5]) {
      canopy.push(
        cube(0.14, 3.6, 0.14, 1.45 * side, PLAT_Y + 1.8, ez, STEEL),
        cube(0.55, 0.08, 0.55, 1.45 * side, PLAT_Y + 3.65, ez, DARK),
      );
      glowParts.push(cube(0.36, 0.42, 0.36, 1.45 * side, PLAT_Y + 3.4, ez, 0xfff2b8));
    }
    // stair landing & entrance lights
    canopy.push(
      cube(0.12, 2.8, 0.12, midX + side * (midSpan / 2 - 0.1), midLocalY + 1.4, midCenterZ, STEEL),
    );
    glowParts.push(
      cube(0.32, 0.34, 0.32, midX + side * (midSpan / 2 - 0.1), midLocalY + 2.85, midCenterZ, 0xfff2b8), // mid-landing lamp
      cube(STAIR_W, 0.1, 0.3, xLower, groundLocalY + 2.93, archZ, 0xfff2b8), // street entrance glow
      cube(1.2, 0.08, 0.26, xUpper, PLAT_Y + 3.1, stairZ, 0xfff2b8), // upper stair landing light
    );

    const mat = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true });
    const body = new THREE.Mesh(merge([...parts, ...canopy]), mat);
    body.castShadow = body.receiveShadow = true;
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
    const glowMesh = new THREE.Mesh(merge(glowParts), glowMat);
    // platform sits beside the track, away from the other one
    const wrap = new THREE.Group();
    body.position.x = side * 4.2;
    glowMesh.position.x = side * 4.2;
    wrap.add(body, glowMesh);
    // name sign
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const x = c.getContext('2d')!;
    x.fillStyle = '#1f2a36';
    x.fillRect(0, 0, 512, 96);
    x.fillStyle = ti % 2 ? '#d88a1c' : '#2a8c4a';
    x.fillRect(0, 0, 512, 12);
    x.fillStyle = '#f4f1e6';
    x.font = 'bold 54px ui-monospace, Menlo, monospace';
    x.textAlign = 'center';
    x.font = `bold ${Math.min(54, Math.floor(880 / Math.max(1, name.length)))}px ui-monospace, Menlo, monospace`;
    x.fillText(name, 256, 72);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    for (const end of [-1, 1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.95), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      sign.position.set(side * 4.2, 4.3, end * (L / 2 - 9));
      wrap.add(sign);
    }
    g.add(wrap);
    g.position.set(centre.x, y, centre.z);
    g.rotation.y = yaw;
    return g;
  }

  /** Move every train. Returns 0..1: how close the nearest one is to `focus` (for the rumble). */
  update(dt: number, focus: THREE.Vector3, night: number): number {
    this.winMat.color.copy(this.day).lerp(this.night, night * 0.9);
    let loud = 0;
    for (const tr of this.trains) {
      const t = tr.track;
      let want = CRUISE;
      // hold back behind a train on the same track
      for (const o of this.trains) {
        if (o === tr || o.track !== t) continue;
        const gap = t.closed ? t.wrap(o.s - tr.s) - TRAIN_LEN : o.s - TRAIN_LEN - tr.s;
        if (gap > -TRAIN_LEN && gap < 200) want = Math.min(want, Math.max(0, (gap - 25) * 0.25));
      }
      if (tr.dwell > 0) {
        tr.dwell -= dt;
        want = 0;
      } else {
        // brake for the next station ahead (the one just left doesn't count until the train is half a loop on)
        let dist = Infinity, k = -1;
        t.stops.forEach((st, i) => {
          const d = t.ahead(tr.s, st.s);
          if (i === tr.lastStop && (t.closed ? t.wrap(st.s - tr.s) > t.len / 2 || d < 30 : true)) return;
          if (d > -2 && d < dist) { dist = d; k = i; }
        });
        if (k >= 0 && dist < 400) want = Math.min(want, Math.sqrt(2 * BRAKE * 0.9 * Math.max(dist, 0)) + (dist < 1.2 ? 0 : 0.6));
        if (k >= 0 && dist < 1.5 && tr.speed < 0.4) {
          tr.dwell = DWELL;
          tr.speed = 0;
          tr.lastStop = k;
        }
      }
      tr.speed += Math.sign(want - tr.speed) * Math.min(Math.abs(want - tr.speed), (want > tr.speed ? ACCEL : BRAKE * 1.2) * dt);
      tr.s += tr.speed * dt;
      if (t.closed) tr.s = t.wrap(tr.s);
      else if (tr.s - TRAIN_LEN > t.len - 60) {
        tr.s = 0;
        tr.lastStop = -1;
        tr.speed = CRUISE * 0.6;
      }
      tr.place(this.terrainAt);
      // loudness: nearest car centre, scaled by speed
      for (let i = 0; i < CARS; i += 2) {
        const c = (tr as unknown as { cars: THREE.Group[] }).cars[i].position;
        const d = Math.hypot(c.x - focus.x, c.z - focus.z);
        loud = Math.max(loud, Math.max(0, 1 - d / 200) * (0.25 + 0.75 * Math.min(1, tr.speed / 12)));
      }
    }
    return loud;
  }
}
