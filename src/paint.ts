import * as THREE from 'three';

const INK = '#14121c';

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.Texture(); // node (tests)
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const SHOP_NAMES = [
  'NOODLE BAR', 'PIZZA', 'CHEESE & CO', 'LAUNDROMAT', 'BAKERY', 'VINYL', 'DELI', 'PHARMACY', 'HARDWARE', 'DUMPLINGS',
  'BOOKS', 'PHO 99', 'CAFE', 'TAILOR', 'FLOWERS', 'ARCADE', 'BUTCHER', 'SUSHI', 'TACOS', 'FISH & CHIPS',
];
const SIGN_STYLES = [
  // [bg, fg, accent, kind]
  ['#8c2320', '#fff4dc', '#e8b948', 'vintage'],
  ['#183a32', '#f7ebd2', '#d9ad54', 'deco'],
  ['#141622', '#ff5e4d', '#ffd466', 'neon'],
  ['#161b29', '#5ce6d8', '#ff6e9c', 'neon'],
  ['#f4ead5', '#1d2230', '#c9382b', 'diner'],
  ['#233754', '#f7f0de', '#e8a838', 'deco'],
  ['#2b2628', '#f5efe2', '#d66842', 'modern'],
  ['#e6b83a', '#181822', '#b82e24', 'diner'],
  ['#2e5446', '#f7f1e3', '#e09a43', 'vintage'],
  ['#1d1c24', '#ffd859', '#ff6b4a', 'neon'],
  ['#f2ece0', '#243b2f', '#b84a32', 'modern'],
  ['#5e2438', '#fae8c8', '#e3b34c', 'deco'],
] as const;

const TAGLINES = ['CHICAGO, IL', 'EST. 1978', 'OPEN DAILY', 'LOCAL FAVORITE', 'SINCE 1986', 'QUALITY GOODS', 'FAMILY OWNED', 'FRESH DAILY'];

function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxSize: number,
  fontSpec: (size: number) => string,
): number {
  let size = maxSize;
  ctx.font = fontSpec(size);
  while (ctx.measureText(text).width > maxW && size > 28) {
    size -= 4;
    ctx.font = fontSpec(size);
  }
  return size;
}

export function makeSign(text: string, pair: number): THREE.Texture {
  const [bg, fg, accent, kind] = SIGN_STYLES[pair % SIGN_STYLES.length];
  const r = rnd(pair * 997 + text.length * 31 + (text.charCodeAt(0) || 65));
  const tag = TAGLINES[Math.floor(r() * TAGLINES.length)];

  return canvasTex(1024, 256, (ctx) => {
    const W = 1024, H = 256;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle surface grain / weathering bands so the board isn't flat digital color
    ctx.save();
    for (let y = 0; y < H; y += 6) {
      ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)';
      ctx.fillRect(0, y, W, 3);
    }
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (kind === 'neon') {
      // Recessed dark louver backing + glowing neon tube border & lettering
      ctx.strokeStyle = accent;
      ctx.lineWidth = 6;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.roundRect(22, 22, W - 44, H - 44, 22);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(22, 22, W - 44, H - 44, 22);
      ctx.stroke();

      drawFittedText(ctx, text, W - 140, 124, (s) => `900 ${s}px "Trebuchet MS", "Arial Black", sans-serif`);
      ctx.save();
      ctx.shadowColor = fg;
      ctx.shadowBlur = 24;
      ctx.fillStyle = fg;
      ctx.fillText(text, W / 2, H / 2 + 4);
      ctx.shadowBlur = 10;
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fff9ee';
      ctx.strokeText(text, W / 2, H / 2 + 4);
      ctx.restore();
    } else if (kind === 'deco') {
      // Double pinstripe gold/cream frame with stepped art-deco corner brackets
      ctx.strokeStyle = accent;
      ctx.lineWidth = 6;
      ctx.strokeRect(18, 18, W - 36, H - 36);
      ctx.lineWidth = 2.5;
      ctx.strokeRect(30, 30, W - 60, H - 60);
      // Corner ornaments
      ctx.fillStyle = accent;
      for (const [cx, cy] of [[30, 30], [W - 30, 30], [30, H - 30], [W - 30, H - 30]]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 10, 0, Math.PI * 2);
        ctx.fill();
      }
      // Side diamonds
      for (const sx of [72, W - 72]) {
        ctx.beginPath();
        ctx.moveTo(sx, H / 2 - 16);
        ctx.lineTo(sx + 14, H / 2);
        ctx.lineTo(sx, H / 2 + 16);
        ctx.lineTo(sx - 14, H / 2);
        ctx.closePath();
        ctx.fill();
      }
      drawFittedText(ctx, text, W - 210, 114, (s) => `700 ${s}px Georgia, "Times New Roman", serif`);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillText(text, W / 2 + 5, H / 2 - 7);
      ctx.fillStyle = fg;
      ctx.fillText(text, W / 2, H / 2 - 12);

      // Small tracked tagline
      ctx.font = '700 22px "Trebuchet MS", sans-serif';
      ctx.fillStyle = accent;
      ctx.fillText(`—  ${tag}  —`, W / 2, H - 52);
    } else if (kind === 'diner') {
      // Bold retro enamel: top & bottom accent stripes + heavy outlined lettering
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, W, 24);
      ctx.fillRect(0, H - 24, W, 24);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.strokeRect(16, 32, W - 32, H - 64);

      drawFittedText(ctx, text, W - 140, 128, (s) => `900 ${s}px Impact, "Arial Black", sans-serif`);
      ctx.lineJoin = 'round';
      ctx.fillStyle = accent;
      ctx.fillText(text, W / 2 + 7, H / 2 + 9);
      ctx.lineWidth = 10;
      ctx.strokeStyle = INK;
      ctx.strokeText(text, W / 2, H / 2 + 2);
      ctx.fillStyle = fg;
      ctx.fillText(text, W / 2, H / 2 + 2);
    } else if (kind === 'modern') {
      // Clean neighborhood cafe/boutique: inset rule, circular emblem on left, crisp sans
      ctx.strokeStyle = fg;
      ctx.lineWidth = 4;
      ctx.strokeRect(20, 20, W - 40, H - 40);

      // Small emblem badge on the left
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(98, H / 2, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = bg;
      ctx.font = '900 50px Georgia, serif';
      ctx.fillText(text[0] || 'S', 98, H / 2 + 3);

      ctx.textAlign = 'left';
      drawFittedText(ctx, text, W - 220, 108, (s) => `800 ${s}px "Trebuchet MS", "Gill Sans", sans-serif`);
      ctx.fillStyle = fg;
      ctx.fillText(text, 174, H / 2 - 14);
      ctx.fillStyle = accent;
      ctx.fillRect(174, H / 2 + 44, 120, 5);
      ctx.font = '700 22px "Trebuchet MS", sans-serif';
      ctx.fillStyle = fg;
      ctx.fillText(tag, 312, H / 2 + 48);
    } else {
      // 'vintage': painted wood/metal signboard with rivets & bevel shadow
      ctx.strokeStyle = accent;
      ctx.lineWidth = 8;
      ctx.strokeRect(16, 16, W - 32, H - 32);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.strokeRect(26, 26, W - 52, H - 52);

      // Corner rivets
      ctx.fillStyle = accent;
      for (const [rx, ry] of [[42, 42], [W - 42, 42], [42, H - 42], [W - 42, H - 42]]) {
        ctx.beginPath();
        ctx.arc(rx, ry, 7, 0, Math.PI * 2);
        ctx.fill();
      }

      drawFittedText(ctx, text, W - 160, 122, (s) => `900 ${s}px Impact, "Arial Narrow Bold", sans-serif`);
      ctx.lineJoin = 'round';
      ctx.lineWidth = 10;
      ctx.strokeStyle = INK;
      ctx.strokeText(text, W / 2 + 4, H / 2 - 4);
      ctx.fillStyle = fg;
      ctx.fillText(text, W / 2, H / 2 - 10);

      ctx.font = '700 22px Georgia, serif';
      ctx.fillStyle = accent;
      ctx.fillText(`★  ${tag}  ★`, W / 2, H - 48);
    }
  });
}

/** Vertical hanging/projecting blade sign texture (for sidewalk-facing iron brackets). */
export function makeBladeSign(text: string, pair: number): THREE.Texture {
  const [bg, fg, accent, kind] = SIGN_STYLES[pair % SIGN_STYLES.length];
  const label = text.split(' ')[0].slice(0, 10);
  return canvasTex(256, 384, (ctx) => {
    const W = 256, H = 384;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, W - 28, H - 28);

    // Top icon disc
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(W / 2, 84, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = kind === 'neon' ? '#141622' : bg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px Georgia, serif';
    ctx.fillText(label[0] || 'S', W / 2, 87);

    // Vertical stacked word or short horizontal badge
    ctx.save();
    ctx.translate(W / 2, 245);
    ctx.rotate(-Math.PI / 2);
    drawFittedText(ctx, label, 210, 58, (s) => `900 ${s}px "Trebuchet MS", "Arial Black", sans-serif`);
    if (kind === 'neon') {
      ctx.shadowColor = fg;
      ctx.shadowBlur = 16;
    }
    ctx.fillStyle = fg;
    ctx.fillText(label, 0, 0);
    ctx.restore();
  });
}

const PALETTES = [
  ['#f2c230', '#e8452e', '#1f6f8b', '#fff3d6', '#8a3a6a'],
  ['#3f8a5a', '#f2c230', '#e86a8a', '#fff3d6', '#2c3a6b'],
  ['#e8452e', '#2c3a6b', '#f2a23a', '#bfe3d0', '#14121c'],
  ['#8a3a6a', '#f2c230', '#3fb0a8', '#fff3d6', '#e8452e'],
];

function rnd(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Bold flat street-art murals: big shapes, thick ink outlines. */
export function makeMural(seed: number): THREE.Texture {
  const r = rnd(seed * 7919 + 13);
  const pal = PALETTES[seed % PALETTES.length];
  return canvasTex(768, 384, (ctx) => {
    const W = 768, H = 384;
    ctx.fillStyle = pal[3];
    ctx.fillRect(0, 0, W, H);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = INK;

    // background bands
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = pal[Math.floor(r() * pal.length)];
      ctx.beginPath();
      const y = (H / 4) * i;
      ctx.moveTo(0, y);
      for (let x = 0; x <= W; x += 48) ctx.lineTo(x, y + Math.sin(x * 0.02 + i * 2) * 22 + 10);
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.fill();
    }
    // a big sun / moon
    ctx.fillStyle = pal[0];
    ctx.beginPath();
    ctx.arc(W * (0.2 + r() * 0.6), H * 0.38, 78 + r() * 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // triangles (cheese!) and stars
    for (let i = 0; i < 4; i++) {
      const cx = r() * W, cy = H * (0.45 + r() * 0.45), s = 36 + r() * 54;
      ctx.fillStyle = pal[Math.floor(r() * pal.length)];
      ctx.beginPath();
      ctx.moveTo(cx, cy - s);
      ctx.lineTo(cx + s, cy + s * 0.7);
      ctx.lineTo(cx - s, cy + s * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(cx + (k - 1) * s * 0.4, cy + s * 0.2 + (k % 2) * 10, s * 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // a rat in the middle
    const rx = W * (0.3 + r() * 0.4), ry = H * 0.68, k = 1.2 + r() * 0.6;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(rx, ry, 70 * k, 38 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(rx + 62 * k, ry - 14 * k, 26 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(rx + 50 * k, ry - 38 * k, 13 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(rx - 68 * k, ry);
    ctx.bezierCurveTo(rx - 130 * k, ry + 10 * k, rx - 120 * k, ry - 60 * k, rx - 170 * k, ry - 40 * k);
    ctx.stroke();
    ctx.fillStyle = pal[1];
    ctx.beginPath();
    ctx.arc(rx + 74 * k, ry - 16 * k, 5 * k, 0, Math.PI * 2);
    ctx.fill();
    // paint drips along the top edge
    ctx.fillStyle = pal[2];
    for (let x = 20; x < W; x += 60 + r() * 40) {
      ctx.fillRect(x, 0, 12, 20 + r() * 50);
    }
  });
}
