// Generates an invented city into public/city/<name>.json, in the same format the old OpenStreetMap bake produced.
//   node scripts/gen-city.mjs [name] [seed]
// Layout: a 6 x 6 grid of blocks. The middle four blocks are one courthouse square (the streets through it stop at
// its edge), a river runs east-west through the row just south of it, and an elevated train loop circles the city.
// World units are metres; x runs east, z runs south (north is -z). The courthouse sits at the origin.
import fs from 'node:fs';

const [NAME = 'ratcity', SEED = '1337'] = process.argv.slice(2);
let seed = Number(SEED) >>> 0;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const between = (a, b) => a + rand() * (b - a);
const pick = (l) => l[Math.floor(rand() * l.length)];
const r2 = (v) => Math.round(v * 100) / 100;
const P2 = (x, z) => [r2(x), r2(z)];

// ------------------------------------------------------------------ the grid
const N = 6; // blocks each way
const MID = N / 2; // the street line through the middle; the square is blocks MID-1 and MID each way
const inSquareBlock = (bi, bj) => (bi === MID - 1 || bi === MID) && (bj === MID - 1 || bj === MID);
const RIVER_ROW = MID + 1; // the river runs through this row of blocks (just south of the square)
const PITCH = 110; // street centreline to centreline
const RIVER_PITCH = 160; // the river row is taller, so there is room for the river and lots on both banks
// street centrelines: x is uniform, z has the taller river row
const LX = Array.from({ length: N + 1 }, (_, i) => (i - MID) * PITCH);
const LZ = [];
{
  let z = -MID * PITCH;
  for (let j = 0; j <= N; j++) {
    LZ.push(z);
    z += j === RIVER_ROW ? RIVER_PITCH : PITCH;
  }
}
const ARTERIAL = new Set([0, N]);
const SQUARE = new Set([MID - 1, MID, MID + 1]); // the streets round the courthouse square, and the avenues leading up to it
const widthOf = (i) => (ARTERIAL.has(i) ? 16 : SQUARE.has(i) ? 14 : 11.5);
const PARKWAY = 4.0; // kerb to sidewalk centreline (the grass strip with the street trees and lamps)
const WALK_W = 3.1;
const walkOff = (i) => widthOf(i) / 2 + PARKWAY; // street centreline -> sidewalk centreline
const lotOff = (i) => walkOff(i) + WALK_W / 2 + 0.15; // street centreline -> property line
const ALLEY_W = 5.6;

const NS_NAMES = ['Mill', 'Foundry', 'Justice', 'Court', 'Liberty', 'Market', 'Ferry'].map((n) => n + ' Avenue');
const EW_NAMES = ['Cedar', 'Elm', 'Hickory', 'Court', 'Water', 'Willow', 'Juniper'].map((n) => n + ' Street');
/** the courthouse square, kerb to kerb (the streets round it bound it) */
const SQ = { x0: LX[MID - 1] + widthOf(MID - 1) / 2, x1: LX[MID + 1] - widthOf(MID + 1) / 2, z0: LZ[MID - 1] + widthOf(MID - 1) / 2, z1: LZ[MID + 1] - widthOf(MID + 1) / 2 };
const inSquare = (x, z) => x > SQ.x0 && x < SQ.x1 && z > SQ.z0 && z < SQ.z1;

const MARGIN = 45;
const RURAL_X = [-660, -495]; // west rural N-S roads (County Line Rd, Barnaby Lane)
const RURAL_NS_NAMES = ['County Line Road', 'Barnaby Lane'];
const SUBURB_X = [480, 660]; // east suburban N-S roads (Meadowbrook Ave, Eastgate Rd)
const SUBURB_NS_NAMES = ['Meadowbrook Avenue', 'Eastgate Road'];
const X0 = RURAL_X[0] - MARGIN, X1 = SUBURB_X[SUBURB_X.length - 1] + MARGIN, Z0 = LZ[0] - MARGIN, Z1 = LZ[N] + MARGIN;

// ------------------------------------------------------------------ the river
const RIVER_HALF = 16;
const RIVER_MID = (LZ[RIVER_ROW] + LZ[RIVER_ROW + 1]) / 2;
const riverZ = (x) => RIVER_MID + 9 * Math.sin(x / 150 + 0.6) + 3 * Math.sin(x / 53 + 1.3);
const bankN = (x) => riverZ(x) - RIVER_HALF;
const bankS = (x) => riverZ(x) + RIVER_HALF;
const RIVERWALK = 4.6; // quay edge -> riverwalk centreline
const RIVER_WATER = -2.1, RIVER_FLOOR = -3.6; // relative to the bank
// each N-S street crosses on a bridge: the river is cut there, so the street and its sidewalks stay on solid ground
const BRIDGE_HALF = (i) => walkOff(i) + 2.2;
const ALL_BRIDGES = [
  ...RURAL_X.map((x, i) => ({ x, half: 9.5, cut: 10.5, name: RURAL_NS_NAMES[i] })),
  ...LX.map((x, i) => ({ x, half: walkOff(i) + WALK_W / 2 + 0.3, cut: BRIDGE_HALF(i), name: NS_NAMES[i] })),
  ...SUBURB_X.map((x, i) => ({ x, half: 11.5, cut: 12.5, name: SUBURB_NS_NAMES[i] })),
].sort((a, b) => a.x - b.x);
const onBridge = (x, pad = 0) => ALL_BRIDGES.some((b) => Math.abs(x - b.x) < b.cut + pad);

// ------------------------------------------------------------------ the elevated loop
// the loop runs down the middle of the outermost ring of blocks (over the alleys on the north and south sides)
const LOOP = { x0: (LX[0] + LX[1]) / 2, x1: (LX[N - 1] + LX[N]) / 2, z0: (LZ[0] + LZ[1]) / 2, z1: (LZ[N - 1] + LZ[N]) / 2, r: 45 };
const TRACK_GAP = 2.3; // each track sits this far either side of the loop's centreline
function loopLine(off) {
  // a rounded rectangle, clockwise seen from above (east along the north side), offset outward by `off`
  const { x0, x1, z0, z1 } = LOOP;
  const r = LOOP.r + off;
  const out = [];
  const arc = (cx, cz, a0) => {
    for (let k = 0; k <= 12; k++) {
      const a = a0 + (k / 12) * (Math.PI / 2);
      out.push(P2(cx + Math.cos(a) * r, cz + Math.sin(a) * r));
    }
  };
  const ix0 = x0 + LOOP.r, ix1 = x1 - LOOP.r, iz0 = z0 + LOOP.r, iz1 = z1 - LOOP.r;
  arc(ix1, iz0, -Math.PI / 2); // NE corner
  arc(ix1, iz1, 0); // SE
  arc(ix0, iz1, Math.PI / 2); // SW
  arc(ix0, iz0, Math.PI); // NW
  out.push(out[0]); // closed
  return out;
}
const loopCentre = loopLine(0);
const loopSamples = [];
for (let i = 0; i + 1 < loopCentre.length; i++) {
  const a = loopCentre[i], b = loopCentre[i + 1];
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
  for (let k = 0; k < n; k++) loopSamples.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
}
/** does the rectangle come within `pad` of the elevated loop? */
const nearLoop = (x0, z0, x1, z1, pad) => loopSamples.some(([x, z]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad);
const RAIL_CLEAR = 8.5;

// ------------------------------------------------------------------ output collections
const roads = [], buildings = [], rails = [], parks = [], water = [], signals = [], crossings = [], benches = [], shops = [], trees = [], bridges = [], stations = [];
const road = (k, n, w, p, extra = {}) => roads.push({ k, n, w: r2(w), o: 0, br: 0, tu: 0, sw: '', f: '', p, ...extra });
const footway = (p, w, f = '', extra = {}) => road('footway', '', w, p, { f, nx: 1, ...extra });

// ---- streets: one way per block-long segment, so road ends meet at every junction (cars link up at road ends)
for (let i = 0; i <= N; i++) {
  for (let j = 0; j < N; j++) if (!(i === MID && (j === MID - 1 || j === MID))) road(ARTERIAL.has(i) ? 'secondary' : 'residential', NS_NAMES[i], widthOf(i), [P2(LX[i], LZ[j]), P2(LX[i], LZ[j + 1])]);
}
for (let j = 0; j <= N; j++) {
  for (let i = 0; i < N; i++) if (!(j === MID && (i === MID - 1 || i === MID))) road(ARTERIAL.has(j) ? 'secondary' : 'residential', EW_NAMES[j], widthOf(j), [P2(LX[i], LZ[j]), P2(LX[i + 1], LZ[j])]);
}
// signals where two big streets meet
const big = (i) => ARTERIAL.has(i) || SQUARE.has(i);
for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) if (big(i) && big(j) && !(i === MID && j === MID)) signals.push(P2(LX[i], LZ[j]));

// ---- the river: a strip cut at every bridge into separate basins
{
  const xs = [];
  for (let x = X0; x <= X1; x += 4) xs.push(x);
  if (xs[xs.length - 1] < X1) xs.push(X1);
  // split points: both edges of every bridge
  const cuts = [];
  ALL_BRIDGES.forEach((b) => cuts.push(b.x - b.cut, b.x + b.cut));
  const spans = [];
  let start = X0;
  for (let k = 0; k < cuts.length; k += 2) {
    spans.push([start, cuts[k]]);
    start = cuts[k + 1];
  }
  spans.push([start, X1]);
  for (const [a, b] of spans) {
    if (b - a < 4) continue;
    const sx = [a, ...xs.filter((x) => x > a + 1 && x < b - 1), b];
    water.push([...sx.map((x) => P2(x, bankN(x))), ...[...sx].reverse().map((x) => P2(x, bankS(x)))]);
  }
  ALL_BRIDGES.forEach((b) => bridges.push({ x: r2(b.x), z0: r2(bankN(b.x) - 0.5), z1: r2(bankS(b.x) + 0.5), half: r2(b.half), cut: r2(b.cut), name: b.name }));
}

// ---- the elevated loop: two tracks, and four stations
rails.push({ k: 'subway', el: 1, p: loopLine(TRACK_GAP) });
rails.push({ k: 'subway', el: 1, p: loopLine(-TRACK_GAP) });
{
  const short = (n) => n.replace(/ (Avenue|Street)$/, '').toUpperCase();
  stations.push({ p: P2(LX[MID - 1], LOOP.z0), name: short(NS_NAMES[MID - 1]) });
  stations.push({ p: P2(LOOP.x1, LZ[MID - 1]), name: short(EW_NAMES[MID - 1]) });
  stations.push({ p: P2(LX[MID + 1], LOOP.z1), name: short(NS_NAMES[MID + 1]) });
  stations.push({ p: P2(LOOP.x0, LZ[MID - 2]), name: short(EW_NAMES[MID - 2]) });
}

// ------------------------------------------------------------------ blocks
const SHOP_WORDS = {
  first: ['Rosa', 'Golden', 'Blue Door', 'Old Mill', 'Corner', 'Lucky', 'Union', 'River', 'Little', 'Harbor', 'Mister', 'Grand', 'Night Owl', 'Sunny', 'Iron', 'Lantern', 'Crown', 'Copper', 'Penny', 'Maple'],
  kinds: [['Deli', 'deli'], ['Bakery', 'bakery'], ['Diner', 'restaurant'], ['Pizza', 'restaurant'], ['Tavern', 'bar'], ['Coffee', 'cafe'], ['Books', 'books'], ['Hardware', 'hardware'], ['Pharmacy', 'pharmacy'], ['Laundromat', 'laundry'], ['Tailor', 'tailor'], ['Noodles', 'restaurant'], ['Records', 'music'], ['Florist', 'florist'], ['Grocery', 'convenience'], ['Barber', 'hairdresser'], ['Bank', 'bank'], ['Tacos', 'fast_food'], ['Dumplings', 'restaurant'], ['Cinema', 'cinema']],
};
const shopName = () => {
  const [k, kind] = pick(SHOP_WORDS.kinds);
  return { name: `${pick(SHOP_WORDS.first)} ${k}`, kind };
};
const rect = (x0, z0, x1, z1) => [P2(x0, z0), P2(x1, z0), P2(x1, z1), P2(x0, z1)];
const area = (x0, z0, x1, z1) => Math.abs((x1 - x0) * (z1 - z0));
/** ground kept for the stores (and their lots): no ordinary building may overlap these */
const reserved = [];
const addBuilding = (t, levels, x0, z0, x1, z1, name = '') => {
  if (x1 - x0 < 3 || z1 - z0 < 3) return false;
  if (nearLoop(x0, z0, x1, z1, RAIL_CLEAR)) return false;
  if (reserved.some((r) => x0 < r[2] + 1 && x1 > r[0] - 1 && z0 < r[3] + 1 && z1 > r[1] - 1)) return false;
  buildings.push({ t, l: levels, h: 0, n: name, a: r2(area(x0, z0, x1, z1)), p: rect(x0, z0, x1, z1) });
  return true;
};

const PARK_BLOCKS = new Map([
  ['0,4', 'lawn'], ['5,1', 'lawn'],
]);

// ---- stores with interiors: the grocery takes a whole block; gas stations take a corner of a block
const GROCERY_BLOCK = '1,3';
const GAS_CORNERS = new Map([
  ['4,1', { sx: 1, sz: -1, name: 'CHEDDAR GAS' }], // north-east corner of the block
  ['1,1', { sx: -1, sz: -1, name: 'QUIK RAT' }],
  ['4,3', { sx: 1, sz: 1, name: 'RATCO' }],
]);
const stores = [];
const sortRect = (a, b, c, d) => [r2(Math.min(a, c)), r2(Math.min(b, d)), r2(Math.max(a, c)), r2(Math.max(b, d))];

/**
 * A gas station in one corner of a block. Laid out in corner-local metres: u runs in from the side street, v in from
 * the front street. The canopy and pumps sit near the corner, the shop at the back with its door to the forecourt.
 */
function gasStation(px0, pz0, px1, pz1, g) {
  const cx = g.sx > 0 ? px1 : px0, cz = g.sz < 0 ? pz0 : pz1;
  const W = (u, v) => [cx - g.sx * u, cz - g.sz * v];
  const R = (u0, v0, u1, v1) => {
    const a = W(u0, v0), b = W(u1, v1);
    return sortRect(a[0], a[1], b[0], b[1]);
  };
  const lot = R(0, 0, 42, 36);
  reserved.push(lot);
  const pumps = [];
  for (const v of [7.6, 12.4]) for (const u of [9.5, 18.5]) {
    const [x, z] = W(u, v);
    pumps.push([r2(x), r2(z)]);
  }
  stores.push({
    kind: 'gas', name: g.name,
    rect: R(25, 22, 39, 32), // the shop: 14 x 10
    door: g.sz < 0 ? 'n' : 's', // the shop faces the front street, across the forecourt
    canopy: R(4, 4, 24, 16),
    islands: [R(6.5, 6.9, 21.5, 8.3), R(6.5, 11.7, 21.5, 13.1)],
    pumps,
    pylon: W(2.2, 2.2).map(r2),
    lot,
  });
}

/** The grocery: a big box at the back of its block, its doors facing a parking lot along the south street. */
function grocery(px0, pz0, px1, pz1, name = 'FRESH MART') {
  const cx = (px0 + px1) / 2;
  const rect = sortRect(cx - 24, pz0 + 3, cx + 24, pz0 + 33);
  const lot = sortRect(px0 + 2, pz0 + 1, px1 - 2, pz1 - 1);
  reserved.push(lot);
  stores.push({ kind: 'grocery', name, rect, door: 's', lot, stalls: sortRect(px0 + 6, rect[3] + 9, px1 - 6, pz1 - 4) });
}

/** the sidewalk ring round a block; extra vertices (where paths join it) are passed per side */
function sidewalkRing(x0, z0, x1, z1, extra = { n: [], e: [], s: [], w: [] }) {
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const n = [mx, ...extra.n].filter((x) => x > x0 + 0.5 && x < x1 - 0.5);
  const e = [mz, ...extra.e].filter((z) => z > z0 + 0.5 && z < z1 - 0.5);
  const s = [mx, ...extra.s].filter((x) => x > x0 + 0.5 && x < x1 - 0.5);
  const w = [mz, ...extra.w].filter((z) => z > z0 + 0.5 && z < z1 - 0.5);
  // start mid-way along the north side, so neither end of the polyline sits at a corner
  const pts = [P2(mx, z0)];
  for (const x of [...new Set(n)].sort((a, b) => a - b)) if (x > mx) pts.push(P2(x, z0));
  pts.push(P2(x1, z0));
  for (const z of [...new Set(e)].sort((a, b) => a - b)) pts.push(P2(x1, z));
  pts.push(P2(x1, z1));
  for (const x of [...new Set(s)].sort((a, b) => b - a)) pts.push(P2(x, z1));
  pts.push(P2(x0, z1));
  for (const z of [...new Set(w)].sort((a, b) => b - a)) pts.push(P2(x0, z));
  pts.push(P2(x0, z0));
  for (const x of [...new Set(n)].sort((a, b) => a - b)) if (x < mx) pts.push(P2(x, z0));
  pts.push(P2(mx, z0));
  footway(pts, WALK_W, 'sidewalk');
}

/** a face of lots along one street. `dir` is +1 when the lots grow south from z = front, -1 when they grow north. */
function lotFace(o) {
  const { x0, x1, front, dir, depthAt, zone, arterial } = o;
  let x = x0;
  while (x1 - x > 4) {
    const wide = zone === 'downtown' ? between(20, 34) : zone === 'mixed' ? between(12, 18) : between(11, 15);
    let w = Math.min(wide, x1 - x);
    if (x1 - x - w < (zone === 'downtown' ? 12 : 7)) w = x1 - x; // last lot takes the remainder
    const lx0 = x, lx1 = x + w;
    x = lx1;
    // the deepest the lot can go here (the alley, the river walk or the block's middle)
    const room = Math.min(depthAt(lx0), depthAt(lx1), depthAt((lx0 + lx1) / 2));
    if (room < 9) continue;
    let set = 0, deep = 0, gap = 0, t = 'yes', levels = 0, shop = false;
    if (zone === 'downtown') {
      set = 0.3;
      deep = Math.min(room - 1.5, between(26, 40));
      gap = rand() < 0.2 ? 1.5 : 0;
      t = rand() < 0.5 ? 'office' : 'commercial';
      levels = o.ring <= 1 ? Math.round(between(6, 13)) : Math.round(between(4, 8));
      shop = true;
    } else if (zone === 'mixed' || (arterial && rand() < 0.6)) {
      if (arterial) {
        set = 0.3;
        deep = Math.min(room - 2, between(18, 26));
        t = 'retail';
        levels = Math.round(between(2, 4));
        shop = true;
      } else {
        set = between(1.0, 2.6);
        deep = Math.min(room - set - 2, between(16, 22));
        gap = between(0.8, 1.4);
        t = 'apartments';
        levels = 3;
      }
    } else {
      // most houses sit close to the sidewalk; about one in four has a fenced front yard (fences are heavy geometry)
      set = rand() < 0.25 ? between(3.8, 5.5) : between(1.0, 2.6);
      deep = Math.min(room - set - 3, between(14, 20));
      gap = between(1.0, 1.6);
      t = rand() < 0.3 ? 'apartments' : 'yes';
      levels = rand() < 0.55 ? 2 : 3;
    }
    if (deep < 8) continue;
    const bx0 = lx0 + gap / 2, bx1 = lx1 - gap / 2;
    const f = front + dir * set, b = front + dir * (set + deep);
    const zA = Math.min(f, b), zB = Math.max(f, b);
    if (!addBuilding(t, levels, bx0, zA, bx1, zB)) continue;
    if (shop) {
      const s = shopName();
      shops.push({ p: P2((bx0 + bx1) / 2, front - dir * 1.2), name: s.name, kind: s.kind });
    }
    // a garage on the alley behind the house
    if (zone === 'res' && o.alley !== null && rand() < 0.2) {
      const gz1 = o.alley - dir * (ALLEY_W / 2 + 0.8), gz0 = gz1 - dir * 6.2;
      const back = front + dir * (set + deep);
      if (Math.abs(gz0 - back) > 6 && (bx1 - bx0) > 7) {
        const gx = (bx0 + bx1) / 2;
        addBuilding('garage', 1, gx - 3.2, Math.min(gz0, gz1), gx + 3.2, Math.max(gz0, gz1));
      }
    }
  }
}

for (let bi = 0; bi < N; bi++) {
  for (let bj = 0; bj < N; bj++) {
    // walk ring (sidewalk centrelines) and property lines
    const wx0 = LX[bi] + walkOff(bi), wx1 = LX[bi + 1] - walkOff(bi + 1), wz0 = LZ[bj] + walkOff(bj), wz1 = LZ[bj + 1] - walkOff(bj + 1);
    const px0 = LX[bi] + lotOff(bi), px1 = LX[bi + 1] - lotOff(bi + 1), pz0 = LZ[bj] + lotOff(bj), pz1 = LZ[bj + 1] - lotOff(bj + 1);
    // blocks round the square are downtown; the outer ring is houses, with shops on the arterials
    const ring = Math.max(Math.abs(bi + 0.5 - MID), Math.abs(bj + 0.5 - MID)) - 0.5;
    const zone = ring <= 1 ? 'downtown' : 'res';
    const key = `${bi},${bj}`;

    if (inSquareBlock(bi, bj)) {
      if (bi !== MID - 1 || bj !== MID - 1) continue; // built once, from its north-west block
      // ---- the courthouse square: four blocks of lawn, paths from every corner and side, the courthouse in the middle
      const wx0 = LX[MID - 1] + walkOff(MID - 1), wx1 = LX[MID + 1] - walkOff(MID + 1), wz0 = LZ[MID - 1] + walkOff(MID - 1), wz1 = LZ[MID + 1] - walkOff(MID + 1);
      const px0 = LX[MID - 1] + lotOff(MID - 1), px1 = LX[MID + 1] - lotOff(MID + 1), pz0 = LZ[MID - 1] + lotOff(MID - 1), pz1 = LZ[MID + 1] - lotOff(MID + 1);
      const cx = (px0 + px1) / 2, cz = (pz0 + pz1) / 2;
      parks.push({ k: 'square', p: rect(px0, pz0, px1, pz1) });
      const lx = 27, lz = 26; // the path loop round the building
      sidewalkRing(wx0, wz0, wx1, wz1);
      footway([P2(cx - lx, cz - lz), P2(cx, cz - lz), P2(cx + lx, cz - lz), P2(cx + lx, cz), P2(cx + lx, cz + lz), P2(cx, cz + lz), P2(cx - lx, cz + lz), P2(cx - lx, cz), P2(cx - lx, cz - lz)], 4);
      footway([P2(cx, wz0), P2(cx, cz - lz)], 5);
      footway([P2(cx, wz1), P2(cx, cz + lz)], 5);
      footway([P2(wx0, cz), P2(cx - lx, cz)], 4);
      footway([P2(wx1, cz), P2(cx + lx, cz)], 4);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) footway([P2(sx > 0 ? wx1 : wx0, sz > 0 ? wz1 : wz0), P2(cx + sx * lx, cz + sz * lz)], 3.2);
      // the walk up to each portico
      footway([P2(cx, cz - lz), P2(cx, cz - 21.5)], 8);
      footway([P2(cx, cz + lz), P2(cx, cz + 21.5)], 8);
      // a cross-shaped plan: the main hall with an entrance pavilion on the north and south fronts
      buildings.push({
        t: 'civic', l: 3, h: 0, n: 'Courthouse', a: 40 * 26 + 2 * 16 * 6,
        p: [[-20, -13], [-8, -13], [-8, -19], [8, -19], [8, -13], [20, -13], [20, 13], [8, 13], [8, 19], [-8, 19], [-8, 13], [-20, 13]].map(([x, z]) => P2(cx + x, cz + z)),
      });
      // two rings of trees, and benches by the paths
      for (const r of [38, 70]) {
        for (let t = -r; t <= r; t += 10) {
          for (const s of [-1, 1]) {
            const nearAxis = Math.abs(t) < 6;
            const nearDiag = Math.abs(Math.abs(t) - r) < 7;
            if (nearAxis || nearDiag) continue;
            trees.push(P2(cx + t, cz + s * r));
            trees.push(P2(cx + s * r, cz + t));
          }
        }
      }
      for (const s of [-1, 1]) for (const t of [-14, 14]) {
        benches.push(P2(cx + t, cz + s * (lz + 3)));
        benches.push(P2(cx + s * (lx + 3), cz + t));
      }
      continue;
    }

    const parkKind = PARK_BLOCKS.get(key);
    if (key === GROCERY_BLOCK) {
      sidewalkRing(wx0, wz0, wx1, wz1);
      grocery(px0, pz0, px1, pz1);
      continue;
    }
    if (GAS_CORNERS.has(key)) gasStation(px0, pz0, px1, pz1, GAS_CORNERS.get(key));
    if (bj === RIVER_ROW) {
      // ---- river blocks: lots on the north and south banks, a riverwalk along each quay
      const n = [wx0, wx1].map((x) => bankN(x) - RIVERWALK), s = [wx0, wx1].map((x) => bankS(x) + RIVERWALK);
      sidewalkRing(wx0, wz0, wx1, wz1, { n: [], s: [], e: [bankN(wx1) - RIVERWALK, bankS(wx1) + RIVERWALK], w: [bankN(wx0) - RIVERWALK, bankS(wx0) + RIVERWALK] });
      void n, s;
      for (const side of [-1, 1]) {
        const pts = [];
        for (let x = wx0; x < wx1; x += 6) pts.push(P2(x, side < 0 ? bankN(x) - RIVERWALK : bankS(x) + RIVERWALK));
        pts.push(P2(wx1, side < 0 ? bankN(wx1) - RIVERWALK : bankS(wx1) + RIVERWALK));
        footway(pts, 3.4, '', { n: 'Riverwalk' });
        for (let x = wx0 + 20; x < wx1 - 15; x += 26) benches.push(P2(x, side < 0 ? bankN(x) - RIVERWALK - 2.2 : bankS(x) + RIVERWALK + 2.2));
      }
      if (parkKind) {
        parks.push({ k: parkKind, p: [...[px0, px1].map((x) => P2(x, pz0)), P2(px1, bankN(px1) - RIVERWALK - 2), P2(px0, bankN(px0) - RIVERWALK - 2)] });
        parks.push({ k: parkKind, p: [P2(px0, bankS(px0) + RIVERWALK + 2), P2(px1, bankS(px1) + RIVERWALK + 2), P2(px1, pz1), P2(px0, pz1)] });
        continue;
      }
      const room = 6.5;
      lotFace({ x0: px0, x1: px1, front: pz0, dir: 1, depthAt: (x) => bankN(x) - RIVERWALK - room - pz0, zone, arterial: ARTERIAL.has(bj), alley: null, ring });
      lotFace({ x0: px0, x1: px1, front: pz1, dir: -1, depthAt: (x) => pz1 - (bankS(x) + RIVERWALK + room), zone, arterial: ARTERIAL.has(bj + 1), alley: null, ring });
      continue;
    }

    if (parkKind) {
      // ---- a park block: paths from the corners and the middle of every side to a central plaza
      sidewalkRing(wx0, wz0, wx1, wz1);
      parks.push({ k: parkKind, p: rect(px0, pz0, px1, pz1) });
      if (parkKind !== 'pitch') {
        const cx = (wx0 + wx1) / 2, cz = (wz0 + wz1) / 2;
        const hub = [P2(cx - 6, cz - 6), P2(cx + 6, cz - 6), P2(cx + 6, cz + 6), P2(cx - 6, cz + 6), P2(cx - 6, cz - 6)];
        footway(hub, 3.4);
        footway([P2(cx, wz0), P2(cx, cz - 6)], 3);
        footway([P2(cx, wz1), P2(cx, cz + 6)], 3);
        footway([P2(wx0, cz), P2(cx - 6, cz)], 3);
        footway([P2(wx1, cz), P2(cx + 6, cz)], 3);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) footway([P2(sx > 0 ? wx1 : wx0, sz > 0 ? wz1 : wz0), P2(cx + sx * 6, cz + sz * 6)], 2.6);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) benches.push(P2(cx + sx * 9, cz + sz * 3), P2(cx + sx * 3, cz + sz * 9));
        if (parkKind === 'lawn') {
          for (let k = 0; k < 70; k++) {
            const x = between(px0 + 4, px1 - 4), z = between(pz0 + 4, pz1 - 4);
            const onPath = Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4 || Math.abs(Math.abs(x - cx) - Math.abs(z - cz) * ((wx1 - wx0) / (wz1 - wz0))) < 4 || (Math.abs(x - cx) < 10 && Math.abs(z - cz) < 10);
            if (!onPath) trees.push(P2(x, z));
          }
        }
      }
      continue;
    }

    // ---- an ordinary block: lots facing the north and south streets, an alley down the middle
    sidewalkRing(wx0, wz0, wx1, wz1);
    const zA = (LZ[bj] + LZ[bj + 1]) / 2;
    road('alley', '', ALLEY_W, [P2(LX[bi] + widthOf(bi) / 2 - 0.5, zA), P2(LX[bi + 1] - widthOf(bi + 1) / 2 + 0.5, zA)]);
    const halfRoom = 0.6 + ALLEY_W / 2;
    lotFace({ x0: px0, x1: px1, front: pz0, dir: 1, depthAt: () => zA - halfRoom - pz0, zone, arterial: ARTERIAL.has(bj), alley: zA, ring });
    lotFace({ x0: px0, x1: px1, front: pz1, dir: -1, depthAt: () => pz1 - (zA + halfRoom), zone, arterial: ARTERIAL.has(bj + 1), alley: zA, ring });
  }
}

// ------------------------------------------------------------------ WEST RURAL AREA
// Country roads, cornfields, farmhouses and red barns west of Mill Avenue (x = -660 .. -330)
{
  const RW = 9.5; // two-lane country road
  const ruralZ = [LZ[1], LZ[3], LZ[5]]; // -220, 0, +270
  const ruralEWNames = ['County Road 12', 'Old Mill Road', 'Riverbend Road'];
  const ruralXs = [...RURAL_X, LX[0]]; // [-660, -495, -330]

  // E-W country roads
  for (let r = 0; r < ruralZ.length; r++) {
    const z = ruralZ[r];
    for (let i = 0; i + 1 < ruralXs.length; i++) {
      road('unclassified', ruralEWNames[r], RW, [P2(ruralXs[i], z), P2(ruralXs[i + 1], z)]);
    }
  }
  // N-S country roads (from LZ[0] to LZ[N], crossing the river on bridges)
  const ruralZStops = [LZ[0], LZ[1], LZ[3], LZ[5], LZ[N]];
  for (let i = 0; i < RURAL_X.length; i++) {
    const x = RURAL_X[i];
    for (let j = 0; j + 1 < ruralZStops.length; j++) {
      road('unclassified', RURAL_NS_NAMES[i], RW, [P2(x, ruralZStops[j]), P2(x, ruralZStops[j + 1])]);
    }
  }

  // Helper: place a farmstead (gravel driveway + farmyard + farmhouse + big red barn + equipment shed + windbreak)
  const addFarmstead = (fx, fz, roadZ) => {
    const dir = fz > roadZ ? 1 : -1;
    // gravel farmyard pad connecting driveway, barn apron, and shed
    const yz0 = Math.min(fz - 11, fz + dir * 17);
    const yz1 = Math.max(fz + 11, fz + dir * 17);
    parks.push({ k: 'farmyard', p: rect(fx - 16, yz0, fx + 28, yz1) });
    // gravel/service driveway from road into the farmyard
    road('service', '', 4.4, [P2(fx, roadZ), P2(fx, fz - dir * 8)]);
    // farmhouse (2-storey)
    addBuilding('farmhouse', 2, fx - 14, fz - 6, fx - 2, fz + 6);
    // big red barn
    addBuilding('barn', 2, fx + 5, fz - 9, fx + 23, fz + 9);
    // rustic equipment shed
    addBuilding('shed', 1, fx - 12, fz + dir * 10, fx - 3, fz + dir * 16);
    // windbreak shelterbelt trees along the back & flanks of the farmstead
    for (let k = 0; k < 9; k++) {
      const tx = fx - 22 + k * 6.4 + between(-1.2, 1.2);
      const tz = fz + dir * between(19, 25);
      trees.push(P2(tx, tz));
    }
    // a couple shade trees near the farmhouse yard
    trees.push(P2(fx - 19, fz + between(-6, 6)));
    trees.push(P2(fx - 18, fz - dir * between(8, 12)));
  };

  // 5 farmsteads along the country roads
  addFarmstead(-412, -255, LZ[1]);
  addFarmstead(-578, -185, LZ[1]);
  addFarmstead(-412, -35, LZ[3]);
  addFarmstead(-578, 35, LZ[3]);
  addFarmstead(-412, 310, LZ[5]);

  // Diverse farmland parcels filling the open country between roads (avoiding river & farmsteads)
  const farmFields = [
    ['cornfield', -646, -320, -509, -234],
    ['wheatfield', -481, -320, -348, -280],
    ['pasture', -646, -150, -509, -14],
    ['cornfield', -481, -206, -348, -64],
    ['wheatfield', -646, 68, -509, 152],
    ['sunflower', -481, 14, -348, 155],
    ['pasture', -646, 284, -509, 372],
    ['cornfield', -481, 336, -348, 372],
  ];
  for (const [kind, x0, z0, x1, z1] of farmFields) {
    parks.push({ k: kind, p: rect(x0, z0, x1, z1) });
  }
}

// ------------------------------------------------------------------ EAST SUBURBAN AREA
// Cul-de-sacs, suburban homes, strip malls, a second grocery store and another gas station (x = +330 .. +660)
{
  const SW = 12; // suburban collector width
  const subXs = [LX[N], ...SUBURB_X]; // [330, 480, 660]
  const subZ = [LZ[0], LZ[2], LZ[3], LZ[5], LZ[N]]; // -330, -110, 0, +270, +380
  const subEWNames = ['Cedar Parkway', 'Hickory Lane', 'Oakridge Boulevard', 'Willow Drive', 'Juniper Way'];
  const ewW = (r) => (r === 2 ? 14 : SW);
  const nsW = (i) => (i === 0 ? widthOf(N) : i === 1 ? 14 : SW); // index into subXs

  // E-W suburban roads + sidewalks stopping cleanly at each cross-street's outer sidewalk edge
  for (let r = 0; r < subZ.length; r++) {
    const z = subZ[r];
    const rw = ewW(r);
    const swOff = rw / 2 + WALK_W / 2;
    for (let i = 0; i + 1 < subXs.length; i++) {
      road(r === 2 ? 'secondary' : 'residential', subEWNames[r], rw, [P2(subXs[i], z), P2(subXs[i + 1], z)]);
      const xA = subXs[i] + nsW(i) / 2 + WALK_W;
      const xB = subXs[i + 1] - nsW(i + 1) / 2 - WALK_W;
      for (const s of [-1, 1]) {
        footway([P2(xA, z + s * swOff), P2(xB, z + s * swOff)], WALK_W, 'sidewalk');
      }
      // roadside shade trees & occasional benches along Oakridge Blvd
      if (r === 2) {
        for (let tx = xA + 18; tx < xB - 14; tx += 28) {
          benches.push(P2(tx, z + swOff + 1.8));
          trees.push(P2(tx + 9, z + swOff + 2.4));
        }
      }
    }
  }
  // N-S suburban avenues (crossing the river on bridges) + sidewalks split around cul-de-sac mouths
  const culCuts = [
    { x: SUBURB_X[0], side: 1, z: -220, half: 4.25 }, // Maple Court
    { x: SUBURB_X[1], side: -1, z: -220, half: 4.25 }, // Acorn Circle
    { x: SUBURB_X[0], side: 1, z: 325, half: 4.25 }, // Birchwood Court
  ];
  for (let i = 0; i < SUBURB_X.length; i++) {
    const x = SUBURB_X[i];
    const rw = nsW(i + 1);
    const swOff = rw / 2 + WALK_W / 2;
    for (let j = 0; j + 1 < subZ.length; j++) {
      road(i === 0 ? 'secondary' : 'residential', SUBURB_NS_NAMES[i], rw, [P2(x, subZ[j]), P2(x, subZ[j + 1])]);
      const zA = subZ[j] + ewW(j) / 2 + WALK_W;
      const zB = subZ[j + 1] - ewW(j + 1) / 2 - WALK_W;
      for (const s of [-1, 1]) {
        const cut = culCuts.find((c) => c.x === x && c.side === s && c.z > zA && c.z < zB);
        if (cut) {
          footway([P2(x + s * swOff, zA), P2(x + s * swOff, cut.z - cut.half - 2.2)], WALK_W, 'sidewalk');
          footway([P2(x + s * swOff, cut.z + cut.half + 2.2), P2(x + s * swOff, zB)], WALK_W, 'sidewalk');
          footway([P2(x + s * swOff, cut.z - cut.half), P2(x + s * swOff, cut.z + cut.half)], 2.4, 'crossing', { zb: 0 });
        } else {
          footway([P2(x + s * swOff, zA), P2(x + s * swOff, zB)], WALK_W, 'sidewalk');
        }
      }
    }
  }
  // traffic signals on Meadowbrook Ave
  for (const z of [LZ[2], LZ[3], LZ[5]]) signals.push(P2(SUBURB_X[0], z));

  // crosswalks at every suburban intersection (kerb-to-kerb along each sidewalk line)
  for (let i = 1; i < subXs.length; i++) {
    const x = subXs[i], xHalf = nsW(i) / 2, xWalk = xHalf + WALK_W / 2;
    for (let r = 0; r < subZ.length; r++) {
      const z = subZ[r], zHalf = ewW(r) / 2, zWalk = zHalf + WALK_W / 2;
      const zb = i === 1 || r === 2 ? 1 : 0;
      // across the N-S road (north & south legs)
      if (r > 0) footway([P2(x - xHalf, z - zWalk), P2(x + xHalf, z - zWalk)], 2.6, 'crossing', { zb });
      if (r + 1 < subZ.length) footway([P2(x - xHalf, z + zWalk), P2(x + xHalf, z + zWalk)], 2.6, 'crossing', { zb });
      // across the E-W road (west & east legs)
      footway([P2(x - xWalk, z - zHalf), P2(x - xWalk, z + zHalf)], 2.6, 'crossing', { zb });
      if (i + 1 < subXs.length) footway([P2(x + xWalk, z - zHalf), P2(x + xWalk, z + zHalf)], 2.6, 'crossing', { zb });
    }
  }

  // ---- Second grocery store: VALLEY MARKET (between Ferry Ave and Meadowbrook Ave, north of Hickory Ln)
  grocery(LX[N] + 16, LZ[1] + 10, SUBURB_X[0] - 16, LZ[2] - 10, 'VALLEY MARKET');

  // ---- Another gas station: MEADOW FUEL (SE corner of Meadowbrook Ave & Oakridge Blvd)
  gasStation(SUBURB_X[0] + 12, LZ[3] + 12, SUBURB_X[1] - 12, LZ[3] + 60, { sx: -1, sz: -1, name: 'MEADOW FUEL' });

  // ---- Two strip malls with parking lots, road driveways, rear service alleys & explorable interiors along Oakridge Blvd (z = 0)
  const addStripMall = (x0, x1, zFront, dir, names, plazaName, leftRoadX, rightRoadX) => {
    const lotZ0 = Math.min(zFront, zFront + dir * 44), lotZ1 = Math.max(zFront, zFront + dir * 44);
    const lot = sortRect(x0, lotZ0, x1, lotZ1);
    reserved.push(lot);
    const bZ0 = zFront + dir * 26, bZ1 = zFront + dir * 42;
    const rect = sortRect(x0 + 2, bZ0, x1 - 2, bZ1);
    const stalls = sortRect(x0 + 6, zFront + dir * 4, x1 - 6, zFront + dir * 21);
    stores.push({
      kind: 'strip_mall',
      name: plazaName,
      rect,
      door: dir < 0 ? 's' : 'n',
      lot,
      stalls,
      units: names,
    });
    // two asphalt driveway aprons connecting the parking lot directly to Oakridge Blvd (z = 0)
    for (const dx of [x0 + 18, x1 - 18]) {
      road('service', '', 7.5, [P2(dx, 0), P2(dx, zFront + dir * 4)]);
    }
    // rear service alley behind the strip mall connecting to the N-S streets
    const alleyZ = zFront + dir * 47;
    road('alley', '', 5.5, [P2(leftRoadX, alleyZ), P2(rightRoadX, alleyZ)]);
    // register individual shop names for the HUD/minimap
    const unitW = (rect[2] - rect[0]) / names.length;
    for (let i = 0; i < names.length; i++) {
      const ux = rect[0] + (i + 0.5) * unitW;
      shops.push({ p: P2(ux, bZ0 - dir * 1.2), name: names[i], kind: 'retail' });
    }
  };
  addStripMall(
    LX[N] + 18, SUBURB_X[0] - 18, LZ[3] - 10, -1,
    ['Suburbia Nails', 'Lucky Wok', 'Oakridge Liquor', 'Rat Shack', 'Dry Clean'],
    'OAKRIDGE PLAZA', LX[N], SUBURB_X[0],
  );
  addStripMall(
    SUBURB_X[0] + 54, SUBURB_X[1] - 18, LZ[3] - 10, -1,
    ['Dollar Cheese', 'Quick Cuts', 'Pizza Barn', 'Pet Supply'],
    'MEADOWBROOK STRIP', SUBURB_X[0], SUBURB_X[1],
  );

  // ---- Suburban cul-de-sacs: dead-end street + circular turnaround + sidewalks + driveways + detached homes
  const addCulDeSac = (startX, startZ, dx, dz, len, name) => {
    const endX = startX + dx * len, endZ = startZ + dz * len;
    road('residential', name, 8.5, [P2(startX, startZ), P2(endX, endZ)]);
    const px = -dz, pz = dx;
    // sidewalks along both sides of the cul-de-sac stem
    for (const s of [-1, 1]) {
      const swOff = 4.25 + 1.3;
      footway(
        [P2(startX + dx * 8 + px * s * swOff, startZ + dz * 8 + pz * s * swOff),
         P2(startX + dx * (len - 10) + px * s * swOff, startZ + dz * (len - 10) + pz * s * swOff)],
        2.2,
        'sidewalk',
      );
    }
    // circular turnaround bulb (12-gon loop) + outer sidewalk ring
    const R = 11;
    const bulb = [];
    const bulbWalk = [];
    for (let k = 0; k <= 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      bulb.push(P2(endX + Math.cos(a) * R, endZ + Math.sin(a) * R));
      bulbWalk.push(P2(endX + Math.cos(a) * (R + 4.9), endZ + Math.sin(a) * (R + 4.9)));
    }
    road('residential', name, 7.5, bulb);
    footway(bulbWalk, 2.0, 'sidewalk');
    // detached suburban houses ringing the bulb
    const baseAngle = Math.atan2(dz, dx);
    for (const off of [-1.85, -1.1, -0.38, 0.38, 1.1, 1.85]) {
      const a = baseAngle + off;
      const hx = endX + Math.cos(a) * (R + 14);
      const hz = endZ + Math.sin(a) * (R + 14);
      addBuilding('house', rand() < 0.65 ? 2 : 1, hx - 6.5, hz - 5.5, hx + 6.5, hz + 5.5);
      trees.push(P2(hx + Math.cos(a) * 9, hz + Math.sin(a) * 9));
    }
    // houses lining both sides of the stem
    for (let t = 22; t < len - 14; t += 20) {
      for (const s of [-1, 1]) {
        const hx = startX + dx * t + px * s * 16;
        const hz = startZ + dz * t + pz * s * 16;
        addBuilding('house', 2, hx - 6, hz - 5.5, hx + 6, hz + 5.5);
        trees.push(P2(hx - px * s * 8, hz - pz * s * 8));
      }
    }
    // neighborhood bench at cul-de-sac entrance
    benches.push(P2(startX + dx * 12 + px * 7.2, startZ + dz * 12 + pz * 7.2));
  };

  // 4 cul-de-sacs in the NE and SE suburban residential pockets
  addCulDeSac(SUBURB_X[0], -220, 1, 0, 72, 'Maple Court');
  addCulDeSac(SUBURB_X[1], -220, -1, 0, 56, 'Acorn Circle');
  addCulDeSac(SUBURB_X[0], 325, 1, 0, 72, 'Birchwood Court');
  addCulDeSac(LX[N] + 150, 380, 0, -1, 52, 'Clover Place');

  // Lawn greenbelt along the suburban riverbanks + walking paths, benches & shade trees
  const subLawns = [
    [LX[N] + 14, LZ[3] + 55, SUBURB_X[0] - 14, 150],
    [SUBURB_X[0] + 60, LZ[3] + 55, SUBURB_X[1] - 14, 150],
  ];
  for (const [lx0, lz0, lx1, lz1] of subLawns) {
    parks.push({ k: 'lawn', p: rect(lx0, lz0, lx1, lz1) });
    const midZ = (lz0 + lz1) / 2;
    footway([P2(lx0 + 6, midZ), P2(lx1 - 6, midZ)], 2.4, 'path');
    for (let x = lx0 + 16; x < lx1 - 12; x += 24) {
      benches.push(P2(x, midZ - 2.6));
      trees.push(P2(x + 8, lz0 + 10), P2(x + 4, lz1 - 12));
    }
  }
}

// ---- crosswalks: kerb to kerb at every junction leg, with a short apron from the sidewalk corner to the kerb
for (let i = 0; i <= N; i++) {
  for (let j = 0; j <= N; j++) {
    const zebra = big(i) && big(j) ? 1 : 0;
    // across the N-S street i, on the north and south sides of E-W street j
    if (i > 0 && i < N) {
      for (const [z, ok] of [[LZ[j] - walkOff(j), j > 0], [LZ[j] + walkOff(j), j < N]]) {
        if (!ok) continue;
        const a = LX[i] - widthOf(i) / 2, b = LX[i] + widthOf(i) / 2;
        if (inSquare(LX[i], z)) continue;
        footway([P2(a, z), P2(b, z)], 2.6, 'crossing', { zb: zebra });
        footway([P2(LX[i] - walkOff(i), z), P2(a, z)], WALK_W, 'link');
        footway([P2(b, z), P2(LX[i] + walkOff(i), z)], WALK_W, 'link');
      }
    }
    // across the E-W street j, on the west and east sides of N-S street i
    if (j > 0 && j < N) {
      for (const [x, ok] of [[LX[i] - walkOff(i), i > 0], [LX[i] + walkOff(i), i < N]]) {
        if (!ok) continue;
        const a = LZ[j] - widthOf(j) / 2, b = LZ[j] + widthOf(j) / 2;
        if (inSquare(x, LZ[j])) continue;
        footway([P2(x, a), P2(x, b)], 2.6, 'crossing', { zb: zebra });
        footway([P2(x, LZ[j] - walkOff(j)), P2(x, a)], WALK_W, 'link');
        footway([P2(x, b), P2(x, LZ[j] + walkOff(j))], WALK_W, 'link');
      }
    }
  }
}
for (const c of roads.filter((r) => r.f === 'crossing')) crossings.push(c.p[0]);

// the banks, sampled every 2 m across the map plus exactly at every bridge edge, for the bank mesh: [x, north z, south z]
const riverBanks = (() => {
  const xs = new Set();
  for (let x = X0; x < X1; x += 2) xs.add(r2(x));
  xs.add(r2(X1));
  ALL_BRIDGES.forEach((b) => { xs.add(r2(b.x - b.cut)); xs.add(r2(b.x + b.cut)); });
  return [...xs].sort((a, b) => a - b).map((x) => [x, r2(bankN(x)), r2(bankS(x))]);
})();

// ------------------------------------------------------------------ terrain
// A shallow valley: flat along the river, rising a few metres toward the edges, with a gentle roll. The river
// channel is cut below the bank, only well inside the water so the land beside the quay stays level.
const STEP = 6;
const NX = Math.ceil((X1 - X0) / STEP) + 1, NZ = Math.ceil((Z1 - Z0) / STEP) + 1;
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const heights = new Float64Array(NX * NZ);
for (let j = 0; j < NZ; j++) {
  for (let i = 0; i < NX; i++) {
    const x = X0 + i * STEP, z = Z0 + j * STEP;
    const d = Math.abs(z - riverZ(x));
    const lift = smooth(RIVER_HALF + 40, RIVER_HALF + 600, d);
    let h = lift * (5.5 + 1.4 * Math.sin(x / 230 + 1.1) * Math.cos(z / 190) + 0.7 * Math.sin((x + z) / 120));
    // deep water: only where every surrounding grid cell is water, so bilinear slopes stay under the quay walls
    const inner = RIVER_HALF - 8.7;
    if (d < RIVER_HALF) {
      if (d < inner && !onBridge(x, 8.7)) h = RIVER_FLOOR;
      else h = 0;
    }
    heights[j * NX + i] = h;
  }
}
let hMin = Infinity;
for (const h of heights) hMin = Math.min(hMin, h);

const out = {
  name: NAME,
  center: [0, 0],
  scale: 1,
  extent: r2(Math.max(-X0, X1, -Z0, Z1)),
  bounds: { x0: r2(X0), x1: r2(X1), z0: r2(Z0), z1: r2(Z1) },
  lakeIdx: -1,
  osmCopyright: '',
  heights: { nx: NX, nz: NZ, step: STEP, min: r2(hMin), data: Array.from(heights, (h) => Math.round((h - hMin) * 100)) }, // centimetres above the lowest point
  river: { bank: r2(-hMin), water: r2(RIVER_WATER - hMin), floor: r2(RIVER_FLOOR - hMin), name: 'Rat River', banks: riverBanks },
  bridges,
  stations,
  courthouse: { x: 0, z: 0 },
  stores,
  roads, buildings, rails, parks, water, signals, crossings, lamps: [], trees, hydrants: [], benches, bins: [], shops,
};
fs.mkdirSync('public/city', { recursive: true });
fs.writeFileSync(`public/city/${NAME}.json`, JSON.stringify(out));
const kb = Math.round(fs.statSync(`public/city/${NAME}.json`).size / 1024);
const count = (t) => buildings.filter((b) => b.t === t).length;
console.log(JSON.stringify({ stores: stores.map((st) => st.kind).join(','), roads: roads.length, footways: roads.filter((r) => r.k === 'footway').length, buildings: buildings.length, garages: count('garage'), shops: shops.length, parks: parks.length, water: water.length, bridges: bridges.length, trees: trees.length, grid: `${NX}x${NZ}`, kb }));
