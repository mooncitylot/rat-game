import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Procedural sculpted human geometries shared by both close-up articulated `Human` rigs
 * and instanced background `Crowd` walkers.
 *
 * Uses asymmetric lofted cross-sections and beveled extrusions so silhouettes, posture,
 * clothing layers, and footwear read cleanly under 3-band toon shading and manga-ink outlines.
 */

// ------------------------------------------------------------------------------------------------
// Palettes (Chicago / Wrigleyville urban clothing + natural skin & hair tones)
// ------------------------------------------------------------------------------------------------

export const SKIN = [0xf4cfb0, 0xe8b994, 0xd49c72, 0xb57a50, 0x8a5636, 0x5f3922];
export const HAIR = [
  0x181310, 0x261912, 0x3f271a, 0x5c3a24, 0x825735,
  0xb88b4e, 0xd5be85, 0x8b3a1e, 0x7c7c80, 0xc4c4c8,
  0x2c8c88, 0xc74b7d,
];
export const JACKET = [
  0x8a2f3a, 0x28436e, 0x335d42, 0xa8823c, 0x52396e,
  0x363b45, 0x945529, 0x286163, 0xc8482e, 0xd8ba4c,
  0x484952, 0xe2dccb, 0x1e2028, 0x1a3a7a, 0x6b3036,
];
export const SHIRT = [
  0xf0ece0, 0xd9d2c0, 0x262830, 0x3e5c8a, 0x8e3a42,
  0x486e56, 0xcfa758, 0x6c7280, 0xd8c2b2, 0x2b4b5c,
];
export const PANTS = [
  0x2b3a55, 0x3d5172, 0x1f2027, 0x454750, 0x8f7e60,
  0x5a4030, 0x666872, 0x323b38, 0x252c3d,
];
export const SHOES = [
  0x1d1c22, 0xece8dc, 0x593622, 0xb83424, 0x2c3b58,
  0x3d3f46, 0x7d5838, 0x2f5442,
];
export const SOLES = [0xf2eee4, 0x1e1d22, 0x6a5038, 0xdcd6c8];
export const SOCKS = [0xf0ece2, 0x24252c, 0x4e525c, 0x364a68];
export const SCARF = [0xb8323c, 0x264b7c, 0xd8a83c, 0x3b6a4e, 0xe2dac8, 0x5d3b6e];
export const BAG = [0x2a2930, 0x6b442a, 0x374c3e, 0x2c3c56, 0x8c3b32, 0xb89d74, 0x4a4c54];

// ------------------------------------------------------------------------------------------------
// Geometry cache & loft builder
// ------------------------------------------------------------------------------------------------

const cache = new Map<string, THREE.BufferGeometry>();

export function cachedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    g = make();
    cache.set(key, g);
  }
  return g;
}

export interface RingSpec {
  y: number;
  rx: number;
  rzF: number; // +Z half-depth (front)
  rzB: number; // -Z half-depth (back)
  zc?: number; // Z center offset
  xc?: number; // X center offset
  sq?: number; // superellipse power (2 = ellipse, >2 = squircle)
  flute?: number; // subtle radial wave amplitude (e.g. skirt pleats)
  fluteFreq?: number;
}

/**
 * Build a smooth, outward-facing lofted BufferGeometry from a bottom-to-top stack of
 * asymmetric elliptical/squircle cross-section rings.
 */
export function loft(
  rings: RingSpec[],
  radialSegs = 12,
  capBottom = true,
  capTop = true,
): THREE.BufferGeometry {
  const nRings = rings.length;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let j = 0; j < nRings; j++) {
    const r = rings[j];
    const zc = r.zc ?? 0;
    const xc = r.xc ?? 0;
    const exp = r.sq ? 2 / r.sq : 1;
    const flute = r.flute ?? 0;
    const fFreq = r.fluteFreq ?? 8;
    for (let i = 0; i < radialSegs; i++) {
      const th = (i / radialSegs) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const u = exp === 1 ? c : Math.sign(c) * Math.pow(Math.abs(c), exp);
      const v = exp === 1 ? s : Math.sign(s) * Math.pow(Math.abs(s), exp);
      const wave = flute ? 1 + flute * Math.cos(th * fFreq) : 1;
      const x = xc + u * r.rx * wave;
      const z = zc + v * (v >= 0 ? r.rzF : r.rzB) * wave;
      positions.push(x, r.y, z);
    }
  }

  for (let j = 0; j < nRings - 1; j++) {
    const row0 = j * radialSegs;
    const row1 = (j + 1) * radialSegs;
    for (let i = 0; i < radialSegs; i++) {
      const ni = (i + 1) % radialSegs;
      const a = row0 + i;
      const b = row0 + ni;
      const c = row1 + i;
      const d = row1 + ni;
      // Verified CCW outward normals for +X -> +Z sweep
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  if (capBottom) {
    const r0 = rings[0];
    const center = positions.length / 3;
    positions.push(r0.xc ?? 0, r0.y, (r0.zc ?? 0) + (r0.rzF - r0.rzB) * 0.2);
    for (let i = 0; i < radialSegs; i++) {
      const ni = (i + 1) % radialSegs;
      indices.push(center, i, ni);
    }
  }

  if (capTop) {
    const rn = rings[nRings - 1];
    const center = positions.length / 3;
    positions.push(rn.xc ?? 0, rn.y, (rn.zc ?? 0) + (rn.rzF - rn.rzB) * 0.2);
    const topRow = (nRings - 1) * radialSegs;
    for (let i = 0; i < radialSegs; i++) {
      const ni = (i + 1) % radialSegs;
      indices.push(center, topRow + ni, topRow + i);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Merge several geometries safely (normalizes index/attributes first). */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = parts.map((src) => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    // Keep only position and normal so mergeGeometries never mismatches UV attributes
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    return g;
  });
  const out = mergeGeometries(clean, false);
  for (const g of clean) g.dispose();
  if (!out) throw new Error('mergeGeometries failed in pedmodel');
  return out;
}

// ------------------------------------------------------------------------------------------------
// Anatomical Body Parts
// ------------------------------------------------------------------------------------------------

/** Pelvis / hip block (mounted at pelvis origin y = 0.94). */
export function hipsGeo(slim = false): THREE.BufferGeometry {
  return cachedGeo(slim ? 'hipsSlim' : 'hips', () => {
    const w = slim ? 0.94 : 1.0;
    return loft(
      [
        { y: -0.085, rx: 0.125 * w, rzF: 0.085, rzB: 0.095, sq: 2.1 },
        { y: -0.04, rx: 0.168 * w, rzF: 0.105, rzB: 0.128, sq: 2.2 },
        { y: 0.02, rx: 0.172 * w, rzF: 0.108, rzB: 0.132, sq: 2.25 },
        { y: 0.075, rx: 0.156 * w, rzF: 0.102, rzB: 0.114, sq: 2.2 },
      ],
      12,
    );
  });
}

/** Waistband / belt around top of pelvis. */
export function beltGeo(): THREE.BufferGeometry {
  return cachedGeo('belt', () =>
    loft(
      [
        { y: 0.036, rx: 0.168, rzF: 0.114, rzB: 0.125, sq: 2.25 },
        { y: 0.08, rx: 0.166, rzF: 0.113, rzB: 0.123, sq: 2.25 },
      ],
      12,
    ),
  );
}

export function buckleGeo(): THREE.BufferGeometry {
  return cachedGeo('buckle', () => new THREE.BoxGeometry(0.052, 0.044, 0.018).translate(0, 0.058, 0.116));
}

export type TorsoStyle = 'jacket' | 'coat' | 'puffer' | 'hoodie' | 'tee' | 'dress';

/**
 * Sculpted torso mounted on `torso` group (y = 0.05 above pelvis).
 * Spans y = -0.02 (waist overlap) through chest & deltoid line (y = 0.44)
 * up the trapezius into the neck base (y = 0.53).
 */
export function torsoGeo(style: TorsoStyle): THREE.BufferGeometry {
  return cachedGeo(`torso_${style}`, () => {
    if (style === 'puffer') {
      // Quilted horizontal baffles for unmistakable Chicago winter puffer silhouette
      return loft(
        [
          { y: -0.03, rx: 0.178, rzF: 0.128, rzB: 0.132, sq: 2.3 },
          { y: 0.03, rx: 0.198, rzF: 0.145, rzB: 0.145, sq: 2.3 },
          { y: 0.09, rx: 0.184, rzF: 0.132, rzB: 0.136, sq: 2.3 },
          { y: 0.16, rx: 0.208, rzF: 0.152, rzB: 0.148, sq: 2.3 },
          { y: 0.23, rx: 0.194, rzF: 0.14, rzB: 0.14, sq: 2.3 },
          { y: 0.31, rx: 0.222, rzF: 0.155, rzB: 0.148, sq: 2.35 },
          { y: 0.38, rx: 0.214, rzF: 0.144, rzB: 0.138, sq: 2.35 },
          { y: 0.45, rx: 0.226, rzF: 0.135, rzB: 0.128, sq: 2.4 },
          { y: 0.5, rx: 0.155, rzF: 0.102, rzB: 0.098, sq: 2.2 },
          { y: 0.535, rx: 0.088, rzF: 0.082, rzB: 0.082, sq: 2.0 },
        ],
        14,
      );
    }
    if (style === 'coat' || style === 'jacket') {
      const bulk = style === 'coat' ? 1.05 : 1.0;
      return loft(
        [
          { y: -0.04, rx: 0.175 * bulk, rzF: 0.118 * bulk, rzB: 0.126 * bulk, sq: 2.25 },
          { y: 0.08, rx: 0.168 * bulk, rzF: 0.114 * bulk, rzB: 0.12 * bulk, sq: 2.25 },
          { y: 0.22, rx: 0.186 * bulk, rzF: 0.128 * bulk, rzB: 0.126 * bulk, sq: 2.3 },
          { y: 0.35, rx: 0.208 * bulk, rzF: 0.136 * bulk, rzB: 0.126 * bulk, sq: 2.35 },
          { y: 0.44, rx: 0.218 * bulk, rzF: 0.118 * bulk, rzB: 0.114 * bulk, sq: 2.4 },
          { y: 0.495, rx: 0.148 * bulk, rzF: 0.092, rzB: 0.092, sq: 2.1 },
          { y: 0.535, rx: 0.072, rzF: 0.068, rzB: 0.068, sq: 2.0 },
        ],
        14,
      );
    }
    if (style === 'hoodie') {
      return loft(
        [
          { y: -0.04, rx: 0.166, rzF: 0.116, rzB: 0.122, sq: 2.2 },
          { y: 0.02, rx: 0.184, rzF: 0.128, rzB: 0.13, sq: 2.2 },
          { y: 0.18, rx: 0.19, rzF: 0.132, rzB: 0.132, sq: 2.25 },
          { y: 0.35, rx: 0.206, rzF: 0.134, rzB: 0.128, sq: 2.3 },
          { y: 0.44, rx: 0.212, rzF: 0.115, rzB: 0.114, sq: 2.35 },
          { y: 0.495, rx: 0.142, rzF: 0.09, rzB: 0.092, sq: 2.1 },
          { y: 0.535, rx: 0.074, rzF: 0.07, rzB: 0.072, sq: 2.0 },
        ],
        14,
      );
    }
    if (style === 'dress') {
      // Slightly more waisted upper torso silhouette
      return loft(
        [
          { y: -0.02, rx: 0.148, rzF: 0.1, rzB: 0.106, sq: 2.1 },
          { y: 0.1, rx: 0.134, rzF: 0.092, rzB: 0.096, sq: 2.1 },
          { y: 0.24, rx: 0.162, rzF: 0.116, rzB: 0.104, sq: 2.15 },
          { y: 0.36, rx: 0.182, rzF: 0.118, rzB: 0.106, sq: 2.2 },
          { y: 0.44, rx: 0.192, rzF: 0.098, rzB: 0.098, sq: 2.25 },
          { y: 0.495, rx: 0.128, rzF: 0.078, rzB: 0.08, sq: 2.05 },
          { y: 0.535, rx: 0.062, rzF: 0.06, rzB: 0.062, sq: 2.0 },
        ],
        14,
      );
    }
    // 'tee' — clean anatomical torso
    return loft(
      [
        { y: -0.03, rx: 0.158, rzF: 0.106, rzB: 0.112, sq: 2.15 },
        { y: 0.1, rx: 0.152, rzF: 0.102, rzB: 0.106, sq: 2.15 },
        { y: 0.24, rx: 0.175, rzF: 0.12, rzB: 0.112, sq: 2.2 },
        { y: 0.36, rx: 0.196, rzF: 0.126, rzB: 0.114, sq: 2.25 },
        { y: 0.44, rx: 0.205, rzF: 0.106, rzB: 0.104, sq: 2.3 },
        { y: 0.495, rx: 0.135, rzF: 0.082, rzB: 0.084, sq: 2.05 },
        { y: 0.535, rx: 0.066, rzF: 0.064, rzB: 0.064, sq: 2.0 },
      ],
      14,
    );
  });
}

/** Contrasting inner shirt / sweater panel visible at the open front of a jacket or coat. */
export function innerShirtGeo(): THREE.BufferGeometry {
  return cachedGeo('innerShirt', () => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.056, 0.515);
    sh.lineTo(0.056, 0.515);
    sh.lineTo(0.044, 0.24);
    sh.lineTo(0.032, -0.02);
    sh.lineTo(-0.032, -0.02);
    sh.lineTo(-0.044, 0.24);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.045, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 });
    g.translate(0, 0, 0.095);
    g.computeVertexNormals();
    return g;
  });
}

/** Folded jacket/coat collar & lapels framing the inner shirt. */
export function collarLapelGeo(): THREE.BufferGeometry {
  return cachedGeo('collarLapel', () => {
    const parts: THREE.BufferGeometry[] = [];
    // Back/side collar ring around neck base
    parts.push(
      loft(
        [
          { y: 0.495, rx: 0.095, rzF: 0.082, rzB: 0.096, sq: 2.0 },
          { y: 0.555, rx: 0.086, rzF: 0.072, rzB: 0.088, sq: 2.0 },
        ],
        12,
      ),
    );
    // Left and right folded lapels
    for (const s of [-1, 1]) {
      const lap = new THREE.Shape();
      lap.moveTo(0, 0);
      lap.lineTo(s * 0.052, -0.02);
      lap.lineTo(s * 0.062, -0.11);
      lap.lineTo(s * 0.014, -0.21);
      lap.lineTo(-s * 0.008, -0.17);
      lap.closePath();
      const lg = new THREE.ExtrudeGeometry(lap, { depth: 0.018, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
      lg.rotateY(-s * 0.22);
      lg.translate(s * 0.045, 0.515, 0.125);
      parts.push(lg);
    }
    return merge(parts);
  });
}

/** High stand-up collar for puffer jackets. */
export function pufferCollarGeo(): THREE.BufferGeometry {
  return cachedGeo('pufferCollar', () =>
    loft(
      [
        { y: 0.485, rx: 0.105, rzF: 0.098, rzB: 0.102, sq: 2.0 },
        { y: 0.545, rx: 0.108, rzF: 0.102, rzB: 0.105, sq: 2.0 },
        { y: 0.59, rx: 0.092, rzF: 0.086, rzB: 0.092, sq: 2.0 },
      ],
      12,
    ),
  );
}

/** Hoodie resting hood on upper back + kangaroo front pocket. */
export function hoodieExtrasGeo(): THREE.BufferGeometry {
  return cachedGeo('hoodieExtras', () => {
    const hood = loft(
      [
        { y: 0.40, rx: 0.11, rzF: 0.03, rzB: 0.095, zc: -0.075, sq: 2.1 },
        { y: 0.47, rx: 0.132, rzF: 0.045, rzB: 0.11, zc: -0.068, sq: 2.1 },
        { y: 0.54, rx: 0.105, rzF: 0.085, rzB: 0.098, zc: -0.02, sq: 2.0 },
      ],
      10,
    );
    const pkt = new THREE.Shape();
    pkt.moveTo(-0.115, 0.015);
    pkt.lineTo(0.115, 0.015);
    pkt.lineTo(0.085, 0.145);
    pkt.lineTo(-0.085, 0.145);
    pkt.closePath();
    const pg = new THREE.ExtrudeGeometry(pkt, { depth: 0.022, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 });
    pg.translate(0, 0, 0.112);
    return merge([hood, pg]);
  });
}

/**
 * Open-front sculpted overcoat lower hem (mounted on pelvis).
 * Built as a C-shaped wrap with a realistic front center vent so walking legs stride naturally
 * instead of poking through a rigid hollow lampshade cylinder.
 */
export function coatSkirtGeo(): THREE.BufferGeometry {
  return cachedGeo('coatSkirt', () => {
    const segs = 14;
    const yVals = [0.05, -0.14, -0.34, -0.52];
    const rxVals = [0.186, 0.212, 0.238, 0.258];
    const rzVals = [0.136, 0.162, 0.186, 0.206];
    const thick = 0.018;
    // Sweep around the back and sides, leaving a front vent opening around +Z (theta = PI/2)
    const startAng = Math.PI * 0.62;
    const endAng = Math.PI * 2.38;
    const positions: number[] = [];
    const indices: number[] = [];
    const cols = segs + 1;

    // Outer shell (layer 0) and inner shell (layer 1)
    for (let layer = 0; layer < 2; layer++) {
      const dr = layer === 0 ? 0 : -thick;
      for (let j = 0; j < yVals.length; j++) {
        for (let i = 0; i < cols; i++) {
          const t = i / segs;
          const th = startAng + t * (endAng - startAng);
          const x = Math.cos(th) * (rxVals[j] + dr);
          const z = Math.sin(th) * (rzVals[j] + dr);
          positions.push(x, yVals[j], z);
        }
      }
    }

    const perLayer = yVals.length * cols;
    for (let j = 0; j < yVals.length - 1; j++) {
      for (let i = 0; i < segs; i++) {
        // Outer faces (y goes downward, so swap winding relative to upward loft)
        const a = j * cols + i;
        const b = a + 1;
        const c = (j + 1) * cols + i;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
        // Inner faces (reversed winding)
        const ia = perLayer + a;
        const ib = perLayer + b;
        const ic = perLayer + c;
        const id = perLayer + d;
        indices.push(ia, ic, ib, ib, ic, id);
      }
    }
    // Stitch front left/right vertical vent edges and bottom hem
    for (let j = 0; j < yVals.length - 1; j++) {
      // Edge i = 0
      const o0 = j * cols, o1 = (j + 1) * cols;
      const n0 = perLayer + o0, n1 = perLayer + o1;
      indices.push(o0, o1, n0, n0, o1, n1);
      // Edge i = segs
      const e0 = j * cols + segs, e1 = (j + 1) * cols + segs;
      const m0 = perLayer + e0, m1 = perLayer + e1;
      indices.push(e0, m0, e1, m0, m1, e1);
    }
    const bot = (yVals.length - 1) * cols;
    for (let i = 0; i < segs; i++) {
      const o0 = bot + i, o1 = bot + i + 1;
      const n0 = perLayer + o0, n1 = perLayer + o1;
      indices.push(o0, o1, n0, n0, o1, n1);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  });
}

/** Sculpted pleated A-line skirt (mounted on pelvis) with gentle fabric flutes. */
export function skirtGeo(): THREE.BufferGeometry {
  return cachedGeo('skirt', () =>
    loft(
      [
        { y: -0.42, rx: 0.255, rzF: 0.225, rzB: 0.235, flute: 0.045, fluteFreq: 10 },
        { y: -0.26, rx: 0.225, rzF: 0.19, rzB: 0.205, flute: 0.03, fluteFreq: 10 },
        { y: -0.1, rx: 0.188, rzF: 0.145, rzB: 0.165, flute: 0.012, fluteFreq: 10 },
        { y: 0.06, rx: 0.156, rzF: 0.105, rzB: 0.118, sq: 2.15 },
      ],
      20,
      true,
      true,
    ),
  );
}

// ------------------------------------------------------------------------------------------------
// Legs & Footwear (the closest parts to the rat's camera!)
// ------------------------------------------------------------------------------------------------

/** Sculpted thigh from hip joint (y = 0) to knee joint (y = -0.44). */
export function thighGeo(fitted: boolean): THREE.BufferGeometry {
  return cachedGeo(fitted ? 'thighFitted' : 'thighPants', () => {
    const k = fitted ? 0.92 : 1.05;
    return loft(
      [
        { y: -0.455, rx: 0.058 * k, rzF: 0.062 * k, rzB: 0.058 * k },
        { y: -0.36, rx: 0.064 * k, rzF: 0.068 * k, rzB: 0.065 * k },
        { y: -0.22, rx: 0.075 * k, rzF: 0.08 * k, rzB: 0.078 * k },
        { y: -0.07, rx: 0.086 * k, rzF: 0.088 * k, rzB: 0.092 * k },
        { y: 0.025, rx: 0.082 * k, rzF: 0.084 * k, rzB: 0.086 * k },
        { y: 0.065, rx: 0.056 * k, rzF: 0.058 * k, rzB: 0.058 * k },
      ],
      10,
    );
  });
}

/** Upper shorts fabric segment (y = 0.06 down to -0.30 with crisp cuff rim). */
export function shortsUpperGeo(): THREE.BufferGeometry {
  return cachedGeo('shortsUpper', () =>
    loft(
      [
        { y: -0.305, rx: 0.074, rzF: 0.076, rzB: 0.076 },
        { y: -0.29, rx: 0.078, rzF: 0.08, rzB: 0.08 },
        { y: -0.14, rx: 0.086, rzF: 0.088, rzB: 0.09 },
        { y: 0.02, rx: 0.09, rzF: 0.092, rzB: 0.094 },
        { y: 0.06, rx: 0.06, rzF: 0.06, rzB: 0.06 },
      ],
      10,
    ),
  );
}

/** Bare lower thigh / knee cap below shorts (y = -0.27 down to -0.45). */
export function shortsKneeGeo(): THREE.BufferGeometry {
  return cachedGeo('shortsKnee', () =>
    loft(
      [
        { y: -0.455, rx: 0.052, rzF: 0.058, rzB: 0.052 },
        { y: -0.37, rx: 0.058, rzF: 0.062, rzB: 0.058 },
        { y: -0.27, rx: 0.066, rzF: 0.07, rzB: 0.068 },
      ],
      10,
    ),
  );
}

/** Trouser lower leg from knee (y = 0) down to cuffed pant hem (y = -0.39). */
export function shinPantsGeo(): THREE.BufferGeometry {
  return cachedGeo('shinPants', () =>
    loft(
      [
        { y: -0.395, rx: 0.055, rzF: 0.06, rzB: 0.058 },
        { y: -0.375, rx: 0.06, rzF: 0.064, rzB: 0.062 }, // subtle cuff flare
        { y: -0.24, rx: 0.064, rzF: 0.066, rzB: 0.072 },
        { y: -0.12, rx: 0.068, rzF: 0.068, rzB: 0.076 }, // calf drape
        { y: 0.0, rx: 0.064, rzF: 0.068, rzB: 0.062 },
        { y: 0.045, rx: 0.05, rzF: 0.052, rzB: 0.048 },
      ],
      10,
    ),
  );
}

/** Anatomically sculpted bare lower leg with knee, calf curve, and slim ankle (y = 0 to -0.43). */
export function shinBareGeo(): THREE.BufferGeometry {
  return cachedGeo('shinBare', () =>
    loft(
      [
        { y: -0.435, rx: 0.036, rzF: 0.042, rzB: 0.04 }, // ankle
        { y: -0.35, rx: 0.038, rzF: 0.042, rzB: 0.044 },
        { y: -0.24, rx: 0.05, rzF: 0.048, rzB: 0.062 },
        { y: -0.14, rx: 0.058, rzF: 0.052, rzB: 0.07 }, // gastrocnemius calf bulge
        { y: -0.05, rx: 0.054, rzF: 0.056, rzB: 0.058 },
        { y: 0.01, rx: 0.053, rzF: 0.058, rzB: 0.05 }, // knee cap
        { y: 0.045, rx: 0.044, rzF: 0.046, rzB: 0.042 },
      ],
      10,
    ),
  );
}

/** Ankle/crew sock connecting pant cuff or bare calf cleanly into the shoe (y = -0.33 to -0.44). */
export function sockGeo(tall: boolean): THREE.BufferGeometry {
  return cachedGeo(tall ? 'sockTall' : 'sockLow', () =>
    loft(
      [
        { y: -0.44, rx: 0.04, rzF: 0.046, rzB: 0.044 },
        { y: tall ? -0.31 : -0.38, rx: 0.043, rzF: 0.048, rzB: 0.048 },
      ],
      10,
    ),
  );
}

export type ShoeStyle = 'sneaker' | 'boot' | 'loafer';

/** Rounded foot planform shape for sculpted soles and uppers (X = width, Y -> Z length). */
function footShape(width: number, heelZ: number, toeZ: number): THREE.Shape {
  const w = width * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-w * 0.82, heelZ);
  s.quadraticCurveTo(-w * 0.92, heelZ + 0.06, -w * 0.88, 0.02);
  s.quadraticCurveTo(-w * 1.02, toeZ * 0.6, -w * 0.82, toeZ * 0.88);
  s.quadraticCurveTo(0, toeZ * 1.06, w * 0.82, toeZ * 0.88);
  s.quadraticCurveTo(w * 1.02, toeZ * 0.6, w * 0.88, 0.02);
  s.quadraticCurveTo(w * 0.92, heelZ + 0.06, w * 0.82, heelZ);
  s.quadraticCurveTo(0, heelZ - 0.025, -w * 0.82, heelZ);
  return s;
}

/**
 * Sculpted footwear: returns { upper, sole } aligned to foot joint at y = 0 (ankle)
 * with flat sole resting cleanly at y = -0.07 (exact ground plane y = 0).
 */
export function shoeGeos(style: ShoeStyle): { upper: THREE.BufferGeometry; sole: THREE.BufferGeometry } {
  const sole = cachedGeo(`shoeSole_${style}`, () => {
    const sh = footShape(style === 'loafer' ? 0.1 : 0.114, -0.072, style === 'loafer' ? 0.175 : 0.185);
    const thick = style === 'loafer' ? 0.018 : 0.026;
    const base = new THREE.ExtrudeGeometry(sh, {
      depth: thick,
      bevelEnabled: true,
      bevelSize: 0.004,
      bevelThickness: 0.004,
      bevelSegments: 1,
      curveSegments: 4,
    });
    // Shape sits in XY (Y = length forward); rotateX(-PI/2) maps +Y -> -Z, so rotateX(+PI/2) maps +Y -> +Z!
    base.rotateX(Math.PI / 2);
    // After rotateX(+PI/2), extrude depth goes along -Y, so top is at y = 0, bottom at y = -thick
    base.translate(0, -0.07 + thick + 0.004, 0);
    base.computeVertexNormals();

    if (style === 'boot' || style === 'loafer') {
      const heelH = style === 'boot' ? 0.016 : 0.012;
      const heel = new THREE.BoxGeometry(0.082, heelH, 0.068).translate(0, -0.07 + heelH * 0.5, -0.042);
      return merge([base, heel]);
    }
    return base;
  });

  const upper = cachedGeo(`shoeUpper_${style}`, () => {
    const parts: THREE.BufferGeometry[] = [];
    // Sculpted toe box + vamp (lofted along Y from sole top up to ankle collar)
    const toeZ = style === 'loafer' ? 0.168 : 0.174;
    const soleTop = style === 'loafer' ? -0.05 : -0.042;
    const collarY = style === 'boot' ? 0.095 : style === 'loafer' ? 0.005 : 0.022;

    const vamp = loft(
      [
        { y: soleTop, rx: style === 'loafer' ? 0.048 : 0.054, rzF: toeZ, rzB: 0.072, sq: 2.2 },
        { y: soleTop + 0.024, rx: style === 'loafer' ? 0.046 : 0.052, rzF: toeZ * 0.9, rzB: 0.068, sq: 2.1 },
        { y: soleTop + 0.046, rx: 0.046, rzF: 0.095, rzB: 0.062, sq: 2.0 },
        { y: collarY, rx: style === 'boot' ? 0.054 : 0.046, rzF: style === 'boot' ? 0.062 : 0.058, rzB: 0.056, sq: 2.0 },
      ],
      12,
    );
    parts.push(vamp);

    if (style === 'sneaker') {
      // Subtle sneaker tongue + padded ankle collar lip
      const tongue = new THREE.BoxGeometry(0.056, 0.036, 0.052);
      tongue.rotateX(0.45);
      tongue.translate(0, 0.015, 0.048);
      parts.push(tongue);
    }
    return merge(parts);
  });

  return { upper, sole };
}

// ------------------------------------------------------------------------------------------------
// Arms & Sculpted Hands
// ------------------------------------------------------------------------------------------------

/** Full-sleeve upper arm from shoulder (y = 0) to elbow (y = -0.30). */
export function upperArmGeo(bulky: boolean): THREE.BufferGeometry {
  return cachedGeo(bulky ? 'uArmBulk' : 'uArm', () => {
    const k = bulky ? 1.12 : 1.0;
    return loft(
      [
        { y: -0.31, rx: 0.043 * k, rzF: 0.045 * k, rzB: 0.045 * k },
        { y: -0.18, rx: 0.05 * k, rzF: 0.052 * k, rzB: 0.052 * k },
        { y: -0.05, rx: 0.056 * k, rzF: 0.058 * k, rzB: 0.058 * k },
        { y: 0.008, rx: 0.052 * k, rzF: 0.054 * k, rzB: 0.054 * k },
        { y: 0.036, rx: 0.03 * k, rzF: 0.032 * k, rzB: 0.032 * k },
      ],
      10,
    );
  });
}

/** Short-sleeve upper portion (y = 0.035 down to -0.16 with sleeve hem). */
export function shortSleeveGeo(): THREE.BufferGeometry {
  return cachedGeo('shortSleeve', () =>
    loft(
      [
        { y: -0.165, rx: 0.055, rzF: 0.057, rzB: 0.057 },
        { y: -0.15, rx: 0.058, rzF: 0.06, rzB: 0.06 },
        { y: -0.04, rx: 0.058, rzF: 0.06, rzB: 0.06 },
        { y: 0.008, rx: 0.052, rzF: 0.054, rzB: 0.054 },
        { y: 0.034, rx: 0.028, rzF: 0.03, rzB: 0.03 },
      ],
      10,
    ),
  );
}

/** Bare lower half of upper arm below short sleeve (y = -0.14 to -0.31). */
export function bareUpperArmLowerGeo(): THREE.BufferGeometry {
  return cachedGeo('bareUpperArmLower', () =>
    loft(
      [
        { y: -0.31, rx: 0.041, rzF: 0.043, rzB: 0.043 },
        { y: -0.22, rx: 0.046, rzF: 0.049, rzB: 0.049 },
        { y: -0.13, rx: 0.05, rzF: 0.052, rzB: 0.052 },
      ],
      10,
    ),
  );
}

/** Sculpted forearm from elbow (y = 0) tapering to oval wrist (y = -0.26). */
export function foreArmGeo(sleeved: boolean, bulky: boolean): THREE.BufferGeometry {
  const key = sleeved ? (bulky ? 'fArmBulk' : 'fArmSleeve') : 'fArmBare';
  return cachedGeo(key, () => {
    const k = sleeved ? (bulky ? 1.18 : 1.06) : 0.94;
    return loft(
      [
        { y: -0.265, rx: 0.031 * k, rzF: 0.037 * k, rzB: 0.037 * k }, // wrist / cuff
        { y: -0.245, rx: (sleeved ? 0.036 : 0.031) * k, rzF: (sleeved ? 0.041 : 0.036) * k, rzB: (sleeved ? 0.041 : 0.036) * k },
        { y: -0.14, rx: 0.041 * k, rzF: 0.044 * k, rzB: 0.044 * k },
        { y: -0.04, rx: 0.046 * k, rzF: 0.048 * k, rzB: 0.048 * k },
        { y: 0.02, rx: 0.043 * k, rzF: 0.044 * k, rzB: 0.044 * k },
        { y: 0.045, rx: 0.03 * k, rzF: 0.032 * k, rzB: 0.032 * k },
      ],
      10,
    );
  });
}

/**
 * Sculpted hand (palm + gently curled fingers + thumb) mounted at elbow (0, -0.265, 0).
 * Mirrored via `side` (-1 left, +1 right) so thumbs face forward/inward naturally.
 */
export function handGeo(side: -1 | 1): THREE.BufferGeometry {
  return cachedGeo(side < 0 ? 'handL' : 'handR', () => {
    const palm = loft(
      [
        { y: -0.11, rx: 0.013, rzF: 0.022, rzB: 0.018, zc: 0.008 }, // fingertips
        { y: -0.075, rx: 0.017, rzF: 0.034, rzB: 0.028, zc: 0.004, sq: 2.3 }, // knuckles
        { y: -0.032, rx: 0.022, rzF: 0.038, rzB: 0.034, sq: 2.3 }, // palm
        { y: 0.008, rx: 0.025, rzF: 0.031, rzB: 0.03, sq: 2.1 }, // wrist
      ],
      8,
    );
    const thumb = new THREE.CapsuleGeometry(0.012, 0.038, 3, 6);
    thumb.rotateX(0.55);
    thumb.rotateZ(side * 0.28);
    thumb.translate(-side * 0.016, -0.048, 0.036);
    return merge([palm, thumb]);
  });
}

// ------------------------------------------------------------------------------------------------
// Neck, Sculpted Head, Facial Features, Hair & Hats
// ------------------------------------------------------------------------------------------------

export function neckGeo(): THREE.BufferGeometry {
  return cachedGeo('neck', () =>
    loft(
      [
        { y: 0.51, rx: 0.06, rzF: 0.056, rzB: 0.062 },
        { y: 0.565, rx: 0.05, rzF: 0.048, rzB: 0.052, zc: 0.004 },
        { y: 0.625, rx: 0.048, rzF: 0.048, rzB: 0.05, zc: 0.008 },
      ],
      10,
    ),
  );
}

/**
 * Anatomically sculpted human head (mounted on `head` joint at y = 0.60).
 * Chin at y = 0.00, jawline taper, cheekbones, brow, rounded cranium to y = 0.228.
 */
export function headGeo(): THREE.BufferGeometry {
  return cachedGeo('head', () =>
    loft(
      [
        { y: 0.0, rx: 0.034, rzF: 0.088, rzB: 0.01, sq: 2.0 }, // chin
        { y: 0.032, rx: 0.068, rzF: 0.102, rzB: 0.052, sq: 2.1 }, // jaw
        { y: 0.072, rx: 0.086, rzF: 0.108, rzB: 0.088, sq: 2.1 }, // cheeks / mouth
        { y: 0.115, rx: 0.095, rzF: 0.109, rzB: 0.108, sq: 2.05 }, // eyes / brow
        { y: 0.16, rx: 0.096, rzF: 0.104, rzB: 0.116, sq: 2.0 }, // forehead / parietal
        { y: 0.2, rx: 0.078, rzF: 0.082, rzB: 0.095, sq: 2.0 },
        { y: 0.226, rx: 0.038, rzF: 0.04, rzB: 0.048, sq: 2.0 }, // crown
      ],
      14,
    ),
  );
}

/** Sculpted wedge nose (bridge + tip) instead of a clown ball. */
export function noseGeo(): THREE.BufferGeometry {
  return cachedGeo('nose', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.116); // bridge between eyes
    sh.lineTo(0.017, 0.084); // natural nose tip
    sh.lineTo(0.011, 0.077); // underside
    sh.lineTo(-0.004, 0.079);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
    g.translate(0, 0, -0.007);
    g.rotateY(-Math.PI / 2); // shape X -> world +Z
    g.translate(0, 0, 0.103);
    g.computeVertexNormals();
    return g;
  });
}

/** Pair of sculpted outer ears tucked against temples. */
export function earsGeo(): THREE.BufferGeometry {
  return cachedGeo('ears', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const e = new THREE.SphereGeometry(0.026, 7, 6);
      e.scale(0.42, 1.15, 0.72);
      e.rotateY(-s * 0.22);
      e.translate(s * 0.094, 0.104, -0.008);
      parts.push(e);
    }
    return merge(parts);
  });
}

/** Dark eyes + subtle mouth line merged into one geometry. */
export function faceDarkGeo(): THREE.BufferGeometry {
  return cachedGeo('faceDark', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const eye = new THREE.SphereGeometry(0.01, 7, 5);
      eye.scale(1.15, 0.85, 0.55);
      eye.translate(s * 0.036, 0.114, 0.104);
      parts.push(eye);
    }
    // Subtle neutral/friendly mouth line
    const mouth = new THREE.BoxGeometry(0.03, 0.0045, 0.008);
    mouth.translate(0, 0.049, 0.101);
    parts.push(mouth);
    return merge(parts);
  });
}

/** Eyebrows (colored in hair color for lively manga readability). */
export function browsGeo(): THREE.BufferGeometry {
  return cachedGeo('brows', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const b = new THREE.BoxGeometry(0.024, 0.005, 0.008);
      b.rotateZ(-s * 0.07);
      b.rotateY(s * 0.18);
      b.translate(s * 0.037, 0.13, 0.105);
      parts.push(b);
    }
    return merge(parts);
  });
}

/** Sleek glasses / sunglasses frames + lenses. */
export function glassesGeo(): THREE.BufferGeometry {
  return cachedGeo('glasses', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const lens = new THREE.BoxGeometry(0.038, 0.024, 0.008);
      lens.rotateY(s * 0.12);
      lens.translate(s * 0.037, 0.114, 0.114);
      parts.push(lens);
      // Temple arm back to ear
      const arm = new THREE.BoxGeometry(0.006, 0.006, 0.115);
      arm.translate(s * 0.09, 0.116, 0.055);
      parts.push(arm);
    }
    const bridge = new THREE.BoxGeometry(0.024, 0.006, 0.008);
    bridge.translate(0, 0.118, 0.116);
    parts.push(bridge);
    return merge(parts);
  });
}

export type HairStyle = 'short' | 'parted' | 'bob' | 'long' | 'ponytail' | 'bun' | 'curly' | 'buzz' | 'bald';

/**
 * Unified sculpted hairstyles that wrap the anatomically shaped skull cleanly.
 * No disjoint floating sphere clusters!
 */
export function hairGeo(style: HairStyle): THREE.BufferGeometry | null {
  if (style === 'bald') return null;
  return cachedGeo(`hair_${style}`, () => {
    // Base sculpted hair shell covering cranium + nape (leaves face and brows clear!)
    const baseCap = (scale = 1.0, napeLow = 0.075) => {
      const g = new THREE.SphereGeometry(0.11, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i);
        let y = pos.getY(i);
        let z = pos.getZ(i);
        // Stretch to match head proportions + wrap further down the back (occiput/nape)
        x *= 0.96 * scale;
        y *= 1.08 * scale;
        z *= (z < 0 ? 1.15 : 0.98) * scale;
        if (z < 0 && y < 0.02) {
          // Taper hair down behind the ears & nape
          const backFactor = Math.min(1, -z / 0.09);
          y -= backFactor * (0.12 - napeLow);
        }
        // Clear forehead hairline arch so eyes and eyebrows stay readable
        if (z > 0.025 && y < 0.055) {
          y += 0.036 * Math.min(1, z / 0.095);
        }
        pos.setXYZ(i, x, y + 0.132, z - 0.008);
      }
      g.computeVertexNormals();
      return g;
    };

    if (style === 'buzz') {
      return baseCap(0.96, 0.095);
    }

    if (style === 'short') {
      return baseCap(1.04, 0.064);
    }

    if (style === 'parted') {
      const cap = baseCap(1.06, 0.062);
      const sweep = loft(
        [
          { y: 0.165, rx: 0.076, rzF: 0.036, rzB: 0.022, xc: 0.02, zc: 0.064 },
          { y: 0.2, rx: 0.092, rzF: 0.044, rzB: 0.036, xc: 0.014, zc: 0.052 },
          { y: 0.232, rx: 0.064, rzF: 0.036, rzB: 0.032, xc: 0.004, zc: 0.028 },
        ],
        10,
      );
      return merge([cap, sweep]);
    }

    if (style === 'bob') {
      const cap = baseCap(1.06, 0.04);
      // Chin-length sculpted shell framing sides and back without covering the face
      const drape = loft(
        [
          { y: 0.015, rx: 0.106, rzF: 0.016, rzB: 0.108, zc: -0.038, sq: 2.1 },
          { y: 0.07, rx: 0.116, rzF: 0.024, rzB: 0.118, zc: -0.036, sq: 2.1 },
          { y: 0.135, rx: 0.114, rzF: 0.022, rzB: 0.114, zc: -0.03, sq: 2.0 },
        ],
        12,
      );
      return merge([cap, drape]);
    }

    if (style === 'long') {
      const cap = baseCap(1.06, 0.04);
      // Flowing back hair sheet curving naturally down behind shoulders with soft tapered tips
      const back = loft(
        [
          { y: -0.14, rx: 0.092, rzF: 0.016, rzB: 0.028, zc: -0.092, sq: 2.1 },
          { y: -0.05, rx: 0.118, rzF: 0.024, rzB: 0.044, zc: -0.09, sq: 2.15 },
          { y: 0.045, rx: 0.118, rzF: 0.028, rzB: 0.054, zc: -0.08, sq: 2.1 },
          { y: 0.13, rx: 0.11, rzF: 0.028, rzB: 0.058, zc: -0.064, sq: 2.0 },
        ],
        12,
      );
      // Two face-framing side locks
      const sideL = loft(
        [
          { y: -0.03, rx: 0.022, rzF: 0.026, rzB: 0.028, xc: -0.098, zc: 0.008 },
          { y: 0.06, rx: 0.028, rzF: 0.036, rzB: 0.036, xc: -0.1, zc: -0.002 },
          { y: 0.14, rx: 0.026, rzF: 0.036, rzB: 0.036, xc: -0.092, zc: -0.005 },
        ],
        8,
      );
      const sideR = loft(
        [
          { y: -0.03, rx: 0.022, rzF: 0.026, rzB: 0.028, xc: 0.098, zc: 0.008 },
          { y: 0.06, rx: 0.028, rzF: 0.036, rzB: 0.036, xc: 0.1, zc: -0.002 },
          { y: 0.14, rx: 0.026, rzF: 0.036, rzB: 0.036, xc: 0.092, zc: -0.005 },
        ],
        8,
      );
      return merge([cap, back, sideL, sideR]);
    }

    if (style === 'ponytail') {
      const cap = baseCap(1.03, 0.065);
      const tail = loft(
        [
          { y: -0.05, rx: 0.022, rzF: 0.022, rzB: 0.024, zc: -0.178 },
          { y: 0.03, rx: 0.042, rzF: 0.042, rzB: 0.046, zc: -0.172 },
          { y: 0.11, rx: 0.044, rzF: 0.042, rzB: 0.046, zc: -0.154 },
          { y: 0.165, rx: 0.026, rzF: 0.026, rzB: 0.028, zc: -0.122 },
        ],
        10,
      );
      return merge([cap, tail]);
    }

    if (style === 'bun') {
      const cap = baseCap(1.03, 0.068);
      const bun = new THREE.SphereGeometry(0.056, 10, 8);
      bun.scale(1.06, 0.88, 1.0);
      bun.translate(0, 0.236, -0.058);
      return merge([cap, bun]);
    }

    // 'curly' — single organic undulating crown volume (clean manga outline!)
    const dome = new THREE.SphereGeometry(0.132, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.68);
    const pos = dome.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const a = Math.atan2(z, x);
      const bump = 1 + 0.065 * Math.sin(a * 7 + y * 28) * Math.cos(y * 22);
      x *= 1.02 * bump;
      y *= 1.08 * bump;
      z *= (z < 0 ? 1.12 : 0.96) * bump;
      pos.setXYZ(i, x, y + 0.145, z - 0.012);
    }
    dome.computeVertexNormals();
    return dome;
  });
}

export type HatStyle = 'none' | 'beanie' | 'cap';

/** Sculpted knit beanie with folded ribbed cuff (and optional pom). */
export function beanieGeo(pom: boolean): THREE.BufferGeometry {
  return cachedGeo(pom ? 'beaniePom' : 'beanie', () => {
    const crown = loft(
      [
        { y: 0.148, rx: 0.106, rzF: 0.112, rzB: 0.124, zc: -0.006 },
        { y: 0.195, rx: 0.104, rzF: 0.108, rzB: 0.122, zc: -0.008 },
        { y: 0.242, rx: 0.074, rzF: 0.078, rzB: 0.088, zc: -0.012 },
        { y: 0.268, rx: 0.028, rzF: 0.03, rzB: 0.034, zc: -0.014 },
      ],
      14,
    );
    // Thick folded cuff wrapping forehead and upper ears
    const cuff = loft(
      [
        { y: 0.13, rx: 0.113, rzF: 0.119, rzB: 0.132, zc: -0.005 },
        { y: 0.152, rx: 0.116, rzF: 0.122, rzB: 0.135, zc: -0.005 },
        { y: 0.175, rx: 0.111, rzF: 0.117, rzB: 0.129, zc: -0.006 },
      ],
      14,
    );
    if (!pom) return merge([crown, cuff]);
    const p = new THREE.SphereGeometry(0.036, 9, 7).translate(0, 0.285, -0.015);
    return merge([crown, cuff, p]);
  });
}

/** Structured baseball cap with naturally curved arched visor. */
export function capGeo(): THREE.BufferGeometry {
  return cachedGeo('cap', () => {
    const crown = loft(
      [
        { y: 0.145, rx: 0.106, rzF: 0.115, rzB: 0.125, zc: -0.005 },
        { y: 0.19, rx: 0.102, rzF: 0.108, rzB: 0.118, zc: -0.006 },
        { y: 0.232, rx: 0.068, rzF: 0.072, rzB: 0.08, zc: -0.008 },
        { y: 0.248, rx: 0.022, rzF: 0.024, rzB: 0.026, zc: -0.008 },
      ],
      14,
    );
    // Curved baseball visor: subdivided watertight solid bent into a rounded D-shape with natural side arch
    const brim = new THREE.BoxGeometry(0.205, 0.011, 0.115, 12, 1, 5);
    const pos = brim.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const along = (z + 0.0575) / 0.115; // 0 at forehead .. 1 at visor tip
      const nx = x / 0.1025; // -1 .. +1
      const zRound = along * (1 - 0.38 * nx * nx);
      const xTaper = x * (1 - 0.15 * along * along);
      const arch = -0.025 * nx * nx - 0.018 * along;
      pos.setXYZ(i, xTaper, y + 0.155 + arch, 0.082 + zRound * 0.115);
    }
    brim.computeVertexNormals();
    const btn = new THREE.SphereGeometry(0.012, 6, 5).translate(0, 0.25, -0.008);
    return merge([crown, brim, btn]);
  });
}

// ------------------------------------------------------------------------------------------------
// Grounded Accessories (real straps, pockets, scarves, coffee cups)
// ------------------------------------------------------------------------------------------------

/** Rounded backpack with front zip pocket and twin curved shoulder straps hugging torso. */
export function backpackGeo(): THREE.BufferGeometry {
  return cachedGeo('backpack', () => {
    const body = loft(
      [
        { y: 0.13, rx: 0.132, rzF: 0.055, rzB: 0.075, zc: -0.185, sq: 2.6 },
        { y: 0.28, rx: 0.138, rzF: 0.058, rzB: 0.082, zc: -0.19, sq: 2.6 },
        { y: 0.42, rx: 0.125, rzF: 0.052, rzB: 0.072, zc: -0.18, sq: 2.4 },
        { y: 0.475, rx: 0.085, rzF: 0.036, rzB: 0.048, zc: -0.165, sq: 2.2 },
      ],
      10,
    );
    const pocket = loft(
      [
        { y: 0.15, rx: 0.1, rzF: 0.02, rzB: 0.042, zc: -0.255, sq: 2.5 },
        { y: 0.27, rx: 0.098, rzF: 0.02, rzB: 0.04, zc: -0.258, sq: 2.5 },
        { y: 0.305, rx: 0.08, rzF: 0.016, rzB: 0.028, zc: -0.248, sq: 2.3 },
      ],
      8,
    );
    const parts: THREE.BufferGeometry[] = [body, pocket];
    // Curved shoulder straps over shoulders and down chest
    for (const s of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.115, 0.16, -0.135),
        new THREE.Vector3(s * 0.155, 0.22, 0.118),
        new THREE.Vector3(s * 0.145, 0.36, 0.138),
        new THREE.Vector3(s * 0.13, 0.475, 0.065),
        new THREE.Vector3(s * 0.105, 0.465, -0.125),
      ]);
      parts.push(new THREE.TubeGeometry(curve, 14, 0.016, 5, false));
    }
    return merge(parts);
  });
}

/** Crossbody / messenger bag hanging at right hip with diagonal strap across chest & back. */
export function crossbodyGeo(): THREE.BufferGeometry {
  return cachedGeo('crossbody', () => {
    const bag = loft(
      [
        { y: -0.11, rx: 0.045, rzF: 0.125, rzB: 0.125, xc: 0.215, zc: -0.01, sq: 2.6 },
        { y: 0.06, rx: 0.048, rzF: 0.132, rzB: 0.132, xc: 0.21, zc: -0.01, sq: 2.6 },
        { y: 0.1, rx: 0.042, rzF: 0.128, rzB: 0.128, xc: 0.205, zc: -0.01, sq: 2.4 },
      ],
      10,
    );
    const strap = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0.205, 0.08, 0.095),
        new THREE.Vector3(0.06, 0.27, 0.142),
        new THREE.Vector3(-0.11, 0.485, 0.055),
        new THREE.Vector3(-0.115, 0.48, -0.08),
        new THREE.Vector3(0.06, 0.26, -0.14),
        new THREE.Vector3(0.205, 0.08, -0.105),
      ],
      true,
    );
    return merge([bag, new THREE.TubeGeometry(strap, 20, 0.013, 5, true)]);
  });
}

/** Shoulder tote bag with curved handles over the right shoulder (zero floating box!). */
export function toteBagGeo(): THREE.BufferGeometry {
  return cachedGeo('toteBag', () => {
    const body = loft(
      [
        { y: -0.16, rx: 0.042, rzF: 0.11, rzB: 0.11, xc: 0.23, sq: 2.6 },
        { y: 0.08, rx: 0.05, rzF: 0.138, rzB: 0.138, xc: 0.228, sq: 2.6 },
        { y: 0.11, rx: 0.044, rzF: 0.136, rzB: 0.136, xc: 0.222, sq: 2.5 },
      ],
      10,
    );
    const parts: THREE.BufferGeometry[] = [body];
    for (const dz of [-0.075, 0.075]) {
      const handle = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.22, 0.095, dz),
        new THREE.Vector3(0.215, 0.3, dz * 0.72),
        new THREE.Vector3(0.165, 0.475, dz * 0.35),
      ]);
      parts.push(new THREE.TubeGeometry(handle, 10, 0.01, 5, false));
    }
    return merge(parts);
  });
}

/** Cozy wrapped winter scarf around neck with draped chest tail. */
export function scarfGeo(): THREE.BufferGeometry {
  return cachedGeo('scarf', () => {
    const ring = loft(
      [
        { y: 0.475, rx: 0.104, rzF: 0.102, rzB: 0.106, sq: 2.1 },
        { y: 0.535, rx: 0.11, rzF: 0.11, rzB: 0.11, sq: 2.1 },
        { y: 0.58, rx: 0.094, rzF: 0.092, rzB: 0.096, sq: 2.0 },
      ],
      12,
    );
    const tail = loft(
      [
        { y: 0.23, rx: 0.042, rzF: 0.016, rzB: 0.014, xc: 0.045, zc: 0.146, sq: 2.4 },
        { y: 0.36, rx: 0.046, rzF: 0.018, rzB: 0.016, xc: 0.048, zc: 0.148, sq: 2.4 },
        { y: 0.49, rx: 0.044, rzF: 0.02, rzB: 0.018, xc: 0.042, zc: 0.115, sq: 2.3 },
      ],
      8,
    );
    return merge([ring, tail]);
  });
}

/** Paper coffee cup + lid held upright in a pedestrian's hand. */
export function coffeeCupGeos(): { cup: THREE.BufferGeometry; lid: THREE.BufferGeometry } {
  const cup = cachedGeo('coffeeCup', () => new THREE.CylinderGeometry(0.036, 0.026, 0.11, 9));
  const lid = cachedGeo('coffeeLid', () => {
    const rim = new THREE.CylinderGeometry(0.039, 0.039, 0.014, 9).translate(0, 0.06, 0);
    const top = new THREE.CylinderGeometry(0.034, 0.038, 0.01, 9).translate(0, 0.07, 0);
    return merge([rim, top]);
  });
  return { cup, lid };
}

// ------------------------------------------------------------------------------------------------
// Instanced Crowd Geometries (matching sculpted silhouettes, fast 1-draw-call instancing!)
// ------------------------------------------------------------------------------------------------

/** Sculpted jacket/shirt torso stopping cleanly at the hip hem (y = 0.96..1.55) for instanced crowd walkers. */
export function crowdTorsoGeo(coat: boolean): THREE.BufferGeometry {
  return cachedGeo(coat ? 'crowdTorsoCoat' : 'crowdTorso', () => {
    const rings: RingSpec[] = coat
      ? [
          { y: 0.62, rx: 0.235, rzF: 0.17, rzB: 0.18, sq: 2.15 },
          { y: 0.94, rx: 0.185, rzF: 0.13, rzB: 0.138, sq: 2.2 },
          { y: 1.12, rx: 0.175, rzF: 0.122, rzB: 0.126, sq: 2.25 },
          { y: 1.32, rx: 0.204, rzF: 0.132, rzB: 0.126, sq: 2.3 },
          { y: 1.42, rx: 0.208, rzF: 0.118, rzB: 0.114, sq: 2.25 },
          { y: 1.49, rx: 0.142, rzF: 0.09, rzB: 0.092, sq: 2.0 },
          { y: 1.545, rx: 0.066, rzF: 0.064, rzB: 0.064, sq: 2.0 },
        ]
      : [
          { y: 0.955, rx: 0.174, rzF: 0.114, rzB: 0.124, sq: 2.2 }, // crisp shirt/jacket hem over waistband
          { y: 1.09, rx: 0.164, rzF: 0.108, rzB: 0.116, sq: 2.2 },
          { y: 1.29, rx: 0.196, rzF: 0.126, rzB: 0.12, sq: 2.3 },
          { y: 1.4, rx: 0.204, rzF: 0.114, rzB: 0.11, sq: 2.25 }, // rounded deltoid line
          { y: 1.47, rx: 0.15, rzF: 0.09, rzB: 0.092, sq: 2.05 }, // natural trapezius slope
          { y: 1.54, rx: 0.064, rzF: 0.062, rzB: 0.062, sq: 2.0 },
        ];
    return loft(rings, 8);
  });
}

/** Pants-colored pelvis/waist block sharing `torso.instanceMatrix` so crowd walkers have a crisp waist transition. */
export function crowdHipsGeo(): THREE.BufferGeometry {
  return cachedGeo('crowdHips', () =>
    loft(
      [
        { y: 0.86, rx: 0.145, rzF: 0.094, rzB: 0.108, sq: 2.1 },
        { y: 0.93, rx: 0.168, rzF: 0.106, rzB: 0.126, sq: 2.2 },
        { y: 0.985, rx: 0.164, rzF: 0.106, rzB: 0.118, sq: 2.2 },
      ],
      8,
    ),
  );
}

/** Lightweight sculpted head + neck (~84 tris) sharing `torso.instanceMatrix` (feet at y = 0). */
export function crowdHeadGeo(): THREE.BufferGeometry {
  return cachedGeo('crowdHead', () => {
    const head = loft(
      [
        { y: 1.59, rx: 0.036, rzF: 0.088, rzB: 0.012, zc: 0.008 }, // chin
        { y: 1.635, rx: 0.076, rzF: 0.106, rzB: 0.064, zc: 0.008 }, // jaw
        { y: 1.7, rx: 0.094, rzF: 0.112, rzB: 0.106, zc: 0.008 }, // brow / cheeks
        { y: 1.765, rx: 0.092, rzF: 0.1, rzB: 0.114, zc: 0.008 }, // forehead / skull
        { y: 1.812, rx: 0.044, rzF: 0.046, rzB: 0.054, zc: 0.008 }, // crown
      ],
      8,
    );
    const neck = loft(
      [
        { y: 1.5, rx: 0.056, rzF: 0.054, rzB: 0.058 },
        { y: 1.615, rx: 0.048, rzF: 0.048, rzB: 0.05, zc: 0.008 },
      ],
      7,
    );
    return merge([neck, head]);
  });
}

/** Lightweight smooth sculpted hair cap (~80 tris) sharing `torso.instanceMatrix`. */
export function crowdHairGeo(): THREE.BufferGeometry {
  return cachedGeo('crowdHair', () => {
    const g = new THREE.SphereGeometry(0.112, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      x *= 0.99;
      y *= 1.1;
      z *= z < 0 ? 1.18 : 1.0;
      if (z < 0 && y < 0.02) y -= Math.min(1, -z / 0.09) * 0.055;
      if (z > 0.04 && y < 0.03) y += 0.016 * (z / 0.1);
      pos.setXYZ(i, x, y + 1.722, z);
    }
    g.computeVertexNormals();
    return g;
  });
}

/** Sculpted tapered leg (thigh -> knee -> calf -> slim ankle) pivoting at hip (0, 0, 0) down to ankle y = -0.87. */
export function crowdLegGeo(): THREE.BufferGeometry {
  return cachedGeo('crowdLeg', () =>
    loft(
      [
        { y: -0.875, rx: 0.044, rzF: 0.05, rzB: 0.048 }, // ankle
        { y: -0.72, rx: 0.054, rzF: 0.056, rzB: 0.062 },
        { y: -0.56, rx: 0.064, rzF: 0.062, rzB: 0.072 }, // calf
        { y: -0.44, rx: 0.06, rzF: 0.066, rzB: 0.058 }, // knee
        { y: -0.22, rx: 0.074, rzF: 0.078, rzB: 0.078 }, // thigh
        { y: -0.02, rx: 0.084, rzF: 0.086, rzB: 0.088 },
        { y: 0.045, rx: 0.064, rzF: 0.066, rzB: 0.066 },
      ],
      8,
    ),
  );
}

/**
 * Ultra-lean (~64 tris) grounded sculpted shoe in crowd leg-local space (hip at y = 0, flat sole at y = -0.94).
 * Shares `legs.instanceMatrix` for zero extra matrix math while keeping crowd triangle count low!
 */
export function crowdShoeGeo(): THREE.BufferGeometry {
  return cachedGeo('crowdShoe', () =>
    loft(
      [
        { y: -0.94, rx: 0.052, rzF: 0.172, rzB: 0.072, sq: 2.2 }, // flat grounded sole
        { y: -0.908, rx: 0.053, rzF: 0.174, rzB: 0.072, sq: 2.2 }, // midsole rim
        { y: -0.882, rx: 0.048, rzF: 0.145, rzB: 0.064, sq: 2.1 }, // sloped toe box / vamp
        { y: -0.848, rx: 0.046, rzF: 0.066, rzB: 0.058, sq: 2.0 }, // ankle collar
      ],
      8,
    ),
  );
}

/** Relaxed slightly-bent tapered arm + hand pivoting at shoulder (0, 0, 0) for crowd walkers. */
export function crowdArmGeo(): THREE.BufferGeometry {
  return cachedGeo('crowdArm', () =>
    loft(
      [
        { y: -0.6, rx: 0.02, rzF: 0.032, rzB: 0.026, zc: 0.052 }, // hand
        { y: -0.51, rx: 0.032, rzF: 0.036, rzB: 0.034, zc: 0.038 }, // wrist
        { y: -0.39, rx: 0.042, rzF: 0.044, rzB: 0.044, zc: 0.018 }, // forearm
        { y: -0.27, rx: 0.045, rzF: 0.047, rzB: 0.047, zc: 0.0 }, // elbow
        { y: -0.12, rx: 0.051, rzF: 0.053, rzB: 0.053, zc: 0.0 },
        { y: -0.01, rx: 0.052, rzF: 0.054, rzB: 0.054, zc: 0.0 }, // deltoid tucking smoothly into torso
        { y: 0.032, rx: 0.032, rzF: 0.034, rzB: 0.034, zc: 0.0 },
      ],
      7,
    ),
  );
}
