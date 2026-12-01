import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Box } from './physics';

type P2 = [number, number];

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeCanvasTex(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export interface FarmTextures {
  barnWood: THREE.CanvasTexture;
  corrugatedMetal: THREE.CanvasTexture;
  fieldstone: THREE.CanvasTexture;
  siloStave: THREE.CanvasTexture;
  plowedSoil: THREE.CanvasTexture;
  wheatSoil: THREE.CanvasTexture;
  pasture: THREE.CanvasTexture;
  gravel: THREE.CanvasTexture;
  haySide: THREE.CanvasTexture;
  hayEnd: THREE.CanvasTexture;
}

/** Procedural canvas textures for barns, silos, sheds, gravel farmyards, and tilled crop fields. */
export function createFarmTextures(): FarmTextures {
  // 1. Weathered vertical board-and-batten barn siding (neutral light base so material color tints cleanly)
  const barnWood = makeCanvasTex(512, (ctx, S) => {
    const r = rng(104729);
    ctx.fillStyle = '#e8e4dc';
    ctx.fillRect(0, 0, S, S);
    const boards = 16;
    const bw = S / boards;
    for (let i = 0; i < boards; i++) {
      const x = i * bw;
      const shade = 216 + Math.floor(r() * 30);
      ctx.fillStyle = `rgb(${shade},${Math.floor(shade * 0.98)},${Math.floor(shade * 0.95)})`;
      ctx.fillRect(x, 0, bw, S);
      // vertical wood grain streaks
      for (let g = 0; g < 18; g++) {
        const gx = x + 2 + r() * (bw - 4);
        ctx.fillStyle = r() < 0.55 ? `rgba(40,30,22,${0.05 + r() * 0.08})` : `rgba(255,252,245,${0.05 + r() * 0.07})`;
        ctx.fillRect(gx, 0, 1 + r() * 1.5, S);
      }
      // occasional wood knot
      if (r() < 0.35) {
        ctx.fillStyle = 'rgba(55,40,30,0.22)';
        ctx.beginPath();
        ctx.ellipse(x + bw * (0.3 + r() * 0.4), r() * S, 2.5 + r() * 2, 6 + r() * 7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // batten strip + cast shadow line
      ctx.fillStyle = 'rgba(28,20,16,0.34)';
      ctx.fillRect(x, 0, 2.5, S);
      ctx.fillStyle = 'rgba(255,250,242,0.18)';
      ctx.fillRect(x + 2.5, 0, 3, S);
      ctx.fillStyle = 'rgba(28,20,16,0.22)';
      ctx.fillRect(x + 5.5, 0, 1.5, S);
    }
    // subtle lower weathering & horizontal nail rows
    const grad = ctx.createLinearGradient(0, S * 0.72, 0, S);
    grad.addColorStop(0, 'rgba(50,40,28,0)');
    grad.addColorStop(1, 'rgba(50,40,28,0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, S * 0.72, S, S * 0.28);
    for (const ny of [S * 0.22, S * 0.52, S * 0.82]) {
      for (let i = 0; i < boards; i++) {
        ctx.fillStyle = 'rgba(30,24,20,0.38)';
        ctx.fillRect(i * bw + 3, ny, 2, 2);
      }
    }
  }, 2, 1);

  // 2. Corrugated galvanized standing-seam metal roof
  const corrugatedMetal = makeCanvasTex(512, (ctx, S) => {
    const r = rng(22307);
    ctx.fillStyle = '#c8ced4';
    ctx.fillRect(0, 0, S, S);
    const ribs = 24;
    const rw = S / ribs;
    for (let i = 0; i < ribs; i++) {
      const x = i * rw;
      const g = ctx.createLinearGradient(x, 0, x + rw, 0);
      g.addColorStop(0, '#969ea6');
      g.addColorStop(0.22, '#e4e8ec');
      g.addColorStop(0.48, '#c2c8ce');
      g.addColorStop(0.82, '#8b939b');
      g.addColorStop(1, '#757d86');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, rw, S);
      // subtle rust/weathering streak on some panels
      if (r() < 0.24) {
        const rg = ctx.createLinearGradient(0, r() * S * 0.5, 0, S);
        rg.addColorStop(0, 'rgba(138,76,44,0)');
        rg.addColorStop(0.4, `rgba(138,76,44,${0.08 + r() * 0.14})`);
        rg.addColorStop(1, 'rgba(110,60,34,0.03)');
        ctx.fillStyle = rg;
        ctx.fillRect(x + 2, 0, rw - 4, S);
      }
    }
    // horizontal sheet lap seams
    for (const sy of [S * 0.33, S * 0.67]) {
      ctx.fillStyle = 'rgba(40,46,52,0.34)';
      ctx.fillRect(0, sy, S, 2.5);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(0, sy + 2.5, S, 1.5);
    }
    // fine metallic speckle
    for (let k = 0; k < 1800; k++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(40,45,50,0.08)';
      ctx.fillRect(r() * S, r() * S, 2, 2);
    }
  }, 3, 2);

  // 3. Stacked rustic fieldstone foundation
  const fieldstone = makeCanvasTex(512, (ctx, S) => {
    const r = rng(33911);
    ctx.fillStyle = '#9e978a'; // mortar
    ctx.fillRect(0, 0, S, S);
    const rows = 10;
    const rh = S / rows;
    const tones = [[148, 142, 132], [126, 122, 114], [164, 154, 138], [116, 118, 122], [156, 144, 126]];
    for (let row = 0; row < rows; row++) {
      let x = -(r() * 28);
      const y = row * rh;
      while (x < S) {
        const w = 36 + r() * 54;
        const h = rh - 4 - r() * 3;
        const t = tones[Math.floor(r() * tones.length)];
        const jitter = Math.floor((r() - 0.5) * 20);
        ctx.fillStyle = `rgb(${t[0] + jitter},${t[1] + jitter},${t[2] + jitter})`;
        ctx.beginPath();
        ctx.roundRect(x + 2, y + 2 + (rh - h) * 0.4, w - 4, h, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(45,42,38,0.35)';
        ctx.lineWidth = 2;
        ctx.stroke();
        // top highlight
        ctx.fillStyle = 'rgba(255,252,244,0.14)';
        ctx.fillRect(x + 8, y + 5, w - 16, 4);
        x += w;
      }
    }
  }, 3, 1);

  // 4. Concrete stave silo texture with horizontal steel tension hoops
  const siloStave = makeCanvasTex(512, (ctx, S) => {
    const r = rng(44109);
    ctx.fillStyle = '#d4cec2';
    ctx.fillRect(0, 0, S, S);
    const cols = 16;
    const cw = S / cols;
    const rows = 8;
    const rh = S / rows;
    for (let row = 0; row < rows; row++) {
      const off = (row % 2) * (cw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const shade = 198 + Math.floor(r() * 24);
        ctx.fillStyle = `rgb(${shade},${shade - 3},${shade - 9})`;
        ctx.fillRect(col * cw + off + 1, row * rh + 1, cw - 2, rh - 2);
      }
      // horizontal galvanized steel tension hoop band
      const hy = row * rh;
      ctx.fillStyle = '#6f747a';
      ctx.fillRect(0, hy - 2, S, 4.5);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(0, hy - 2, S, 1.5);
      // subtle rust drip under hoop
      for (let d = 0; d < 10; d++) {
        const dx = r() * S;
        ctx.fillStyle = `rgba(130,80,48,${0.08 + r() * 0.1})`;
        ctx.fillRect(dx, hy + 2, 2 + r() * 3, 8 + r() * 16);
      }
    }
    for (let k = 0; k < 2200; k++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(60,55,48,0.07)' : 'rgba(255,252,244,0.07)';
      ctx.fillRect(r() * S, r() * S, 2, 2);
    }
  }, 2, 2);

  // 5. Plowed dark-loam soil with parallel furrow ridges (aligned along Z, repeating every ~2 m in X)
  const plowedSoil = makeCanvasTex(512, (ctx, S) => {
    const r = rng(55213);
    ctx.fillStyle = '#5a4431';
    ctx.fillRect(0, 0, S, S);
    const furrows = 4; // 4 furrows per tile
    const fw = S / furrows;
    for (let i = 0; i < furrows; i++) {
      const x = i * fw;
      const g = ctx.createLinearGradient(x, 0, x + fw, 0);
      g.addColorStop(0.0, '#3e2d1f'); // deep shadowed furrow trough
      g.addColorStop(0.24, '#5a4330');
      g.addColorStop(0.5, '#71563e'); // sunlit soil ridge crest
      g.addColorStop(0.76, '#56402d');
      g.addColorStop(1.0, '#3e2d1f');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, fw, S);
    }
    // organic soil clods, pebbles, and bits of dried stalk/straw
    for (let k = 0; k < 3200; k++) {
      const cx = r() * S, cy = r() * S;
      const rad = 1.2 + r() * 3.8;
      ctx.fillStyle = r() < 0.55
        ? `rgba(42,28,18,${0.18 + r() * 0.25})`
        : r() < 0.85
          ? `rgba(136,108,78,${0.14 + r() * 0.2})`
          : `rgba(196,174,116,${0.16 + r() * 0.2})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad, rad * (0.6 + r() * 0.7), r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // subtle straw fragments
    for (let k = 0; k < 220; k++) {
      ctx.strokeStyle = `rgba(184,158,98,${0.2 + r() * 0.25})`;
      ctx.lineWidth = 1.2;
      const sx = r() * S, sy = r() * S, ang = r() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(ang) * (5 + r() * 8), sy + Math.sin(ang) * (5 + r() * 8));
      ctx.stroke();
    }
  }, 1, 1);

  // 6. Golden wheatfield earth / stubble
  const wheatSoil = makeCanvasTex(512, (ctx, S) => {
    const r = rng(66347);
    ctx.fillStyle = '#9c7f45';
    ctx.fillRect(0, 0, S, S);
    // fine drill rows
    for (let x = 0; x < S; x += 16) {
      ctx.fillStyle = 'rgba(92,70,34,0.22)';
      ctx.fillRect(x, 0, 4, S);
      ctx.fillStyle = 'rgba(222,194,114,0.18)';
      ctx.fillRect(x + 6, 0, 5, S);
    }
    for (let k = 0; k < 2600; k++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(230,204,122,0.22)' : 'rgba(96,74,38,0.18)';
      ctx.fillRect(r() * S, r() * S, 2 + r() * 3, 2 + r() * 5);
    }
  }, 1, 1);

  // 7. Clover & hay pasture ground
  const pasture = makeCanvasTex(512, (ctx, S) => {
    const r = rng(77419);
    ctx.fillStyle = '#7da34c';
    ctx.fillRect(0, 0, S, S);
    // broad organic meadow mottling
    for (let k = 0; k < 48; k++) {
      ctx.fillStyle = r() < 0.5
        ? `rgba(156,184,84,${0.12 + r() * 0.14})`
        : `rgba(88,126,52,${0.12 + r() * 0.14})`;
      ctx.beginPath();
      ctx.ellipse(r() * S, r() * S, 28 + r() * 75, 22 + r() * 65, r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // subtle hay-rake / mower tracks
    for (let x = 0; x < S; x += 64) {
      ctx.fillStyle = 'rgba(182,196,104,0.12)';
      ctx.fillRect(x, 0, 26, S);
    }
    // grass & clover flecks
    for (let k = 0; k < 2800; k++) {
      ctx.fillStyle = r() < 0.04 ? 'rgba(248,244,210,0.45)' : r() < 0.5 ? 'rgba(72,110,42,0.18)' : 'rgba(174,198,96,0.18)';
      ctx.fillRect(r() * S, r() * S, 2, 3);
    }
  }, 1, 1);

  // 8. Crushed limestone / country gravel for farm driveways & farmyards
  const gravel = makeCanvasTex(512, (ctx, S) => {
    const r = rng(88523);
    ctx.fillStyle = '#b4aa9a';
    ctx.fillRect(0, 0, S, S);
    // subtle dusty mottling
    for (let k = 0; k < 36; k++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(222,214,198,0.16)' : 'rgba(128,118,104,0.16)';
      ctx.beginPath();
      ctx.ellipse(r() * S, r() * S, 24 + r() * 70, 24 + r() * 70, r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // aggregate gravel stones
    const stones = ['#d8d1c4', '#c7bfb0', '#9e9588', '#837b70', '#e2dcd0', '#a99e8e'];
    for (let k = 0; k < 6500; k++) {
      ctx.fillStyle = stones[Math.floor(r() * stones.length)];
      const sz = 1.5 + r() * 3.4;
      ctx.fillRect(r() * S, r() * S, sz, sz * (0.7 + r() * 0.6));
    }
  }, 1, 1);

  // 9. Hay bale side (wrapped golden straw + twine bands)
  const haySide = makeCanvasTex(256, (ctx, S) => {
    const r = rng(99103);
    ctx.fillStyle = '#cfa648';
    ctx.fillRect(0, 0, S, S);
    for (let k = 0; k < 1600; k++) {
      ctx.strokeStyle = r() < 0.5 ? `rgba(235,204,108,${0.3 + r() * 0.35})` : `rgba(148,110,42,${0.25 + r() * 0.3})`;
      ctx.lineWidth = 1.4;
      const x = r() * S, y = r() * S;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 12 + r() * 24, y + (r() - 0.5) * 4);
      ctx.stroke();
    }
    // dark twine binding bands
    for (const ty of [S * 0.24, S * 0.76]) {
      ctx.fillStyle = 'rgba(92,66,34,0.72)';
      ctx.fillRect(0, ty - 2, S, 4);
    }
  }, 1, 1);

  // 10. Hay bale end (spiral rolled straw layers)
  const hayEnd = makeCanvasTex(256, (ctx, S) => {
    const r = rng(99107);
    const cx = S / 2, cy = S / 2;
    ctx.fillStyle = '#c89e42';
    ctx.fillRect(0, 0, S, S);
    // concentric spiral layers
    for (let rad = S * 0.48; rad > 4; rad -= 7) {
      ctx.strokeStyle = rad % 14 < 7 ? 'rgba(138,100,36,0.48)' : 'rgba(238,208,118,0.42)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    // fibrous straw dashes following circles
    for (let k = 0; k < 900; k++) {
      const ang = r() * Math.PI * 2;
      const rad = 6 + r() * (S * 0.45);
      ctx.strokeStyle = r() < 0.5 ? 'rgba(242,216,126,0.45)' : 'rgba(128,92,34,0.38)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, ang, ang + 0.16 + r() * 0.22);
      ctx.stroke();
    }
  }, 1, 1);

  return { barnWood, corrugatedMetal, fieldstone, siloStave, plowedSoil, wheatSoil, pasture, gravel, haySide, hayEnd };
}

/** Add wind-sway vertex deformation to an instanced toon material. */
function applyWindSway(mat: THREE.Material, windUniform: { value: number }, amount: number, freq = 1.5): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windUniform;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 iw = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
      #else
        vec3 iw = vec3(0.0);
      #endif
      float ph = iw.x * 0.16 + iw.z * 0.13 + uWind * ${freq.toFixed(2)};
      float bend = max(0.0, position.y);
      float w = (sin(ph) + 0.45 * sin(ph * 2.1 + 1.4)) * ${amount.toFixed(3)} * bend * bend;
      transformed.x += w;
      transformed.z += cos(ph * 0.75 + 0.8) * ${(amount * 0.55).toFixed(3)} * bend * bend;`,
    );
  };
}

function shadowed<T extends THREE.Mesh>(m: T, cast = false): T {
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

/** Build a classic vintage farm tractor (hood, rear treaded tires, front wheels, exhaust, seat/steering, headlights). */
function buildTractor(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  yaw: number,
  bodyHex: number,
  toon: (c: number, map?: THREE.Texture) => THREE.MeshToonMaterial,
  addBox: (b: Box) => void,
): void {
  const tg = new THREE.Group();
  tg.position.set(x, y, z);
  tg.rotation.y = yaw;
  group.add(tg);

  const bodyMat = toon(bodyHex);
  const darkMat = toon(0x282b30);
  const rimMat = toon(0xe6dcc2);
  const chromeMat = toon(0xb8c0c8);
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });

  // main engine hood & chassis
  const hood = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.95, 2.35), bodyMat), true);
  hood.position.set(0, 1.32, 0.35);
  tg.add(hood);
  // radiator grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.78, 0.08), darkMat);
  grille.position.set(0, 1.3, 1.54);
  tg.add(grille);
  // engine block underneath
  const chassis = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 2.6), darkMat), true);
  chassis.position.set(0, 0.78, 0.1);
  tg.add(chassis);
  // rear fenders
  for (const sx of [-0.92, 0.92]) {
    const fender = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 1.2), bodyMat), true);
    fender.position.set(sx, 1.66, -0.78);
    tg.add(fender);
  }
  // driver seat & backrest
  const seat = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.55), darkMat), true);
  seat.position.set(0, 1.48, -0.92);
  tg.add(seat);
  const seatBack = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.45, 0.14), darkMat), true);
  seatBack.position.set(0, 1.72, -1.16);
  tg.add(seatBack);
  // steering column + wheel
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 8), darkMat);
  col.position.set(0, 1.88, -0.35);
  col.rotation.x = -0.5;
  tg.add(col);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 8, 16), darkMat);
  wheel.position.set(0, 2.18, -0.53);
  wheel.rotation.x = Math.PI / 2 - 0.5;
  tg.add(wheel);
  // vertical exhaust muffler stack
  const stack = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.15, 8), darkMat), true);
  stack.position.set(0.32, 2.25, 0.88);
  tg.add(stack);
  const muffler = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 8), darkMat), true);
  muffler.position.set(0.32, 2.1, 0.88);
  tg.add(muffler);
  // headlights
  for (const sx of [-0.66, 0.66]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.16, 10), chromeMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(sx, 1.42, 1.42);
    tg.add(lamp);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.1, 10), lightMat);
    lens.position.set(sx, 1.42, 1.51);
    tg.add(lens);
  }
  // big rear tires + yellow/cream hubs
  const rearTireGeo = new THREE.CylinderGeometry(0.82, 0.82, 0.46, 18);
  rearTireGeo.rotateZ(Math.PI / 2);
  const rearHubGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.5, 14);
  rearHubGeo.rotateZ(Math.PI / 2);
  for (const sx of [-0.95, 0.95]) {
    const tire = shadowed(new THREE.Mesh(rearTireGeo, darkMat), true);
    tire.position.set(sx, 0.82, -0.78);
    tg.add(tire);
    const hub = new THREE.Mesh(rearHubGeo, rimMat);
    hub.position.set(sx, 0.82, -0.78);
    tg.add(hub);
  }
  // smaller front wheels
  const frontTireGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.28, 14);
  frontTireGeo.rotateZ(Math.PI / 2);
  const frontHubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.31, 12);
  frontHubGeo.rotateZ(Math.PI / 2);
  for (const sx of [-0.72, 0.72]) {
    const tire = shadowed(new THREE.Mesh(frontTireGeo, darkMat), true);
    tire.position.set(sx, 0.46, 1.25);
    tg.add(tire);
    const hub = new THREE.Mesh(frontHubGeo, rimMat);
    hub.position.set(sx, 0.46, 1.25);
    tg.add(hub);
  }

  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  const hx = 1.2 * c + 1.8 * s, hz = 1.2 * s + 1.8 * c;
  addBox({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, top: y + 2.2 });
}

/** Build a classic galvanized steel lattice farm windmill; returns its rotor Object3D for animation. */
function buildWindmill(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  yaw: number,
  toon: (c: number, map?: THREE.Texture) => THREE.MeshToonMaterial,
  addBox: (b: Box) => void,
): THREE.Object3D {
  const wg = new THREE.Group();
  wg.position.set(x, y, z);
  wg.rotation.y = yaw;
  group.add(wg);

  const steelMat = toon(0x9ca4ac);
  const darkSteelMat = toon(0x5e666e);
  const bladeMat = toon(0xc8d0d6);
  const tailMat = toon(0xb8382c);

  const H = 13.5;
  const baseR = 1.35, topR = 0.28;
  const legLen = Math.hypot(H, baseR - topR);
  const legTilt = Math.atan2(baseR - topR, H);
  // 4 tapered corner legs
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const leg = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.11, legLen, 0.11), steelMat), true);
    const midR = (baseR + topR) / 2;
    leg.position.set(Math.cos(ang) * midR, H / 2, Math.sin(ang) * midR);
    leg.rotation.y = -ang;
    leg.rotation.z = legTilt;
    wg.add(leg);
  }
  // horizontal rings & cross-braces every 2.7 m
  const levels = 5;
  for (let lv = 1; lv < levels; lv++) {
    const t = lv / levels;
    const ly = t * H;
    const r = baseR + (topR - baseR) * t;
    const side = r * Math.SQRT2;
    for (let s = 0; s < 4; s++) {
      const a = (s * Math.PI) / 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(side, 0.08, 0.08), darkSteelMat);
      bar.position.set(Math.sin(a) * (side / 2), ly, Math.cos(a) * (side / 2));
      bar.rotation.y = a;
      wg.add(bar);
    }
  }
  // top platform & gear head
  const plat = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.9), darkSteelMat), true);
  plat.position.set(0, H, 0);
  wg.add(plat);
  const head = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.85), darkSteelMat), true);
  head.position.set(0, H + 0.35, 0.1);
  wg.add(head);
  // tail boom + red vane fin
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 2.2), steelMat);
  boom.position.set(0, H + 0.38, -1.2);
  wg.add(boom);
  const vane = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.95, 1.35), tailMat), true);
  vane.position.set(0, H + 0.42, -2.35);
  wg.add(vane);

  // spinning multi-blade turbine wheel
  const rotor = new THREE.Group();
  rotor.position.set(0, H + 0.38, 0.62);
  wg.add(rotor);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 12), darkSteelMat);
  hub.rotation.x = Math.PI / 2;
  rotor.add(hub);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.045, 6, 24), steelMat);
  rotor.add(rim);
  const innerRim = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.035, 6, 20), steelMat);
  rotor.add(innerRim);
  const BLADES = 14;
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.z = a;
    const blade = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.35, 0.035), bladeMat), true);
    blade.position.set(0, 1.12, 0);
    blade.rotation.y = 0.38; // pitched to catch the wind
    holder.add(blade);
    rotor.add(holder);
  }

  addBox({ minX: x - 1.3, maxX: x + 1.3, minZ: z - 1.3, maxZ: z + 1.3, top: y + H });
  return rotor;
}

/** Build a single classic pointed vertical picket geometry (base at y = 0, pointed tip at y = h). */
export function makePointedPicketGeometry(w = 0.11, h = 1.18, d = 0.032): THREE.BufferGeometry {
  const tipH = 0.14;
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h - tipH);
  s.lineTo(0, h);
  s.lineTo(-w / 2, h - tipH);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  geo.translate(0, 0, -d / 2);
  return geo;
}

/** Build a classic square fence post with a stepped pyramidal cap (base at y = 0). */
export function makeCappedPostGeometry(w = 0.17, h = 1.32): THREE.BufferGeometry {
  const shaft = new THREE.BoxGeometry(w, h, w).translate(0, h / 2, 0).toNonIndexed();
  const cap = new THREE.ConeGeometry(w * 0.82, 0.12, 4).rotateY(Math.PI / 4).translate(0, h + 0.06, 0).toNonIndexed();
  shaft.deleteAttribute('uv');
  cap.deleteAttribute('uv');
  return mergeGeometries([shaft, cap], false)!;
}

/**
 * Batched builder for classic white picket fences (capped posts, twin horizontal rails, and pointed vertical pickets)
 * that conform to terrain height and automatically leave clean gate openings across driveways or mid-field gates.
 */
class WhitePicketFenceBuilder {
  private posts: THREE.Matrix4[] = [];
  private rails: THREE.Matrix4[] = [];
  private pickets: THREE.Matrix4[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);

  addPolyline(
    pts: P2[],
    terrainAt: (x: number, z: number) => number,
    opts: { addBox?: (b: Box) => void; gateMid?: boolean; blocked?: (x: number, z: number) => boolean } = {},
  ): void {
    const { addBox, gateMid = false, blocked } = opts;
    const picketSpacing = 0.28;

    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const dx = bx - ax, dz = bz - az;
      const L = Math.hypot(dx, dz);
      if (L < 0.8) continue;
      const segs = Math.max(1, Math.round(L / 3.2));
      const yaw = -Math.atan2(dz, dx);
      const segLen = L / segs;
      const midK = Math.floor(segs / 2);
      const ux = dx / L, uz = dz / L;
      // normal perpendicular to fence line for offsetting pickets slightly in front of rails
      const nx = -uz, nz = ux;

      // determine which segments are open (gate or driveway crossing)
      const openSeg: boolean[] = [];
      for (let k = 0; k < segs; k++) {
        const t = (k + 0.5) / segs;
        const mx = ax + dx * t, mz = az + dz * t;
        const isGate = gateMid && segs >= 5 && (k === midK || k === midK - 1);
        const isBlocked = !!blocked && blocked(mx, mz);
        openSeg.push(isGate || isBlocked);
      }

      this.q.setFromAxisAngle(this.up, yaw);

      // posts: place at every segment boundary adjacent to at least one closed segment
      for (let k = 0; k <= segs; k++) {
        const leftClosed = k > 0 && !openSeg[k - 1];
        const rightClosed = k < segs && !openSeg[k];
        if (!leftClosed && !rightClosed) continue;
        const t = k / segs;
        const px = ax + dx * t, pz = az + dz * t;
        const py = terrainAt(px, pz);
        this.p.set(px, py - 0.06, pz);
        this.s.set(1, 1, 1);
        this.m.compose(this.p, this.q, this.s);
        this.posts.push(this.m.clone());
      }

      // rails & pointed pickets along each closed segment
      for (let k = 0; k < segs; k++) {
        if (openSeg[k]) continue;
        const t0 = k / segs, t1 = (k + 1) / segs;
        const tm = (t0 + t1) / 2;
        const mx = ax + dx * tm, mz = az + dz * tm;
        const my = terrainAt(mx, mz);

        // two horizontal stringer rails
        for (const ry of [0.32, 0.88]) {
          this.p.set(mx, my + ry, mz);
          this.s.set(segLen + 0.04, 1, 1);
          this.m.compose(this.p, this.q, this.s);
          this.rails.push(this.m.clone());
        }

        // vertical pointed pickets evenly spaced between posts
        const innerStart = 0.22;
        const innerEnd = segLen - 0.22;
        const count = Math.max(2, Math.floor((innerEnd - innerStart) / picketSpacing) + 1);
        for (let pi = 0; pi < count; pi++) {
          const dist = k * segLen + innerStart + (count > 1 ? (pi / (count - 1)) * (innerEnd - innerStart) : (innerEnd - innerStart) / 2);
          const wx = ax + ux * dist + nx * 0.04;
          const wz = az + uz * dist + nz * 0.04;
          const wy = terrainAt(wx, wz);
          this.p.set(wx, wy + 0.04, wz);
          this.s.set(1, 1, 1);
          this.m.compose(this.p, this.q, this.s);
          this.pickets.push(this.m.clone());
        }

        if (addBox) {
          const hx = Math.max(0.24, Math.abs(dx / segs) * 0.5);
          const hz = Math.max(0.24, Math.abs(dz / segs) * 0.5);
          addBox({ minX: mx - hx, maxX: mx + hx, minZ: mz - hz, maxZ: mz + hz, top: my + 1.25 });
        }
      }
    }
  }

  finish(group: THREE.Group, postMat: THREE.Material, picketMat: THREE.Material): void {
    if (this.posts.length) {
      const im = new THREE.InstancedMesh(makeCappedPostGeometry(), postMat, this.posts.length);
      this.posts.forEach((mat, i) => im.setMatrixAt(i, mat));
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      group.add(im);
    }
    if (this.rails.length) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.09, 0.06), postMat, this.rails.length);
      this.rails.forEach((mat, i) => im.setMatrixAt(i, mat));
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      group.add(im);
    }
    if (this.pickets.length) {
      const im = new THREE.InstancedMesh(makePointedPicketGeometry(), picketMat, this.pickets.length);
      this.pickets.forEach((mat, i) => im.setMatrixAt(i, mat));
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      group.add(im);
    }
  }
}

export interface BarnOpts {
  pts: P2[];
  baseY: number;
  seed: number;
  index: number;
  group: THREE.Group;
  textures: FarmTextures;
  terrainAt: (x: number, z: number) => number;
  toon: (c: number, map?: THREE.Texture) => THREE.MeshToonMaterial;
  addBox: (b: Box) => void;
  rotors: THREE.Object3D[];
}

/**
 * Classic American gambrel-roof barn with weathered board-and-batten siding, corrugated metal roof,
 * fieldstone foundation, cupola + weathervane, X-braced sliding doors, hayloft hood, lean-to hay shed,
 * attached concrete-stave grain silo, and farmyard tractor/windmill props.
 */
export function buildBarn(opts: BarnOpts): { topY: number } {
  const { pts, baseY, seed, index, group, textures, terrainAt, toon, addBox, rotors } = opts;
  const r = rng(seed);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const bw = x1 - x0, bd = z1 - z0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const wallH = 5.4;
  const lowerRise = 2.6, upperRise = 1.9;
  const totalPeakH = lowerRise + upperRise;
  const kneeX = bw * 0.34;

  const barnGroup = new THREE.Group();
  barnGroup.position.set(cx, baseY, cz);
  group.add(barnGroup);

  const barnReds = [0x9e2722, 0x8f241f, 0xa82e26, 0x942a24, 0x852620];
  const redMat = toon(barnReds[index % barnReds.length], textures.barnWood);
  const roofMat = toon(0xc2c8ce, textures.corrugatedMetal);
  const stoneMat = toon(0xd8d2c6, textures.fieldstone);
  const trimMat = toon(0xf6f2e8);
  const darkRecessMat = toon(0x221d1a);
  const ironMat = toon(0x2d3136);
  const glassMat = toon(0x6e8fa8);
  const timberMat = toon(0x7c5c3e, textures.barnWood);
  const haySideMat = toon(0xffffff, textures.haySide);
  const hayEndMat = toon(0xffffff, textures.hayEnd);
  const roundBaleMats = [haySideMat, hayEndMat, hayEndMat];

  // 1. Fieldstone foundation plinth (deep skirt below grade so it never floats)
  const plinth = shadowed(new THREE.Mesh(new THREE.BoxGeometry(bw + 0.3, 1.5, bd + 0.3), stoneMat), true);
  plinth.position.set(0, 0.15, 0);
  barnGroup.add(plinth);

  // 2. Main board-and-batten barn walls
  const body = shadowed(new THREE.Mesh(new THREE.BoxGeometry(bw, wallH, bd), redMat), true);
  body.position.set(0, 0.85 + wallH / 2, 0);
  barnGroup.add(body);

  // Crisp white corner trim boards
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const corner = new THREE.Mesh(new THREE.BoxGeometry(0.24, wallH + 0.1, 0.24), trimMat);
      corner.position.set(sx * (bw / 2 - 0.02), 0.85 + wallH / 2, sz * (bd / 2 - 0.02));
      barnGroup.add(corner);
    }
  }

  // 3. Gambrel gable end walls (pentagonal red siding fill under the gambrel roof)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-bw / 2, 0);
  gableShape.lineTo(-kneeX, lowerRise);
  gableShape.lineTo(0, totalPeakH);
  gableShape.lineTo(kneeX, lowerRise);
  gableShape.lineTo(bw / 2, 0);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: bd, bevelEnabled: false });
  gableGeo.translate(0, 0, -bd / 2);
  const gableWall = shadowed(new THREE.Mesh(gableGeo, redMat), true);
  gableWall.position.set(0, 0.85 + wallH, 0);
  barnGroup.add(gableWall);

  // 4. Four pitched corrugated-metal gambrel roof slopes + overhanging eaves + white rake trim
  const roofLen = bd + 1.4;
  const eaveY = 0.85 + wallH;
  const addSlope = (ax: number, ay: number, bx: number, by: number, overhangA = 0, overhangB = 0) => {
    const dx = bx - ax, dy = by - ay;
    const L = Math.hypot(dx, dy);
    const ux = dx / L, uy = dy / L;
    const pAx = ax - ux * overhangA, pAy = ay - uy * overhangA;
    const pBx = bx + ux * overhangB, pBy = by + uy * overhangB;
    const len = Math.hypot(pBx - pAx, pBy - pAy);
    const ang = Math.atan2(pBy - pAy, pBx - pAx);
    const mx = (pAx + pBx) / 2, my = (pAy + pBy) / 2;
    const slab = shadowed(new THREE.Mesh(new THREE.BoxGeometry(len, 0.2, roofLen), roofMat), true);
    slab.position.set(mx, eaveY + my + 0.1, 0);
    slab.rotation.z = ang;
    barnGroup.add(slab);
    // crisp white rake trim along front & back eaves
    for (const fz of [-roofLen / 2 - 0.02, roofLen / 2 + 0.02]) {
      const rake = new THREE.Mesh(new THREE.BoxGeometry(len + 0.06, 0.24, 0.1), trimMat);
      rake.position.set(mx, eaveY + my + 0.08, fz);
      rake.rotation.z = ang;
      barnGroup.add(rake);
    }
  };
  addSlope(-bw / 2, 0, -kneeX, lowerRise, 0.7, 0.12);
  addSlope(-kneeX, lowerRise, 0, totalPeakH, 0.12, 0.12);
  addSlope(0, totalPeakH, kneeX, lowerRise, 0.12, 0.12);
  addSlope(kneeX, lowerRise, bw / 2, 0, 0.12, 0.7);
  // ridge cap
  const ridge = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, roofLen + 0.1), trimMat), true);
  ridge.position.set(0, eaveY + totalPeakH + 0.2, 0);
  barnGroup.add(ridge);

  // 5. Roof cupola + louvered vents + weathervane
  const cupY = eaveY + totalPeakH + 0.1;
  const cupBase = shadowed(new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 2.1), trimMat), true);
  cupBase.position.set(0, cupY + 0.75, 0);
  barnGroup.add(cupBase);
  for (const [lx, lz, w, d] of [[0, 1.07, 1.35, 0.08], [0, -1.07, 1.35, 0.08], [1.07, 0, 0.08, 1.35], [-1.07, 0, 0.08, 1.35]] as const) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(w, 0.82, d), ironMat);
    louver.position.set(lx, cupY + 0.82, lz);
    barnGroup.add(louver);
  }
  const cupRoof = shadowed(new THREE.Mesh(new THREE.ConeGeometry(1.75, 1.15, 4), roofMat), true);
  cupRoof.rotation.y = Math.PI / 4;
  cupRoof.position.set(0, cupY + 2.02, 0);
  barnGroup.add(cupRoof);
  // weathervane mast + arrow
  const vaneMast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.3, 6), ironMat);
  vaneMast.position.set(0, cupY + 3.1, 0);
  barnGroup.add(vaneMast);
  const vaneArrow = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.07, 0.07), ironMat);
  vaneArrow.position.set(0, cupY + 3.45, 0);
  vaneArrow.rotation.y = r() * Math.PI;
  barnGroup.add(vaneArrow);

  // 6. Double sliding X-braced barn doors + hayloft doors + projecting hay hood on front & back
  for (const sz of [-1, 1]) {
    const faceZ = sz * (bd / 2);
    // dark doorway recess
    const recess = new THREE.Mesh(new THREE.BoxGeometry(4.8, 4.3, 0.1), darkRecessMat);
    recess.position.set(0, 0.85 + 2.15, faceZ + sz * 0.02);
    barnGroup.add(recess);
    // overhead iron sliding rail
    const track = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.16, 0.16), ironMat);
    track.position.set(0, 0.85 + 4.46, faceZ + sz * 0.16);
    barnGroup.add(track);
    // twin sliding doors (slightly ajar on one side for realism)
    const ajar = sz === 1 ? 0.35 : 0;
    for (const side of [-1, 1]) {
      const dx = side * (1.22 + ajar * 0.5);
      const dw = 2.35, dh = 4.25;
      const dg = new THREE.Group();
      dg.position.set(dx, 0.85 + dh / 2, faceZ + sz * 0.12);
      barnGroup.add(dg);
      dg.add(shadowed(new THREE.Mesh(new THREE.BoxGeometry(dw, dh, 0.12), redMat), true));
      // white perimeter frame
      const topB = new THREE.Mesh(new THREE.BoxGeometry(dw + 0.06, 0.2, 0.16), trimMat);
      topB.position.y = dh / 2 - 0.1;
      const botB = new THREE.Mesh(new THREE.BoxGeometry(dw + 0.06, 0.2, 0.16), trimMat);
      botB.position.y = -dh / 2 + 0.1;
      const midB = new THREE.Mesh(new THREE.BoxGeometry(dw + 0.06, 0.18, 0.16), trimMat);
      const lB = new THREE.Mesh(new THREE.BoxGeometry(0.2, dh, 0.16), trimMat);
      lB.position.x = -dw / 2 + 0.1;
      const rB = new THREE.Mesh(new THREE.BoxGeometry(0.2, dh, 0.16), trimMat);
      rB.position.x = dw / 2 - 0.1;
      dg.add(topB, botB, midB, lB, rB);
      // X-bracing diagonals in upper & lower half
      const diagLen = Math.hypot(dw - 0.4, dh / 2 - 0.35);
      const diagAng = Math.atan2(dh / 2 - 0.35, dw - 0.4);
      for (const hy of [-dh / 4, dh / 4]) {
        for (const sgn of [-1, 1]) {
          const br = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.15, 0.16), trimMat);
          br.position.y = hy;
          br.rotation.z = sgn * diagAng;
          dg.add(br);
        }
      }
    }
    // hayloft door up in the gable + projecting hay hood beam
    const loftY = eaveY + 1.55;
    const loftFrame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.35, 0.16), trimMat);
    loftFrame.position.set(0, loftY, faceZ + sz * 0.06);
    barnGroup.add(loftFrame);
    const loftDoor = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.95, 0.18), redMat);
    loftDoor.position.set(0, loftY, faceZ + sz * 0.08);
    barnGroup.add(loftDoor);
    const loftCross = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.14, 0.2), trimMat);
    loftCross.position.set(0, loftY, faceZ + sz * 0.09);
    barnGroup.add(loftCross);
    // projecting hay hoist beam under the ridge peak
    const hoistBeam = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 1.45), timberMat), true);
    hoistBeam.position.set(0, eaveY + totalPeakH - 0.35, faceZ + sz * 0.72);
    barnGroup.add(hoistBeam);
  }

  // 7. Side barn windows along both flanks
  for (const sx of [-1, 1]) {
    for (const wz of [-bd * 0.32, 0, bd * 0.32]) {
      const wg = new THREE.Group();
      wg.position.set(sx * (bw / 2 + 0.04), 0.85 + 2.9, wz);
      wg.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      wg.add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.4, 0.1), trimMat));
      wg.add(new THREE.Mesh(new THREE.BoxGeometry(1.06, 1.16, 0.12), glassMat));
      wg.add(new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.06, 0.14), trimMat));
      wg.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.18, 0.14), trimMat));
      barnGroup.add(wg);
    }
  }

  // 8. Attached concrete-stave grain silo beside the +X / -Z corner of the barn
  const siloR = 2.65;
  const siloH = 13.8;
  const siloLx = bw / 2 + siloR + 0.85;
  const siloLz = -bd * 0.24;
  const siloWx = cx + siloLx, siloWz = cz + siloLz;
  const siloBaseY = terrainAt(siloWx, siloWz);
  const siloGroup = new THREE.Group();
  siloGroup.position.set(siloWx, siloBaseY, siloWz);
  group.add(siloGroup);

  const siloMat = toon(0xe6e0d4, textures.siloStave);
  const siloBody = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(siloR, siloR + 0.08, siloH, 20), siloMat), true);
  siloBody.position.y = siloH / 2 - 0.3;
  siloGroup.add(siloBody);
  // galvanized hemispherical dome cap
  const siloDome = shadowed(new THREE.Mesh(new THREE.SphereGeometry(siloR + 0.12, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), roofMat), true);
  siloDome.position.y = siloH - 0.35;
  siloGroup.add(siloDome);
  // exterior unloading chute facing the barn
  const chute = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.1, siloH - 1.2, 1.05), roofMat), true);
  chute.position.set(-siloR - 0.25, (siloH - 1.2) / 2 + 0.2, 0);
  siloGroup.add(chute);
  // filler pipe running up the outside
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, siloH + 0.6, 8), ironMat);
  pipe.position.set(0, siloH / 2, siloR + 0.16);
  siloGroup.add(pipe);
  addBox({ minX: siloWx - siloR, maxX: siloWx + siloR, minZ: siloWz - siloR, maxZ: siloWz + siloR, top: siloBaseY + siloH + siloR });

  // 9. Stacked round hay bales & wooden water trough beside the barn
  const baleR = 0.85, baleLen = 1.65;
  const baleGeo = new THREE.CylinderGeometry(baleR, baleR, baleLen, 14);
  baleGeo.rotateZ(Math.PI / 2);
  const baleX = cx + bw / 2 + 2.4;
  const baleZ = cz + bd * 0.22;
  const balePositions: [number, number, number, number][] = [
    [baleX, baleZ - 1.0, 0, 0.15],
    [baleX, baleZ + 0.9, 0, -0.1],
    [baleX, baleZ - 0.05, baleR * 1.62, 0.05],
  ];
  for (const [bx, bz, lift, rot] of balePositions) {
    const by = terrainAt(bx, bz) + baleR + lift;
    const bale = shadowed(new THREE.Mesh(baleGeo, roundBaleMats), true);
    bale.position.set(bx, by, bz);
    bale.rotation.y = rot;
    group.add(bale);
  }
  addBox({ minX: baleX - 1.0, maxX: baleX + 1.0, minZ: baleZ - 2.0, maxZ: baleZ + 1.9, top: terrainAt(baleX, baleZ) + baleR * 3.5 });

  // wooden livestock water trough on the barn's west side
  const tx = cx - bw / 2 - 1.8, tz = cz + bd * 0.18;
  const ty = terrainAt(tx, tz);
  const trough = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.72, 2.6), timberMat), true);
  trough.position.set(tx, ty + 0.36, tz);
  group.add(trough);
  const troughWater = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 2.42), toon(0x4a8cb8));
  troughWater.position.set(tx, ty + 0.66, tz);
  group.add(troughWater);
  addBox({ minX: tx - 0.6, maxX: tx + 0.6, minZ: tz - 1.35, maxZ: tz + 1.35, top: ty + 0.75 });

  // 10. Parked vintage tractor near the barn apron (alternate classic red & John-Deere green)
  const trX = cx - bw * 0.18, trZ = cz + bd / 2 + 4.2;
  const trColor = index % 2 === 0 ? 0x2d7a36 : 0xb82e24;
  buildTractor(group, trX, terrainAt(trX, trZ), trZ, 0.35 + (index % 3) * 0.4, trColor, toon, addBox);

  // 11. Steel lattice farm windmill at 3 of the 5 farmsteads
  if (index % 2 === 0) {
    const wx = cx + bw / 2 + 6.5, wz = cz - bd / 2 - 2.5;
    rotors.push(buildWindmill(group, wx, terrainAt(wx, wz), wz, 0.6 + index * 0.5, toon, addBox));
  }

  return { topY: baseY + 0.85 + wallH + totalPeakH };
}

export interface ShedOpts {
  pts: P2[];
  baseY: number;
  seed: number;
  group: THREE.Group;
  textures: FarmTextures;
  toon: (c: number, map?: THREE.Texture) => THREE.MeshToonMaterial;
}

/** Rustic timber & corrugated-metal farm equipment shed (pole barn) with semi-open bay. */
export function buildEquipmentShed(opts: ShedOpts): { topY: number } {
  const { pts, baseY, seed, group, textures, toon } = opts;
  const r = rng(seed);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const bw = x1 - x0, bd = z1 - z0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const hFront = 3.5, hBack = 2.6;

  const sg = new THREE.Group();
  sg.position.set(cx, baseY, cz);
  group.add(sg);

  const woodTones = [0x8b6a48, 0x7c5d3e, 0x964538, 0x6f5842];
  const wallMat = toon(woodTones[Math.floor(r() * woodTones.length)], textures.barnWood);
  const roofMat = toon(0xb8c0c8, textures.corrugatedMetal);
  const postMat = toon(0x5a432e);
  const darkMat = toon(0x26221e);

  // concrete/stone sill
  const sill = shadowed(new THREE.Mesh(new THREE.BoxGeometry(bw + 0.16, 0.7, bd + 0.16), toon(0x9a9488)), true);
  sill.position.y = -0.1;
  sg.add(sill);

  // enclosed back & side walls + dark interior core
  const body = shadowed(new THREE.Mesh(new THREE.BoxGeometry(bw, hBack, bd), wallMat), true);
  body.position.set(0, 0.2 + hBack / 2, 0);
  sg.add(body);

  // wide open-bay recess on the front (+Z) and timber support posts
  const bay = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.2, hBack - 0.35, 0.14), darkMat);
  bay.position.set(0, 0.2 + (hBack - 0.35) / 2, bd / 2 + 0.02);
  sg.add(bay);
  for (const px of [-bw / 2 + 0.3, 0, bw / 2 - 0.3]) {
    const post = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.24, hFront - 0.15, 0.24), postMat), true);
    post.position.set(px, 0.2 + (hFront - 0.15) / 2, bd / 2 + 0.06);
    sg.add(post);
  }
  // timber header beam across front
  const header = shadowed(new THREE.Mesh(new THREE.BoxGeometry(bw + 0.2, 0.26, 0.28), postMat), true);
  header.position.set(0, 0.2 + hFront - 0.25, bd / 2 + 0.06);
  sg.add(header);

  // sloped corrugated galvanized lean-to roof
  const slopeLen = Math.hypot(bd + 1.0, hFront - hBack);
  const slopeAng = Math.atan2(hFront - hBack, bd + 1.0);
  const roof = shadowed(new THREE.Mesh(new THREE.BoxGeometry(bw + 0.9, 0.16, slopeLen), roofMat), true);
  roof.position.set(0, 0.2 + (hFront + hBack) / 2 + 0.12, 0);
  roof.rotation.x = -slopeAng;
  sg.add(roof);

  return { topY: baseY + hFront + 0.4 };
}

export interface FarmFieldsOpts {
  parks: { k: string; p: P2[] }[];
  group: THREE.Group;
  gradient: THREE.DataTexture;
  textures: FarmTextures;
  windUniform: { value: number };
  terrainAt: (x: number, z: number) => number;
  toon: (c: number, map?: THREE.Texture) => THREE.MeshToonMaterial;
  addBox: (b: Box) => void;
  onRoad?: (x: number, z: number) => boolean;
  rand: () => number;
}

/** Build a merged corn plant geometry (stalk + 4 arching broad leaves + 2 golden-husk corn ears) with vertex colors. */
function makeCornPlantGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, topRGB: [number, number, number], botRGB: [number, number, number]) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.deleteAttribute('uv');
    const pos = ng.getAttribute('position');
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      lo = Math.min(lo, pos.getY(i));
      hi = Math.max(hi, pos.getY(i));
    }
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) - lo) / (hi - lo || 1);
      col[i * 3] = botRGB[0] + (topRGB[0] - botRGB[0]) * t;
      col[i * 3 + 1] = botRGB[1] + (topRGB[1] - botRGB[1]) * t;
      col[i * 3 + 2] = botRGB[2] + (topRGB[2] - botRGB[2]) * t;
    }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return ng;
  };

  // central segmented stalk (normalized height 0..1)
  const stalk = new THREE.CylinderGeometry(0.032, 0.068, 1.0, 5);
  stalk.translate(0, 0.5, 0);
  parts.push(paint(stalk, [0.62, 0.78, 0.34], [0.32, 0.48, 0.2]));

  // 4 arching broad corn leaf blades radiating at staggered heights
  const leafSpecs: [number, number, number][] = [
    [0.28, 0.0, 0.44],
    [0.44, 1.65, 0.48],
    [0.6, 3.25, 0.46],
    [0.75, 4.8, 0.38],
  ];
  for (const [y0, ang, len] of leafSpecs) {
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const px = -sa, pz = ca; // width axis
    const w0 = 0.065, w1 = 0.095;
    // base -> mid-arch -> drooping tip (2 quads = 4 triangles, double-sided)
    const p0L = [px * w0, y0, pz * w0];
    const p0R = [-px * w0, y0, -pz * w0];
    const p1L = [ca * len * 0.55 + px * w1, y0 + 0.11, sa * len * 0.55 + pz * w1];
    const p1R = [ca * len * 0.55 - px * w1, y0 + 0.11, sa * len * 0.55 - pz * w1];
    const tip = [ca * len, y0 - 0.06, sa * len];
    const tris: [number[], number[], number[], [number, number, number]][] = [
      [p0L, p0R, p1R, [0.42, 0.65, 0.24]],
      [p0L, p1R, p1L, [0.42, 0.65, 0.24]],
      [p1L, p1R, tip, [0.68, 0.84, 0.36]],
      // back faces
      [p0R, p0L, p1R, [0.36, 0.56, 0.2]],
      [p1R, p0L, p1L, [0.36, 0.56, 0.2]],
      [p1R, p1L, tip, [0.58, 0.74, 0.3]],
    ];
    for (const [a, b, c, rgb] of tris) {
      pos.push(...a, ...b, ...c);
      nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      col.push(...rgb, ...rgb, ...rgb);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(lg);
  }

  // 1 angled golden-husk ear of corn tucked near mid-stalk
  const ear = new THREE.ConeGeometry(0.055, 0.2, 5);
  ear.rotateZ(-0.45);
  ear.translate(0.08, 0.54, 0.03);
  parts.push(paint(ear, [0.92, 0.78, 0.32], [0.66, 0.62, 0.26]));

  return mergeGeometries(parts, false)!;
}

/** Build a merged wheat clump geometry (5 slender swaying stalks with heavier golden seed heads). */
function makeWheatClumpGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + i * 0.4;
    const ox = Math.cos(a) * 0.26, oz = Math.sin(a) * 0.26;
    const leanX = Math.cos(a) * 0.14, leanZ = Math.sin(a) * 0.14;
    const h = 0.88 + (i % 3) * 0.14;
    // thin blade stem
    const stem = new THREE.CylinderGeometry(0.018, 0.032, h, 4).toNonIndexed();
    stem.deleteAttribute('uv');
    stem.translate(ox, h / 2, oz);
    const sp = stem.getAttribute('position');
    const sc = new Float32Array(sp.count * 3);
    for (let k = 0; k < sp.count; k++) {
      const t = sp.getY(k) / h;
      sp.setX(k, sp.getX(k) + leanX * t);
      sp.setZ(k, sp.getZ(k) + leanZ * t);
      sc[k * 3] = 0.68 + 0.24 * t;
      sc[k * 3 + 1] = 0.56 + 0.22 * t;
      sc[k * 3 + 2] = 0.24 + 0.1 * t;
    }
    stem.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    parts.push(stem);
    // fuller golden grain ear at top
    const head = new THREE.ConeGeometry(0.055, 0.28, 4).toNonIndexed();
    head.deleteAttribute('uv');
    head.translate(ox + leanX, h + 0.08, oz + leanZ);
    const hp = head.getAttribute('position');
    const hc = new Float32Array(hp.count * 3);
    for (let k = 0; k < hp.count; k++) {
      hc[k * 3] = 0.96;
      hc[k * 3 + 1] = 0.78;
      hc[k * 3 + 2] = 0.34;
    }
    head.setAttribute('color', new THREE.BufferAttribute(hc, 3));
    parts.push(head);
  }
  return mergeGeometries(parts, false)!;
}

/** Build sunflower stalk + broad leaves geometry. */
function makeSunflowerStalkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.038, 0.06, 1.0, 5).toNonIndexed();
  stem.deleteAttribute('uv');
  stem.translate(0, 0.5, 0);
  parts.push(stem);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.4;
    const y = 0.35 + i * 0.2;
    const leaf = new THREE.CylinderGeometry(0.01, 0.16, 0.34, 4).toNonIndexed();
    leaf.deleteAttribute('uv');
    leaf.scale(1, 1, 0.35);
    leaf.rotateZ(-1.05);
    leaf.rotateY(a);
    leaf.translate(Math.cos(a) * 0.16, y, Math.sin(a) * 0.16);
    parts.push(leaf);
  }
  return mergeGeometries(parts, false)!;
}

/** Build sunflower bloom head (bright yellow petal ring + dark chocolate seed disc). */
function makeSunflowerHeadGeometry(): THREE.BufferGeometry {
  const paint = (g: THREE.BufferGeometry, rgb: [number, number, number]) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.deleteAttribute('uv');
    const n = ng.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = rgb[0];
      col[i * 3 + 1] = rgb[1];
      col[i * 3 + 2] = rgb[2];
    }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return ng;
  };
  const petals = new THREE.CylinderGeometry(0.28, 0.24, 0.05, 10);
  petals.rotateX(Math.PI / 2 - 0.35);
  const center = new THREE.CylinderGeometry(0.15, 0.15, 0.07, 10);
  center.rotateX(Math.PI / 2 - 0.35);
  center.translate(0, 0.01, 0.02);
  return mergeGeometries([paint(petals, [0.98, 0.8, 0.14]), paint(center, [0.24, 0.14, 0.08])], false)!;
}

/** Populate all rural crop fields, farmyard white picket fences, and pasture hay bales. */
export function buildFarmFields(opts: FarmFieldsOpts): void {
  const { parks, group, gradient, textures, windUniform, terrainAt, toon, addBox, onRoad, rand } = opts;
  const picketPostMat = toon(0xf2efe6);
  const picketMat = toon(0xf9f7f0);
  const picketFence = new WhitePicketFenceBuilder();
  const haySideMat = toon(0xffffff, textures.haySide);
  const hayEndMat = toon(0xffffff, textures.hayEnd);
  const roundBaleMats = [haySideMat, hayEndMat, hayEndMat];

  // Collect instances across all fields of each crop type
  const cornSpots: [number, number, number, number, number, number][] = []; // [x, y, z, h, rot, tint]
  const wheatSpots: [number, number, number, number, number, number][] = [];
  const sunSpots: [number, number, number, number, number][] = []; // [x, y, z, h, yaw]
  const CORN_CAP = 18000;
  const WHEAT_CAP = 16000;
  const SUN_CAP = 5200;

  const cornTints = [0x8eb84a, 0x7ca83e, 0x9ec052, 0x6f9a38, 0xa8be4e];
  const wheatTints = [0xe8c456, 0xdcb448, 0xf0d068, 0xd4a842, 0xe4be50];

  for (const p of parks) {
    if (p.p.length < 3) continue;
    if (p.k !== 'cornfield' && p.k !== 'wheatfield' && p.k !== 'sunflower' && p.k !== 'pasture' && p.k !== 'farmyard') continue;

    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of p.p) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }

    if (p.k === 'farmyard') {
      // Classic white picket fence framing each farmstead, leaving the gravel driveway entrance open
      const pad = 1.6;
      const border: P2[] = [[x0 - pad, z0 - pad], [x1 + pad, z0 - pad], [x1 + pad, z1 + pad], [x0 - pad, z1 + pad], [x0 - pad, z0 - pad]];
      picketFence.addPolyline(border, terrainAt, { addBox, gateMid: false, blocked: onRoad });
      continue;
    }

    // Classic white picket fence bordering every crop field and pasture, with open farm gates
    const border: P2[] = [[x0 + 0.5, z0 + 0.5], [x1 - 0.5, z0 + 0.5], [x1 - 0.5, z1 - 0.5], [x0 + 0.5, z1 - 0.5], [x0 + 0.5, z0 + 0.5]];
    picketFence.addPolyline(border, terrainAt, { addBox: p.k === 'pasture' ? addBox : undefined, gateMid: true, blocked: onRoad });

    if (p.k === 'cornfield') {
      // Neatly aligned plowed furrow rows
      for (let x = x0 + 2.5; x <= x1 - 2.5 && cornSpots.length < CORN_CAP; x += 2.2) {
        for (let z = z0 + 2.5; z <= z1 - 2.5 && cornSpots.length < CORN_CAP; z += 1.95) {
          const jx = x + (rand() - 0.5) * 0.28;
          const jz = z + (rand() - 0.5) * 0.35;
          cornSpots.push([jx, terrainAt(jx, jz), jz, 2.0 + rand() * 0.85, rand() * Math.PI * 2, cornTints[Math.floor(rand() * cornTints.length)]]);
        }
      }
    } else if (p.k === 'wheatfield') {
      for (let x = x0 + 2.2; x <= x1 - 2.2 && wheatSpots.length < WHEAT_CAP; x += 2.15) {
        for (let z = z0 + 2.2; z <= z1 - 2.2 && wheatSpots.length < WHEAT_CAP; z += 2.15) {
          const jx = x + (rand() - 0.5) * 0.75;
          const jz = z + (rand() - 0.5) * 0.75;
          wheatSpots.push([jx, terrainAt(jx, jz), jz, 0.95 + rand() * 0.42, rand() * Math.PI * 2, wheatTints[Math.floor(rand() * wheatTints.length)]]);
        }
      }
    } else if (p.k === 'sunflower') {
      for (let x = x0 + 2.5; x <= x1 - 2.5 && sunSpots.length < SUN_CAP; x += 2.4) {
        for (let z = z0 + 2.5; z <= z1 - 2.5 && sunSpots.length < SUN_CAP; z += 2.2) {
          const jx = x + (rand() - 0.5) * 0.32;
          const jz = z + (rand() - 0.5) * 0.32;
          sunSpots.push([jx, terrainAt(jx, jz), jz, 1.55 + rand() * 0.55, 0.65 + (rand() - 0.5) * 0.35]);
        }
      }
    } else if (p.k === 'pasture') {
      // Scattered rolled round hay bales + stacked cluster + livestock water trough
      const baleR = 0.9, baleLen = 1.7;
      const baleGeo = new THREE.CylinderGeometry(baleR, baleR, baleLen, 14);
      baleGeo.rotateZ(Math.PI / 2);
      const count = Math.max(8, Math.min(20, Math.floor(((x1 - x0) * (z1 - z0)) / 950)));
      for (let i = 0; i < count; i++) {
        const bx = x0 + 10 + rand() * (x1 - x0 - 20);
        const bz = z0 + 10 + rand() * (z1 - z0 - 20);
        const by = terrainAt(bx, bz) + baleR;
        const rot = rand() * Math.PI;
        const bale = shadowed(new THREE.Mesh(baleGeo, roundBaleMats), true);
        bale.position.set(bx, by, bz);
        bale.rotation.y = rot;
        group.add(bale);
        addBox({ minX: bx - 1.0, maxX: bx + 1.0, minZ: bz - 1.0, maxZ: bz + 1.0, top: by + baleR });
      }
      // pasture water trough near the north-east corner
      const tx = x1 - 7, tz = z0 + 7;
      const ty = terrainAt(tx, tz);
      const trough = shadowed(new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.72, 1.15), toon(0x7c5c3e, textures.barnWood)), true);
      trough.position.set(tx, ty + 0.36, tz);
      group.add(trough);
      const water = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.95), toon(0x4a8cb8));
      water.position.set(tx, ty + 0.66, tz);
      group.add(water);
      addBox({ minX: tx - 1.45, maxX: tx + 1.45, minZ: tz - 0.65, maxZ: tz + 0.65, top: ty + 0.75 });
    }
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3(), col = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);

  // 1. Instanced Cornfields (multi-part stalk+leaves+ears + golden tassels, swaying in wind)
  if (cornSpots.length) {
    const cornGeo = makeCornPlantGeometry();
    const tasselGeo = new THREE.ConeGeometry(0.11, 0.38, 5);
    tasselGeo.translate(0, 0.19, 0);
    const cornMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient, vertexColors: true, side: THREE.DoubleSide });
    const tasselMat = toon(0xe6c356);
    applyWindSway(cornMat, windUniform, 0.055, 1.5);
    applyWindSway(tasselMat, windUniform, 0.055, 1.5);

    const stalkMesh = new THREE.InstancedMesh(cornGeo, cornMat, cornSpots.length);
    const tasselMesh = new THREE.InstancedMesh(tasselGeo, tasselMat, cornSpots.length);
    for (let i = 0; i < cornSpots.length; i++) {
      const [x, y, z, h, rot, tint] = cornSpots[i];
      q.setFromAxisAngle(up, rot);
      pos.set(x, y, z);
      s.set(1.15, h, 1.15);
      m.compose(pos, q, s);
      stalkMesh.setMatrixAt(i, m);
      stalkMesh.setColorAt(i, col.setHex(tint));

      pos.set(x, y + h - 0.04, z);
      s.set(1, 1, 1);
      m.compose(pos, q, s);
      tasselMesh.setMatrixAt(i, m);
    }
    stalkMesh.receiveShadow = true;
    stalkMesh.frustumCulled = false;
    tasselMesh.frustumCulled = false;
    group.add(stalkMesh, tasselMesh);
  }

  // 2. Instanced Golden Wheatfields (rolling wind wave across dense amber clumps)
  if (wheatSpots.length) {
    const wheatGeo = makeWheatClumpGeometry();
    const wheatMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient, vertexColors: true });
    applyWindSway(wheatMat, windUniform, 0.14, 1.8);
    const wheatMesh = new THREE.InstancedMesh(wheatGeo, wheatMat, wheatSpots.length);
    for (let i = 0; i < wheatSpots.length; i++) {
      const [x, y, z, h, rot, tint] = wheatSpots[i];
      q.setFromAxisAngle(up, rot);
      pos.set(x, y, z);
      s.set(1.35, h, 1.35);
      m.compose(pos, q, s);
      wheatMesh.setMatrixAt(i, m);
      wheatMesh.setColorAt(i, col.setHex(tint));
    }
    wheatMesh.receiveShadow = true;
    wheatMesh.frustumCulled = false;
    group.add(wheatMesh);
  }

  // 3. Instanced Sunflower Fields (tall stalks + sun-facing golden blooms)
  if (sunSpots.length) {
    const stalkGeo = makeSunflowerStalkGeometry();
    const headGeo = makeSunflowerHeadGeometry();
    const stalkMat = toon(0x5b8c32);
    const headMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient, vertexColors: true });
    applyWindSway(stalkMat, windUniform, 0.05, 1.4);
    applyWindSway(headMat, windUniform, 0.05, 1.4);

    const stalkMesh = new THREE.InstancedMesh(stalkGeo, stalkMat, sunSpots.length);
    const headMesh = new THREE.InstancedMesh(headGeo, headMat, sunSpots.length);
    for (let i = 0; i < sunSpots.length; i++) {
      const [x, y, z, h, yaw] = sunSpots[i];
      q.setFromAxisAngle(up, yaw);
      pos.set(x, y, z);
      s.set(1.1, h, 1.1);
      m.compose(pos, q, s);
      stalkMesh.setMatrixAt(i, m);

      pos.set(x, y + h, z);
      s.set(1.2, 1.2, 1.2);
      m.compose(pos, q, s);
      headMesh.setMatrixAt(i, m);
    }
    stalkMesh.receiveShadow = true;
    stalkMesh.frustumCulled = false;
    headMesh.frustumCulled = false;
    group.add(stalkMesh, headMesh);
  }

  // 4. Batched classic white picket fences around all farmsteads, fields, and pastures
  picketFence.finish(group, picketPostMat, picketMat);
}
