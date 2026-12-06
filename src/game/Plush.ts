/**
 * Kawaii fruit, like little vinyl art toys: smooth realistic shapes in a
 * satin soft-touch finish with gentle colour gradients, and a tiny face of two
 * glossy bead eyes and a thin smile.
 *
 * Shapes: round fruit are spheres; shaped fruit (apple, pear, mango,
 * strawberry, lemon, avocado) are lathes, a smooth profile curve spun round
 * its axis, so their outlines are clean curves. The banana is a ridged,
 * tapered tube; the watermelon an extruded wedge with its rind.
 *
 * Colour lives in the vertices (gradients for free), so most of a fruit is one
 * shared material. Each plush is merged into one mesh per material, so a full
 * machine stays cheap to draw. Physics sees each plush as a few spheres.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lattice } from './textures';

export type Species =
  | 'strawberry' | 'orange' | 'lemon' | 'lime' | 'apple' | 'pear' | 'peach' | 'plum' | 'mango'
  | 'cherries' | 'grapes' | 'watermelon' | 'pineapple' | 'banana' | 'kiwi' | 'avocado' | 'golden';

export interface PlushKind {
  species: Species;
  /** colour name, for the prize's name (fruit don't need one) */
  colour: string;
  /** main and accent colours: the shelf and the HUD use these */
  fur: number;
  accent: number;
  /** a cute first name */
  pet: string;
}

export interface BuiltPlush {
  mesh: THREE.Group;
  /** collider spheres in the body's own space: [x, y, z, r] */
  colliders: [number, number, number, number][];
}

const SPECIES_LABEL: Record<Species, string> = {
  strawberry: 'Strawberry', orange: 'Orange', lemon: 'Lemon', lime: 'Lime', apple: 'Apple', pear: 'Pear',
  peach: 'Peach', plum: 'Plum', mango: 'Mango', cherries: 'Cherries', grapes: 'Grapes', watermelon: 'Watermelon',
  pineapple: 'Pineapple', banana: 'Banana', kiwi: 'Kiwi', avocado: 'Avocado', golden: 'Golden Apple',
};

/** what it is: "Lemon" (no pet names) */
export function plushName(k: PlushKind) {
  return SPECIES_LABEL[k.species] ?? 'Plush';
}

/** for a sentence: "a lemon plushie", "an apple plushie", "a cherry plushie" */
export function aPlushie(k: PlushKind) {
  const one: Partial<Record<Species, string>> = { cherries: 'cherry', grapes: 'grape' };
  const w = one[k.species] ?? plushName(k).toLowerCase();
  return `${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w} plushie`;
}

const PETS = ['Mochi', 'Boba', 'Bean', 'Pudding', 'Dumpling', 'Biscuit', 'Sprout', 'Waffles', 'Noodle',
  'Pip', 'Marshmallow', 'Tofu', 'Button', 'Sugar', 'Bubbles', 'Cupcake', 'Pickle', 'Muffin', 'Jellybean', 'Toffee',
  'Pumpkin', 'Snuggles', 'Pebble', 'Honey', 'Nugget', 'Pancake', 'Cookie', 'Daisy', 'Fudge', 'Sunny', 'Juju'];

/** [species, weight, main colour, accent colour] */
const CATALOGUE: [Species, number, number, number][] = [
  ['apple', 2, 0xe8283a, 0x4fb848],
  ['orange', 1.8, 0xff8a1c, 0x4fb848],
  ['banana', 1.6, 0xffd93a, 0x8a6a2a],
  ['strawberry', 2, 0xf2304a, 0x4fb848],
  ['mango', 1.4, 0xffa630, 0xff5a3a],
  ['grapes', 1.3, 0x8a4fe0, 0x4fb848],
  ['watermelon', 1.4, 0xff4a5a, 0x3fa04a],
  ['pear', 1.2, 0xc8dc4a, 0x4fb848],
  ['lemon', 1.2, 0xffe03a, 0x4fb848],
  ['peach', 1.2, 0xffa478, 0xff6a6a],
  ['cherries', 1.2, 0xd81f45, 0x4fb848],
  ['plum', 0.9, 0x7a3fc8, 0x4fb848],
  ['lime', 0.9, 0x86d83a, 0x4fb848],
  ['pineapple', 1, 0xffc62e, 0x3fa04a],
  ['kiwi', 0.9, 0x9a6a3c, 0x8edc3c],
  ['avocado', 1.1, 0x3a7f34, 0xd8ec8a],
  ['golden', 0.12, 0xffc21a, 0x4fb848],
];

export function randomKind(r = Math.random): PlushKind {
  const total = CATALOGUE.reduce((s, e) => s + e[1], 0);
  let x = r() * total;
  let entry = CATALOGUE[0];
  for (const e of CATALOGUE) { x -= e[1]; if (x <= 0) { entry = e; break; } }
  return { species: entry[0], colour: '', fur: entry[2], accent: entry[3], pet: PETS[Math.floor(r() * PETS.length)] };
}

// --- materials -------------------------------------------------------------------------

/** soft-touch vinyl: satin, with a whisper of lacquer; colour comes from the vertices */
const satin = new THREE.MeshPhysicalMaterial({
  color: 0xffffff, vertexColors: true, roughness: 0.42, metalness: 0,
  clearcoat: 0.3, clearcoatRoughness: 0.35, specularIntensity: 0.5,
});
/** grapes and cherries are glossier */
const gloss = new THREE.MeshPhysicalMaterial({
  color: 0xffffff, vertexColors: true, roughness: 0.2, metalness: 0,
  clearcoat: 0.9, clearcoatRoughness: 0.12, specularIntensity: 0.7,
});
const goldMat = new THREE.MeshPhysicalMaterial({ color: 0xffc21a, metalness: 0.85, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
let pineMat: THREE.MeshPhysicalMaterial | null = null;
const pineapple = () => (pineMat ??= new THREE.MeshPhysicalMaterial({ map: lattice('#ffc62e', '#c98a14'), roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.35 }));

const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x0a0810, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1 });
const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const smileMat = new THREE.MeshStandardMaterial({ color: 0x1a1014, roughness: 0.6 });

const LEAF = 0x4fb848, STEM = 0x6e4a2a;

// --- geometry --------------------------------------------------------------------------

// smooth enough that the highlights don't show facets
const SPHERE = new THREE.SphereGeometry(1, 56, 40);
const SMALL = new THREE.SphereGeometry(1, 16, 12);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 20);
const ARC = new THREE.TorusGeometry(1, 0.16, 12, 32, Math.PI);
/** the fruit are modelled at ~12 cm; this makes them proper claw-machine size */
const PLUSH_SCALE = 1.25;
const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

type Paint = number | ((p: THREE.Vector3) => number);
const tmpC = new THREE.Color();
const tmpV = new THREE.Vector3();

/** a two-colour blend along y, from `lo` at y0 to `hi` at y1 */
const gradY = (lo: number, hi: number, y0: number, y1: number): Paint => {
  const a = new THREE.Color(lo), b = new THREE.Color(hi);
  return (p) => tmpC.copy(a).lerp(b, THREE.MathUtils.smoothstep(p.y, y0, y1)).getHex();
};

class Builder {
  parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  colliders: [number, number, number, number][] = [];

  /** add a shape; `paint` colours its vertices (for the vertex-coloured materials) */
  add(geo: THREE.BufferGeometry, mat: THREE.Material, pos: THREE.Vector3, scale: THREE.Vector3 | number, q?: THREE.Quaternion, paint?: Paint) {
    const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : scale;
    let g = geo.clone().applyMatrix4(new THREE.Matrix4().compose(pos, q ?? new THREE.Quaternion(), s));
    if (g.index) g = g.toNonIndexed();
    // keep every part's attributes the same, so they merge
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if ((mat as THREE.MeshPhysicalMaterial).vertexColors) {
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        tmpV.fromBufferAttribute(g.attributes.position, i);
        tmpC.setHex(typeof paint === 'function' ? paint(tmpV) : (paint ?? 0xffffff));
        arr[i * 3] = tmpC.r; arr[i * 3 + 1] = tmpC.g; arr[i * 3 + 2] = tmpC.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    let list = this.parts.get(mat);
    if (!list) { list = []; this.parts.set(mat, list); }
    list.push(g);
  }

  ball(paint: Paint, x: number, y: number, z: number, sx: number, sy = sx, sz = sx, q?: THREE.Quaternion, mat: THREE.Material = satin) {
    this.add(SPHERE, mat, new THREE.Vector3(x, y, z), new THREE.Vector3(sx, sy, sz), q, paint);
  }

  build(): BuiltPlush {
    const group = new THREE.Group();
    for (const [mat, geos] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      geos.forEach((g) => g.dispose());
    }
    group.scale.setScalar(PLUSH_SCALE);
    return { mesh: group, colliders: this.colliders.map(([x, y, z, r]) => [x * PLUSH_SCALE, y * PLUSH_SCALE, z * PLUSH_SCALE, r * PLUSH_SCALE] as [number, number, number, number]) };
  }
}

const euler = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const towards = (dir: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());

/** a smooth solid of revolution through [radius, y] points (bottom to top, both ends on the axis) */
const lathes = new Map<string, THREE.LatheGeometry>();
function lathe(profile: [number, number][]) {
  const key = JSON.stringify(profile);
  let g = lathes.get(key);
  if (!g) {
    const curve = new THREE.CatmullRomCurve3(profile.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'centripetal');
    const pts = curve.getPoints(64).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
    pts[0].x = 0; pts[pts.length - 1].x = 0;
    g = new THREE.LatheGeometry(pts, 72);
    g.computeVertexNormals();
    lathes.set(key, g);
  }
  return g;
}
/** the radius of a lathe profile at height y (for placing things on its surface) */
function radiusAt(profile: [number, number][], y: number) {
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
    if (y >= y0 && y <= y1) return r0 + ((y - y0) / (y1 - y0 || 1)) * (r1 - r0);
  }
  return 0;
}

// --- the face: two glossy beads and a thin smile ------------------------------------------

type Expression = 'smile' | 'happy';
function expressionFor(k: PlushKind): Expression {
  let h = 7;
  for (const ch of k.pet + k.species) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 6 === 0 ? 'happy' : 'smile';
}

/**
 * The face, centred at `at` on a surface facing `n` (usually +z). `w` is the
 * eye spacing (centre to centre), `s` the eye size.
 */
function face(b: Builder, at: THREE.Vector3, ex: Expression, w = 0.036, s = 0.0068, n = Z) {
  const q = new THREE.Quaternion().setFromUnitVectors(Z, n);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  for (const side of [-1, 1]) {
    const p = at.clone().addScaledVector(right, side * w / 2);
    if (ex === 'happy') {
      b.add(ARC, smileMat, p.clone().addScaledVector(up, -s * 0.4), s * 0.85, q);
    } else {
      b.add(SPHERE, eyeMat, p, new THREE.Vector3(s, s * 1.12, s * 0.7), q);
      b.add(SMALL, glintMat, p.clone().addScaledVector(right, -s * 0.32).addScaledVector(up, s * 0.38).addScaledVector(n, s * 0.62), s * 0.24);
    }
  }
  // the smile: a small, thin arc between and just below the eyes
  b.add(ARC, smileMat, at.clone().addScaledVector(up, -s * 0.9).addScaledVector(n, -0.0006), new THREE.Vector3(s * 0.75, s * 0.6, s * 0.6), q.clone().multiply(euler(0, 0, Math.PI)));
}

/** a leaf: a flattened, pointed ellipsoid from `base` along `dir` */
function leaf(b: Builder, base: THREE.Vector3, dir: THREE.Vector3, len: number, width = len * 0.45, color = LEAF) {
  const d = dir.clone().normalize();
  b.ball(gradY(new THREE.Color(color).multiplyScalar(0.8).getHex(), color, base.y - 0.01, base.y + len), base.x + d.x * len * 0.5, base.y + d.y * len * 0.5, base.z + d.z * len * 0.5, width * 0.5, len * 0.5, width * 0.1, towards(d));
}

function stem(b: Builder, top: THREE.Vector3, len = 0.02, r = 0.004, tilt = 0.2, color = STEM) {
  const q = euler(0, 0, tilt);
  b.add(CYL, satin, new THREE.Vector3(0, len / 2, 0).applyQuaternion(q).add(top), new THREE.Vector3(r, len, r), q, color);
  return new THREE.Vector3(0, len, 0).applyQuaternion(q).add(top);
}

/** where the front of a lathe is at height y */
const frontOf = (prof: [number, number][], y: number, zScale = 1) => new THREE.Vector3(0, y, radiusAt(prof, y) * zScale);

// --- the fruit ----------------------------------------------------------------------------

const APPLE: [number, number][] = [[0, -0.046], [0.009, -0.052], [0.022, -0.054], [0.037, -0.048], [0.05, -0.032], [0.058, -0.01], [0.06, 0.012], [0.056, 0.032], [0.044, 0.047], [0.027, 0.052], [0.012, 0.046], [0, 0.04]];
const PEAR: [number, number][] = [[0, -0.056], [0.026, -0.058], [0.05, -0.046], [0.059, -0.02], [0.053, 0.006], [0.038, 0.026], [0.028, 0.046], [0.022, 0.062], [0.012, 0.072], [0, 0.074]];
const STRAWBERRY: [number, number][] = [[0, -0.062], [0.012, -0.058], [0.03, -0.04], [0.048, -0.012], [0.057, 0.012], [0.053, 0.03], [0.036, 0.043], [0.012, 0.047], [0, 0.046]];
const MANGO: [number, number][] = [[0, -0.062], [0.03, -0.057], [0.05, -0.032], [0.057, 0], [0.053, 0.03], [0.036, 0.056], [0.012, 0.066], [0, 0.066]];
const LEMON: [number, number][] = [[0, -0.078], [0.009, -0.072], [0.024, -0.062], [0.045, -0.04], [0.055, -0.012], [0.055, 0.012], [0.045, 0.04], [0.024, 0.062], [0.009, 0.072], [0, 0.078]];
const AVOCADO: [number, number][] = [[0, -0.06], [0.036, -0.057], [0.057, -0.036], [0.059, -0.01], [0.047, 0.018], [0.034, 0.04], [0.027, 0.058], [0.012, 0.069], [0, 0.069]];

export function buildPlush(k: PlushKind): BuiltPlush {
  const b = new Builder();
  const ex = expressionFor(k);
  const O = new THREE.Vector3();

  switch (k.species) {
    case 'apple':
    case 'golden': {
      const gold = k.species === 'golden';
      b.add(lathe(APPLE), gold ? goldMat : satin, O, 1, undefined, gradY(0xb8142a, 0xff4a4a, -0.05, 0.05));
      b.colliders.push([0, 0, 0, 0.058]);
      const tip = stem(b, new THREE.Vector3(0, 0.036, 0), 0.026, 0.0042, 0.18);
      leaf(b, tip.clone().add(new THREE.Vector3(-0.002, -0.01, 0)), new THREE.Vector3(-1, 0.35, 0.3), 0.04, 0.024);
      face(b, frontOf(APPLE, -0.006).add(new THREE.Vector3(0, 0, -0.0015)), ex, 0.04, 0.0078);
      break;
    }
    case 'pear': {
      b.add(lathe(PEAR), satin, O, 1, undefined, gradY(0xb0cc38, 0xe8e45a, -0.05, 0.06));
      b.colliders.push([0, -0.02, 0, 0.055], [0, 0.034, 0, 0.034]);
      const tip = stem(b, new THREE.Vector3(0, 0.072, 0), 0.02, 0.004, -0.3);
      leaf(b, tip.clone().add(new THREE.Vector3(0, -0.008, 0)), new THREE.Vector3(1, 0.4, 0.2), 0.036, 0.02);
      face(b, frontOf(PEAR, -0.016).add(new THREE.Vector3(0, 0, -0.0015)), ex, 0.036, 0.0072);
      break;
    }
    case 'mango': {
      // a mango leans: tilt the lathe, squash it front to back, yellow blushing to red-orange
      const q = euler(0, 0, -0.35);
      b.add(lathe(MANGO), satin, O, new THREE.Vector3(0.9, 1, 0.72), q, (p) => {
        const t = THREE.MathUtils.smoothstep(p.x * 0.8 + p.y, -0.04, 0.07);
        return tmpC.set(0xffc23a).lerp(new THREE.Color(0xff6a2a), t).getHex();
      });
      b.colliders.push([0.012, -0.022, 0, 0.044], [-0.012, 0.024, 0, 0.04]);
      stem(b, new THREE.Vector3(-0.022, 0.06, 0), 0.012, 0.0035, 0.3);
      face(b, new THREE.Vector3(0.004, -0.004, 0.04), ex, 0.032, 0.0066);
      break;
    }
    case 'strawberry': {
      b.add(lathe(STRAWBERRY), satin, O, new THREE.Vector3(1, 1, 0.94), undefined, gradY(0xd01c38, 0xff3a52, -0.06, 0.03));
      b.colliders.push([0, 0.012, 0, 0.052], [0, -0.03, 0, 0.034]);
      // seeds, set into the skin in an even spiral, not on the face
      const N = 64;
      for (let i = 0; i < N; i++) {
        const y = 0.034 - (i / (N - 1)) * 0.088;
        const ax = ((i * 2.399963) % (Math.PI * 2)) - Math.PI;
        if (Math.abs(ax) < 0.8 && y > -0.032 && y < 0.024) continue;
        const r = radiusAt(STRAWBERRY, y) * 0.985;
        const n = new THREE.Vector3(Math.sin(ax), 0.3, Math.cos(ax)).normalize();
        b.add(SMALL, satin, new THREE.Vector3(Math.sin(ax) * r, y, Math.cos(ax) * r * 0.94), new THREE.Vector3(0.0018, 0.003, 0.0012), towards(n), 0xffe28a);
      }
      // a leafy star cap and a stem
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.2;
        leaf(b, new THREE.Vector3(0, 0.045, 0), new THREE.Vector3(Math.cos(a), -0.15, Math.sin(a)), 0.03, 0.017);
      }
      b.ball(LEAF, 0, 0.047, 0, 0.012, 0.005, 0.012);
      stem(b, new THREE.Vector3(0, 0.049, 0), 0.012, 0.0035, 0.2, 0x3f9a3a);
      face(b, frontOf(STRAWBERRY, -0.004, 0.94).add(new THREE.Vector3(0, 0, -0.0012)), ex, 0.034, 0.0068);
      break;
    }
    case 'orange':
    case 'lime':
    case 'peach':
    case 'plum': {
      const sp = k.species;
      const dims: Record<string, [number, number, number]> = {
        orange: [0.062, 0.058, 0.062], lime: [0.054, 0.05, 0.052], peach: [0.06, 0.058, 0.058],
        plum: [0.05, 0.058, 0.05],
      };
      const [rx, ry, rz] = dims[sp];
      const paint: Paint = sp === 'orange' ? gradY(0xf06a10, 0xff9a26, -0.06, 0.05)
        : sp === 'lime' ? gradY(0x5fb02a, 0x9ae044, -0.05, 0.05)
        : sp === 'peach' ? (p) => tmpC.set(0xffc08a).lerp(new THREE.Color(0xff6a5a), THREE.MathUtils.smoothstep(p.x + p.y * 0.5, -0.02, 0.06)).getHex()
        : gradY(0x5a2aa0, 0x9a5ae0, -0.05, 0.06);
      b.ball(paint, 0, 0, 0, rx, ry, rz);
      b.colliders.push(rx > ry * 1.15 ? [-0.016, 0, 0, ry] : [0, 0, 0, Math.min(rx, ry)]);
      if (rx > ry * 1.15) b.colliders.push([0.016, 0, 0, ry]);
      if (sp === 'orange') {
        // the little green star where the stem was
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          leaf(b, new THREE.Vector3(0, ry * 0.98, 0), new THREE.Vector3(Math.cos(a), 0.05, Math.sin(a)), 0.016, 0.01);
        }
        stem(b, new THREE.Vector3(0, ry * 0.98, 0), 0.008, 0.0032, 0, 0x5a8a30);
      } else if (sp === 'peach' || sp === 'plum') {
        const tip = stem(b, new THREE.Vector3(0, ry * 0.97, 0), 0.016, 0.0038, 0.25);
        if (sp === 'peach') leaf(b, tip.clone().add(new THREE.Vector3(0, -0.006, 0)), new THREE.Vector3(1, 0.4, 0.3), 0.036, 0.02);
      } else {
        b.ball(0x4a8a20, 0, ry * 0.98, 0, 0.006, 0.003, 0.006);
      }
      face(b, new THREE.Vector3(0, -0.006, rz * 0.985), ex, 0.036, 0.0072);
      break;
    }
    case 'kiwi': {
      // a cut half: fuzzy-brown oval behind, bright green flesh in front, a pale core and a ring of seeds
      b.ball(gradY(0x6a4626, 0x9a6c40, -0.05, 0.05), 0, 0, -0.012, 0.058, 0.05, 0.03);
      b.ball((p) => {
        const r = Math.hypot(p.x / 0.054, p.y / 0.046);
        return tmpC.set(0xfaf6d0).lerp(new THREE.Color(0x8ad83a), THREE.MathUtils.smoothstep(r, 0.18, 0.4)).lerp(new THREE.Color(0x5aa828), THREE.MathUtils.smoothstep(r, 0.8, 1)).getHex();
      }, 0, 0, 0.012, 0.054, 0.046, 0.012);
      const N = 16;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        if (Math.abs(Math.sin(a)) > 0.5 && Math.cos(a) * 0 === 0 && Math.sin(a) > 0.5) continue; // keep the eyes clear
        b.add(SMALL, eyeMat, new THREE.Vector3(Math.cos(a) * 0.03, Math.sin(a) * 0.025 - 0.004, 0.0225), new THREE.Vector3(0.0022, 0.0034, 0.0012), euler(0, 0, a + Math.PI / 2));
      }
      b.colliders.push([-0.016, 0, 0, 0.048], [0.016, 0, 0, 0.048]);
      face(b, new THREE.Vector3(0, 0.002, 0.0245), ex, 0.03, 0.0064);
      break;
    }
    case 'lemon': {
      b.add(lathe(LEMON), satin, O, new THREE.Vector3(1, 1, 0.98), euler(0, 0, Math.PI / 2), gradY(0xf0c81a, 0xfff060, -0.05, 0.05));
      b.colliders.push([-0.022, 0, 0, 0.052], [0.022, 0, 0, 0.052]);
      leaf(b, new THREE.Vector3(0.05, 0.022, 0), new THREE.Vector3(0.6, 0.8, 0.1), 0.032, 0.018);
      face(b, new THREE.Vector3(0, -0.004, 0.053), ex, 0.036, 0.0072);
      break;
    }
    case 'avocado': {
      // a half avocado: dark skin behind, pale flesh in front, the stone as a round belly
      b.add(lathe(AVOCADO), satin, new THREE.Vector3(0, 0, -0.008), new THREE.Vector3(1, 1, 0.6), undefined, gradY(0x2a6a2a, 0x4a9a3a, -0.06, 0.06));
      b.add(lathe(AVOCADO), satin, new THREE.Vector3(0, 0.001, 0.014), new THREE.Vector3(0.88, 0.93, 0.2), undefined, (p) => {
        // yellow-green flesh going greener towards the skin
        const edge = THREE.MathUtils.smoothstep(Math.hypot(p.x / 0.05, (p.y + 0.004) / 0.06), 0.55, 1);
        return tmpC.set(0xf0f4a0).lerp(new THREE.Color(0x9acc4a), edge).getHex();
      });
      b.ball(gradY(0x6a3a1a, 0xa0602e, -0.05, -0.01), 0, -0.024, 0.024, 0.023, 0.023, 0.014);
      b.colliders.push([0, -0.018, 0, 0.05], [0, 0.03, 0, 0.034]);
      face(b, new THREE.Vector3(0, 0.022, 0.027), ex, 0.03, 0.0064);
      break;
    }
    case 'cherries': {
      const tops: THREE.Vector3[] = [];
      for (const s of [-1, 1]) {
        const c = new THREE.Vector3(s * 0.037, -0.02, s * 0.004);
        b.ball(gradY(0x9a0a2a, 0xe8203f, c.y - 0.04, c.y + 0.04), c.x, c.y, c.z, 0.04, 0.038, 0.039, undefined, gloss);
        b.colliders.push([c.x, c.y, c.z, 0.038]);
        face(b, new THREE.Vector3(c.x, c.y - 0.004, c.z + 0.038), ex, 0.026, 0.006);
        tops.push(new THREE.Vector3(c.x, c.y + 0.035, c.z));
      }
      const join = new THREE.Vector3(0.004, 0.062, -0.006);
      for (const t of tops) {
        const d = join.clone().sub(t);
        b.add(CYL, satin, t.clone().add(join).multiplyScalar(0.5), new THREE.Vector3(0.003, d.length(), 0.003), towards(d), 0x5a8a30);
      }
      leaf(b, join, new THREE.Vector3(1, 0.3, -0.2), 0.04, 0.022);
      break;
    }
    case 'grapes': {
      // a little pyramid of glossy grapes; the plump one at the front wears the face
      const rr = 0.024;
      const paint = gradY(0x5a2aa8, 0x9a5ef0, -0.05, 0.05);
      const spots: [number, number, number][] = [
        [-0.03, 0.03, -0.012], [0, 0.034, -0.016], [0.03, 0.03, -0.012], [-0.044, 0.008, -0.02], [0.044, 0.008, -0.02],
        [-0.024, 0.0, 0.004], [0.024, 0.0, 0.004], [-0.012, -0.03, -0.004], [0.012, -0.03, -0.004], [0, -0.052, -0.008],
        [0, 0.012, -0.034], [-0.02, -0.014, -0.03], [0.02, -0.014, -0.03],
      ];
      for (const [x, y, z] of spots) b.ball(paint, x, y, z, rr, rr * 1.05, rr, undefined, gloss);
      const fg = new THREE.Vector3(0, 0.01, 0.02);
      b.ball(paint, fg.x, fg.y, fg.z, 0.03, 0.031, 0.03, undefined, gloss);
      b.colliders.push([0, 0.022, -0.01, 0.045], [0, -0.03, -0.006, 0.032]);
      const t = stem(b, new THREE.Vector3(0, 0.056, -0.012), 0.016, 0.0035, -0.2, 0x5a8a30);
      leaf(b, t.clone().add(new THREE.Vector3(0, -0.006, 0)), new THREE.Vector3(1, 0.5, 0.1), 0.038, 0.026);
      face(b, new THREE.Vector3(0, 0.008, 0.0496), ex, 0.026, 0.0062);
      break;
    }
    case 'watermelon': {
      // a wedge: red flesh with black seeds, a pale band, then the green rind along the curve
      const d = 0.036;
      const ext = (shape: THREE.Shape, depth: number, bevel: number) => {
        const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 6, curveSegments: 40 });
        g.translate(0, 0, -depth / 2);
        g.computeVertexNormals();
        return g;
      };
      const wedge = new THREE.Shape();
      wedge.moveTo(0, 0.058);
      wedge.lineTo(0.064, -0.03);
      wedge.quadraticCurveTo(0, -0.06, -0.064, -0.03);
      wedge.closePath();
      b.add(ext(wedge, d, 0.008), satin, O, 1, undefined, 0xff4054);
      // the rind: bands hugging the curved edge
      const band = (w0: number, y0: number, sag0: number, w1: number, y1: number, sag1: number) => {
        const s = new THREE.Shape();
        s.moveTo(w0, y0);
        s.quadraticCurveTo(0, y0 - sag0, -w0, y0);
        s.lineTo(-w1, y1);
        s.quadraticCurveTo(0, y1 - sag1, w1, y1);
        s.closePath();
        return s;
      };
      b.add(ext(band(0.066, -0.031, 0.03, 0.07, -0.038, 0.032), d - 0.002, 0.008), satin, O, 1, undefined, 0xd8f4a8);
      b.add(ext(band(0.07, -0.038, 0.032, 0.074, -0.046, 0.034), d - 0.004, 0.008), satin, O, 1, undefined, (p) => (Math.abs(p.z) > 0.016 ? 0x2f8a3a : 0x3fa04a));
      b.colliders.push([0, 0.012, 0, 0.03], [-0.034, -0.026, 0, 0.026], [0.034, -0.026, 0, 0.026], [0, -0.036, 0, 0.028]);
      // seeds on both faces, around the face
      const fz = d / 2 + 0.008;
      for (const [x, y] of [[-0.03, -0.012], [0.03, -0.012], [-0.012, -0.034], [0.012, -0.034], [-0.046, -0.028], [0.046, -0.028], [0, 0.036], [-0.016, 0.02], [0.016, 0.02]] as [number, number][]) {
        for (const zs of [1, -1]) b.add(SMALL, eyeMat, new THREE.Vector3(x, y, fz * zs), new THREE.Vector3(0.0028, 0.0042, 0.0012), euler(0, 0, x * 6));
      }
      face(b, new THREE.Vector3(0, 0.0, fz), ex, 0.032, 0.007);
      break;
    }
    case 'pineapple': {
      b.add(SPHERE, pineapple(), new THREE.Vector3(0, -0.008, 0), new THREE.Vector3(0.05, 0.064, 0.05));
      b.colliders.push([0, -0.025, 0, 0.049], [0, 0.015, 0, 0.046]);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const up = 0.55 + (i % 3) * 0.3;
        leaf(b, new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(Math.cos(a) * 0.45, up * 1.4, Math.sin(a) * 0.45), 0.034 + (i % 3) * 0.01, 0.014, 0x3fa04a);
      }
      leaf(b, new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(0, 1, 0), 0.05, 0.016, 0x3fa04a);
      face(b, new THREE.Vector3(0, -0.012, 0.0495), ex, 0.032, 0.0068);
      break;
    }
    case 'banana': {
      b.add(bananaGeo(), satin, O, 1, undefined, (p) => {
        if (p.x < -0.066) return 0x4a3018;                                         // the dark blossom end
        const t = THREE.MathUtils.smoothstep(p.x, 0.04, 0.075);                   // greening towards the stalk
        return tmpC.set(0xffd93a).lerp(new THREE.Color(0xb8c83a), t).getHex();
      });
      b.add(CYL, satin, new THREE.Vector3(0.078, 0.034, 0), new THREE.Vector3(0.0062, 0.024, 0.0062), euler(0, 0, -0.75), (p) => (p.y > 0.04 ? 0x6a5228 : 0x9aaa3a));
      b.colliders.push([-0.042, 0.006, 0, 0.026], [0, -0.008, 0, 0.032], [0.042, 0.006, 0, 0.026]);
      face(b, new THREE.Vector3(0, -0.012, 0.031), ex, 0.03, 0.0064);
      break;
    }
  }
  return b.build();
}

/** a banana: a softly five-sided tube, fattest in the middle, curving up at both ends */
let banana: THREE.BufferGeometry | null = null;
function bananaGeo() {
  if (banana) return banana;
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.072, 0.024, 0), new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0.074, 0.03, 0));
  const TS = 72, RS = 40;
  const g = new THREE.TubeGeometry(curve, TS, 1, RS, false);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let j = 0; j <= TS; j++) {
    const t = j / TS;
    const c = curve.getPointAt(t);
    const r = 0.033 * Math.pow(Math.sin(Math.PI * Math.min(0.985, Math.max(0.015, t))), 0.5);
    for (let k = 0; k <= RS; k++) {
      const i = j * (RS + 1) + k;
      const a = (k / RS) * Math.PI * 2;
      const ridge = 1 + 0.06 * Math.cos(a * 5);  // the soft edges a banana has
      v.fromBufferAttribute(pos, i).sub(c).multiplyScalar(r * ridge).add(c);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return (banana = g);
}

/**
 * A plush's visual: position, then a squash/stretch in world space (so it
 * always flattens against the floor or the prongs, however it's lying), then
 * the body's rotation. The squash is a damped spring kicked by impacts.
 */
export class PlushView {
  readonly root = new THREE.Group();
  private squashNode = new THREE.Group();
  private rotNode = new THREE.Group();
  /** squash amount (+ = flattened vertically, - = squeezed from the sides) and its velocity */
  private s = 0;
  private v = 0;
  /** where the spring settles: 0 at rest, set while it is being squeezed */
  target = 0;

  constructor(readonly kind: PlushKind, readonly built: BuiltPlush) {
    this.rotNode.add(built.mesh);
    this.squashNode.add(this.rotNode);
    this.root.add(this.squashNode);
  }

  /** a bump: `a` = how hard (m/s change), positive flattens, negative pinches */
  kick(a: number) { this.v += a * 1.2; }

  update(pos: { x: number; y: number; z: number }, rot: { x: number; y: number; z: number; w: number }, dt: number) {
    this.root.position.set(pos.x, pos.y, pos.z);
    this.rotNode.quaternion.set(rot.x, rot.y, rot.z, rot.w);
    // a firm squishy toy: it gives a little and eases back, no jelly wobble
    const k = 320, c = 2 * Math.sqrt(320);
    this.v += (-(this.s - this.target) * k - this.v * c) * dt;
    this.s += this.v * dt;
    this.s = Math.max(-0.05, Math.min(0.05, this.s));
    const sy = 1 - this.s;
    const sxz = 1 / Math.sqrt(Math.max(0.5, sy)); // keep the volume
    this.squashNode.scale.set(sxz, sy, sxz);
  }
}
