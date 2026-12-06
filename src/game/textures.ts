/**
 * Everything here is drawn in code on canvases: no image assets.
 */
import * as THREE from 'three';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}

function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function rnd(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Felt for the prize bed and the hall walls: fine speckle over a flat colour. */
export function feltMaps() {
  const S = 512;
  const { c, g } = canvas(S, S);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  const r = rnd(5);
  for (let i = 0; i < 30000; i++) {
    const v = 200 + r() * 55;
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    g.fillRect(r() * S, r() * S, 1.5, 1.5);
  }
  const b = canvas(S, S);
  b.g.fillStyle = '#808080'; b.g.fillRect(0, 0, S, S);
  const r2 = rnd(5);
  for (let i = 0; i < 30000; i++) {
    b.g.fillStyle = r2() < 0.5 ? '#6a6a6a' : '#9a9a9a';
    b.g.fillRect(r2() * S, r2() * S, 1.5, 1.5);
  }
  return { map: tex(c), bump: tex(b.c, false) };
}

/** The hall floor: the same dark carpet tiles as the rest of the Workmates arcade. */
export function floorTexture() {
  const S = 512;
  const { c, g } = canvas(S, S);
  g.fillStyle = '#0b1020'; g.fillRect(0, 0, S, S);
  const r = rnd(3);
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(120,150,220,${r() * 0.05})`; g.fillRect(r() * S, r() * S, 2, 2); }
  g.strokeStyle = 'rgba(70,120,255,0.22)'; g.lineWidth = 3;
  g.strokeRect(0, 0, S, S);
  return tex(c);
}

/**
 * The back wall: a matrix of little LED dots on a dark indigo panel, in the
 * Clawmates candy colours, laid out in diagonal colour bands. Returns the
 * panel (map) and just the dots (emissive), so only the dots glow. `w`/`h` are
 * the wall's size in metres, so the dots stay round and evenly spaced.
 */
export function dotWall(w: number, h: number) {
  const W = 2048, H = Math.round((W * h) / w);
  const pitch = W / Math.round(w / 0.05);  // a dot every ~5 cm
  const base = canvas(W, H), glow = canvas(W, H);
  const gr = base.g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#120c33'); gr.addColorStop(0.7, '#1d1150'); gr.addColorStop(1, '#2a1260');
  base.g.fillStyle = gr; base.g.fillRect(0, 0, W, H);
  glow.g.fillStyle = '#000'; glow.g.fillRect(0, 0, W, H);
  const nx = Math.round(W / pitch), ny = Math.ceil(H / pitch);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (i + 0.5) * pitch, y = (j + 0.5) * pitch;
    // the glow is a white mask: the shader colours each dot (the colours cycle across the wall)
    const c = '#ffffff';
    const r = pitch * 0.13;
    // the panel: a little recessed socket with the unlit lens in it
    base.g.fillStyle = 'rgba(0,0,0,0.45)';
    base.g.beginPath(); base.g.arc(x, y + 1, r * 1.5, 0, Math.PI * 2); base.g.fill();
    base.g.fillStyle = '#b8b0d8'; base.g.globalAlpha = 0.22;
    base.g.beginPath(); base.g.arc(x, y, r, 0, Math.PI * 2); base.g.fill();
    base.g.globalAlpha = 1;
    // the light: a soft halo and a hot centre
    const hg = glow.g.createRadialGradient(x, y, 0, x, y, r * 2.4);
    hg.addColorStop(0, c); hg.addColorStop(0.35, c); hg.addColorStop(1, 'rgba(0,0,0,0)');
    glow.g.fillStyle = hg;
    glow.g.beginPath(); glow.g.arc(x, y, r * 2.4, 0, Math.PI * 2); glow.g.fill();
  }
  const map = tex(base.c), emissive = tex(glow.c);
  for (const t of [map, emissive]) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; }
  /** dots across and down (the shader works out which dot a pixel belongs to) */
  const grid = new THREE.Vector2(nx, H / pitch);
  return { map, emissive, grid };
}

/** The control deck's printed panel: the instructions around the joystick and button. */
export function deckTexture(accent: string) {
  const W = 1024, H = 256;
  const { c, g } = canvas(W, H);
  g.fillStyle = '#151a33'; g.fillRect(0, 0, W, H);
  g.fillStyle = accent; g.fillRect(0, 0, W, 8);
  g.font = '800 34px system-ui, -apple-system, Segoe UI, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(234,242,255,0.85)';
  g.fillText('MOVE', W * 0.32, H * 0.84);
  g.fillText('DROP', W * 0.68, H * 0.84);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** The little printed sticker on the prize door. */
export function doorTexture() {
  const W = 256, H = 128;
  const { c, g } = canvas(W, H);
  g.fillStyle = '#0f1430'; g.fillRect(0, 0, W, H);
  g.font = '900 44px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffd6ec';
  g.fillText('PRIZE', W / 2, H / 2 + 2);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Printed minky for a pineapple: a diamond lattice with a little stitch in each diamond. */
export function lattice(base: string, line: string) {
  const S = 512;
  const { c, g } = canvas(S, S);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  g.strokeStyle = line; g.lineWidth = 7; g.lineCap = 'round';
  const step = S / 6;
  for (let i = -6; i <= 12; i++) {
    g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step + S, S); g.stroke();
    g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step - S, S); g.stroke();
  }
  g.fillStyle = line;
  for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
    g.beginPath(); g.arc((i + 0.5) * step, (j + 0.5) * step, 5, 0, Math.PI * 2); g.fill();
  }
  const t = tex(c);
  t.repeat.set(2, 1.5);
  return t;
}
