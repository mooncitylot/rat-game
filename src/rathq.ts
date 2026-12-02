import * as THREE from 'three';
import type { Collider } from './collider';
import { blocked, pushOut, type Box } from './physics';
import type { Level } from './rat';

export interface Manhole {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
}

export const HQ_Y = -40;
const HQ_HALF = 9;
const HQ_HEIGHT = 5.4;

function makeBrickTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#25292e';
  g.fillRect(0, 0, 256, 256);
  const rows = 8;
  const cols = 4;
  const bh = 256 / rows;
  const bw = 256 / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const shade = 52 + ((r * 17 + col * 31) & 15);
      g.fillStyle = `rgb(${shade + 8}, ${shade + 4}, ${shade})`;
      g.fillRect(col * bw + off + 3, r * bh + 3, bw - 6, bh - 6);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2d3238';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#202429';
  g.lineWidth = 4;
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 256);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i);
    g.lineTo(256, i);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSignTexture(title: string, subtitle: string, bg = '#1b2621', fg = '#a8ff9e'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 160);
  g.strokeStyle = fg;
  g.lineWidth = 8;
  g.strokeRect(8, 8, 496, 144);
  g.fillStyle = fg;
  g.font = 'bold 46px system-ui, -apple-system, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(title.toUpperCase(), 256, 62);
  g.fillStyle = '#d8e6de';
  g.font = 'bold 28px system-ui, -apple-system, sans-serif';
  g.fillText(subtitle, 256, 118);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

class HQCollider implements Collider {
  constructor(private readonly boxes: Box[]) {}

  terrain(): number {
    return HQ_Y;
  }

  ground(x: number, z: number, y: number, r: number, step: number): number {
    let g = HQ_Y;
    for (const b of this.boxes) {
      if (x < b.minX - r || x > b.maxX + r) continue;
      if (z < b.minZ - r || z > b.maxZ + r) continue;
      if (b.top <= y + step && b.top > g) g = b.top;
    }
    return g;
  }

  pushOut(pos: THREE.Vector3, r: number, step: number): void {
    pushOut(pos, r, this.boxes, step);
    const lim = HQ_HALF - 0.35 - r;
    pos.x = THREE.MathUtils.clamp(pos.x, -lim, lim);
    pos.z = THREE.MathUtils.clamp(pos.z, -lim, lim);
  }

  blocked(ax: number, az: number, bx: number, bz: number, minTop: number): boolean {
    return blocked(ax, az, bx, bz, this.boxes, minTop);
  }

  solidAt(x: number, y: number, z: number, margin: number): boolean {
    if (y < HQ_Y + 0.12 || y > HQ_Y + HQ_HEIGHT - 0.2 - margin) return true;
    const lim = HQ_HALF - 0.3 - margin;
    if (Math.abs(x) > lim || Math.abs(z) > lim) return true;
    for (const b of this.boxes) {
      if (b.bottom !== undefined && y < b.bottom - margin) continue;
      if (y < b.top + margin && x > b.minX - margin && x < b.maxX + margin && z > b.minZ - margin && z < b.maxZ + margin) return true;
    }
    return false;
  }
}

export class RatHQ {
  readonly group = new THREE.Group();
  readonly spawnPos = new THREE.Vector3(0, HQ_Y, 3.2);
  readonly fridgePos = new THREE.Vector3(0, HQ_Y, -5.8);
  readonly pipePos = new THREE.Vector3(HQ_HALF - 2.3, HQ_Y, -1.5);
  readonly collider: Collider;
  readonly level: Level;

  private readonly fridgeRing: THREE.Mesh;
  private readonly pipeGlow: THREE.Mesh;
  private readonly pipePad: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    this.group.position.set(0, HQ_Y, 0);
    const boxes: Box[] = [];
    const addBox = (minX: number, maxX: number, minZ: number, maxZ: number, top: number) => {
      boxes.push({ minX, maxX, minZ, maxZ, top: HQ_Y + top });
    };

    const brickTex = makeBrickTexture();
    const floorTex = makeFloorTexture();
    const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.9 });
    const wallMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.85 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.7, metalness: 0.35 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x4b5e4c, metalness: 0.45, roughness: 0.45 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0x9e7d3c, metalness: 0.65, roughness: 0.35 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.9 });

    // Floor & ceiling
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HQ_HALF * 2, HQ_HALF * 2), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(HQ_HALF * 2, HQ_HALF * 2), trimMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = HQ_HEIGHT;
    this.group.add(ceil);

    // 4 outer brick walls
    const wallGeo = new THREE.BoxGeometry(HQ_HALF * 2, HQ_HEIGHT, 0.5);
    for (const [x, z, ry] of [
      [0, -HQ_HALF, 0],
      [0, HQ_HALF, 0],
      [-HQ_HALF, 0, Math.PI / 2],
      [HQ_HALF, 0, Math.PI / 2],
    ]) {
      const w = new THREE.Mesh(wallGeo, wallMat);
      w.position.set(x, HQ_HEIGHT / 2, z);
      w.rotation.y = ry;
      w.receiveShadow = true;
      this.group.add(w);
    }

    // Ceiling rafters + warm hanging lamps
    const beamGeo = new THREE.BoxGeometry(HQ_HALF * 2 - 0.5, 0.35, 0.35);
    for (const z of [-5.5, -1.8, 1.8, 5.5]) {
      const beam = new THREE.Mesh(beamGeo, trimMat);
      beam.position.set(0, HQ_HEIGHT - 0.2, z);
      this.group.add(beam);
    }

    // Lighting: warm hemisphere + 3 overhead industrial lamps so HQ is always cozy & clear
    const hemi = new THREE.HemisphereLight(0xffe4bd, 0x263830, 1.1);
    this.group.add(hemi);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4a0 });
    for (const [lx, lz] of [[0, -4.5], [0, 0.5], [0, 5.2]]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), trimMat);
      cord.position.set(lx, HQ_HEIGHT - 0.45, lz);
      this.group.add(cord);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.25, 12, 1, true), trimMat);
      shade.position.set(lx, HQ_HEIGHT - 0.95, lz);
      this.group.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), bulbMat);
      bulb.position.set(lx, HQ_HEIGHT - 1.05, lz);
      this.group.add(bulb);
      const pt = new THREE.PointLight(0xffcb80, 14, 18, 1.5);
      pt.position.set(lx, HQ_HEIGHT - 1.2, lz);
      this.group.add(pt);
    }

    // ---- THE CHEESE FRIDGE (North wall, z = -7.4) ----
    const fridgeBodyMat = new THREE.MeshStandardMaterial({ color: 0xf2ede0, roughness: 0.3, metalness: 0.15 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd0d6dc, roughness: 0.2, metalness: 0.85 });
    const fridge = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.7, 1.2), fridgeBodyMat);
    fridge.position.set(0, 1.35, -7.4);
    this.group.add(fridge);
    // Freezer seam & chrome handles
    const seam = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.04, 0.04), trimMat);
    seam.position.set(0, 1.85, -6.8);
    this.group.add(seam);
    for (const hy of [2.15, 1.25]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.1), chromeMat);
      handle.position.set(0.55, hy, -6.76);
      this.group.add(handle);
    }
    // Fridge sign
    const fridgeSign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 0.75),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('CHEESE FRIDGE', 'WALK UP TO STASH', '#2b2410', '#ffd94a') }),
    );
    fridgeSign.position.set(0, 3.25, -7.4);
    this.group.add(fridgeSign);
    // Golden stash pad on floor
    this.fridgeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.0, 24),
      new THREE.MeshBasicMaterial({ color: 0xffd94a, side: THREE.DoubleSide, transparent: true, opacity: 0.7 }),
    );
    this.fridgeRing.rotation.x = -Math.PI / 2;
    this.fridgeRing.position.set(0, 0.025, -5.8);
    this.group.add(this.fridgeRing);
    addBox(-0.85, 0.85, -8.1, -6.75, 2.7);

    // ---- RAT LOUNGE (South-West & South-East corners) ----
    const rugMat = new THREE.MeshStandardMaterial({ color: 0x7d2828, roughness: 0.95 });
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.4), rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(-3.6, 0.02, 6.2);
    this.group.add(rug);

    // Salvaged couch
    const couchMat = new THREE.MeshStandardMaterial({ color: 0x8f332c, roughness: 0.9 });
    const couchSeat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.55, 1.0), couchMat);
    couchSeat.position.set(-3.6, 0.275, 7.6);
    this.group.add(couchSeat);
    const couchBack = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.95, 0.25), couchMat);
    couchBack.position.set(-3.6, 0.75, 8.0);
    this.group.add(couchBack);
    addBox(-4.8, -2.4, 7.1, 8.2, 0.55);

    // Milk-crate coffee table + pizza box
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.42, 0.8), woodMat);
    crate.position.set(-3.6, 0.21, 5.9);
    this.group.add(crate);
    const pizza = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.55), new THREE.MeshStandardMaterial({ color: 0xd9c29c, roughness: 0.85 }));
    pizza.position.set(-3.5, 0.46, 5.9);
    pizza.rotation.y = 0.25;
    this.group.add(pizza);
    addBox(-4.15, -3.05, 5.5, 6.3, 0.46);

    // Heist board on South-East wall
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.5),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('RAT HQ', 'STASH CHEESE · USE PIPES TO TRAVEL', '#211c18', '#ff9d5c') }),
    );
    board.position.set(3.6, 2.2, HQ_HALF - 0.28);
    board.rotation.y = Math.PI;
    this.group.add(board);

    // ---- SINGLE FAST-TRAVEL PIPE (East wall) ----
    const pz = -1.5;
    const wallX = HQ_HALF - 0.25;
    const barrelX = wallX - 0.65;
    const mouthX = wallX - 1.3;

    const pipeBarrelGeo = new THREE.CylinderGeometry(0.85, 0.85, 1.35, 20);
    pipeBarrelGeo.rotateZ(Math.PI / 2);
    const barrel = new THREE.Mesh(pipeBarrelGeo, pipeMat);
    barrel.position.set(barrelX, 0.95, pz);
    this.group.add(barrel);

    const flangeGeo = new THREE.TorusGeometry(0.9, 0.12, 12, 24);
    flangeGeo.rotateY(Math.PI / 2);
    const flange = new THREE.Mesh(flangeGeo, brassMat);
    flange.position.set(mouthX, 0.95, pz);
    this.group.add(flange);

    const portalGeo = new THREE.CircleGeometry(0.78, 20);
    portalGeo.rotateY(Math.PI / 2);
    this.pipeGlow = new THREE.Mesh(portalGeo, new THREE.MeshBasicMaterial({ color: 0x45ff8b, side: THREE.DoubleSide }));
    this.pipeGlow.position.set(mouthX + 0.06, 0.95, pz);
    this.group.add(this.pipeGlow);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 0.85),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('FAST TRAVEL PIPE', 'PRESS F TO PICK EXIT') }),
    );
    sign.position.set(wallX - 0.12, 2.65, pz);
    sign.rotation.y = -Math.PI / 2;
    this.group.add(sign);

    this.pipePad = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 0.92, 24),
      new THREE.MeshBasicMaterial({ color: 0x45ff8b, side: THREE.DoubleSide, transparent: true, opacity: 0.65 }),
    );
    this.pipePad.rotation.x = -Math.PI / 2;
    this.pipePad.position.set(this.pipePos.x, 0.025, pz);
    this.group.add(this.pipePad);

    addBox(mouthX - 0.05, HQ_HALF, pz - 0.95, pz + 0.95, 1.95);

    this.collider = new HQCollider(boxes);
    this.level = { collider: this.collider, pipes: [] };

    this.group.visible = false;
    scene.add(this.group);
  }

  update(t: number): void {
    const s = 1 + Math.sin(t * 3.5) * 0.06;
    this.fridgeRing.scale.set(s, s, 1);
    this.pipePad.scale.set(s, s, 1);
    const g = 0.88 + Math.sin(t * 2.8) * 0.12;
    this.pipeGlow.scale.setScalar(g);
  }

  nearPipe(pos: THREE.Vector3, reach = 2.0): boolean {
    return Math.hypot(pos.x - this.pipePos.x, pos.z - this.pipePos.z) < reach;
  }
}
