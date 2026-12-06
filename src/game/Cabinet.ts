/**
 * One wide claw machine: a glossy candy-painted base (yours is mint) with four
 * control stations and four prize doors, the glass box with neon edge strips,
 * the wallpapered back, the felt prize bed with four chutes along its front,
 * and a slim roof cap (the name lives in the menus, not on the machine).
 *
 * `boxes` lists the static colliders (bed, glass, chute walls, shafts, roof)
 * for the machine you play; the neighbouring machines are scenery only.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  BED_Y, CAB_D, CAB_H, CAB_W, CHUTE_W, CHUTE_WALL_H, GANTRY_Y, GLASS_TOP, HX, HZ, LANES, PLAYER_COLOURS, chute, laneX,
} from './consts';
import { deckTexture, doorTexture, dotWall, feltMaps } from './textures';

export interface Box { x: number; y: number; z: number; hx: number; hy: number; hz: number }

const css = (n: number) => '#' + n.toString(16).padStart(6, '0');

let felt: ReturnType<typeof feltMaps> | null = null;

export class Cabinet {
  /** shared clock for the wall's shimmer (World ticks it) */
  static readonly time = { value: 0 };
  readonly group = new THREE.Group();
  readonly boxes: Box[] = [];
  /** per lane: the joystick (tilts with input), drop button (presses) and prize flap (swings open) */
  readonly joysticks: THREE.Group[] = [];
  readonly buttons: THREE.Mesh[] = [];
  readonly flaps: THREE.Group[] = [];
  readonly lights: THREE.Light[] = [];

  constructor(readonly accent: number, mine: boolean, paintColour = 0x8fe5c9) {
    const g = this.group;
    felt ??= feltMaps();

    // glossy candy paint, with a darker trim of the same hue
    // moulded ABS plastic: glossy, with a clear lacquer on top
    const paint = new THREE.MeshPhysicalMaterial({ color: paintColour, roughness: 0.26, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.06, specularIntensity: 0.7 });
    const trim = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(paintColour).multiplyScalar(0.22), roughness: 0.3, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.1 });
    const blackPlastic = new THREE.MeshPhysicalMaterial({ color: 0x0c0b12, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 });
    const neonMat = (c: number, k = 2.4) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k });
    const neon = neonMat(accent);
    const cyanTube = neonMat(0x3ff5e0, 3);
    // pink is only ~40% as bright as cyan at the same strength: give it more, so both glow alike
    const pinkTube = neonMat(0xff3fae, 6.5);
    const chrome = new THREE.MeshStandardMaterial({ color: 0xe4e8f0, metalness: 1, roughness: 0.1 });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, transparent: true, opacity: 0.04, roughness: 0.02, metalness: 0,
      clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false, side: THREE.DoubleSide,
    });
    const acrylic = new THREE.MeshPhysicalMaterial({
      color: 0xdff4ff, transparent: true, opacity: 0.22, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide,
    });
    const fm = felt.map.clone(); fm.repeat.set(5 * HX / 0.8, 3); fm.needsUpdate = true;
    const fb = felt.bump.clone(); fb.repeat.set(5 * HX / 0.8, 3); fb.needsUpdate = true;
    const bedMat = new THREE.MeshStandardMaterial({ color: 0x6a45e0, roughness: 1, map: fm, bumpMap: fb, bumpScale: 1.5 });

    const box = (w: number, h: number, d: number, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number, shadow = true, parent: THREE.Object3D = g) => {
      // moulded parts have rounded edges that catch the light (multi-material boxes keep sharp faces)
      const r = Math.min(0.012, Math.min(w, h, d) * 0.3);
      const geo = Array.isArray(mat) || r < 0.0015 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 3, r);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = shadow; m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const solid = (b: Box) => this.boxes.push(b);

    // --- base -----------------------------------------------------------------------
    const baseH = BED_Y - 0.03;
    box(CAB_W, baseH, CAB_D, paint, 0, baseH / 2, 0);
    box(CAB_W + 0.01, 0.06, CAB_D + 0.01, blackPlastic, 0, 0.03, 0); // kick plate
    box(CAB_W + 0.004, 0.012, 0.004, neon, 0, baseH - 0.02, CAB_D / 2 + 0.002, false);
    // the control deck: a sloped shelf along the front, one station per lane
    const deck = new THREE.Group();
    deck.position.set(0, baseH + 0.015, CAB_D / 2 + 0.08);
    deck.rotation.x = 0.2;
    g.add(deck);
    box(CAB_W, 0.05, 0.2, trim, 0, 0, 0, true, deck);
    const shaftMatJ = chrome;
    const lathe = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 40);
    const BEZEL_GEO = lathe([[0.0272, -0.004], [0.0272, 0.004], [0.0285, 0.0064], [0.032, 0.0076], [0.037, 0.0068], [0.0402, 0.0038], [0.0412, 0], [0.0412, -0.006]]);
    const WELL_GEO = new THREE.CylinderGeometry(0.0273, 0.0273, 0.004, 40);
    const CAP_GEO = lathe([[0, 0.0095], [0.01, 0.009], [0.017, 0.0076], [0.022, 0.0055], [0.0252, 0.0025], [0.0262, -0.0005], [0.0262, -0.009], [0, -0.009]]);
    const bezelMat = new THREE.MeshPhysicalMaterial({ color: 0x1c1a26, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 });
    const wellMat = new THREE.MeshStandardMaterial({ color: 0x020205, roughness: 0.9 });
    for (let i = 0; i < LANES; i++) {
      const col = PLAYER_COLOURS[i];
      const cx = laneX(i);
      // printed panel for this station
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.17), new THREE.MeshPhysicalMaterial({ map: deckTexture(css(col)), roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 }));
      plate.rotation.x = -Math.PI / 2;
      plate.position.set(cx, 0.0255, 0);
      deck.add(plate);
      // joystick: chrome washer, black shaft, a ball top in the player's colour
      const js = new THREE.Group();
      js.position.set(cx - 0.065, 0.026, -0.01);
      deck.add(js);
      const washer = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.006, 24), chrome);
      washer.position.copy(js.position);
      deck.add(washer);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.075, 12), shaftMatJ);
      shaft.position.y = 0.037;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.021, 24, 16), new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 1 }));
      ball.position.y = 0.078;
      shaft.castShadow = ball.castShadow = true;
      js.add(shaft, ball);
      this.joysticks.push(js);
      // the drop button: an arcade push button, a glossy black bezel ring around a dark well, and a domed candy cap
      const bx = cx + 0.065, bz = -0.01;
      const bezel = new THREE.Mesh(BEZEL_GEO, bezelMat);
      bezel.position.set(bx, 0.03, bz);
      bezel.castShadow = true; bezel.receiveShadow = true;
      deck.add(bezel);
      const well = new THREE.Mesh(WELL_GEO, wellMat);
      well.position.set(bx, 0.026, bz);
      deck.add(well);
      const btn = new THREE.Mesh(CAP_GEO, new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 0.22, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 1 }));
      btn.position.set(bx, 0.04, bz);
      btn.castShadow = true;
      deck.add(btn);
      this.buttons.push(btn);
      // prize door under this lane's chute: dark recess, round neon ring, hinged flap
      const doorY = 0.4;
      box(0.17, 0.17, 0.01, new THREE.MeshStandardMaterial({ color: 0x05060f, roughness: 1 }), cx, doorY, CAB_D / 2 + 0.001, false);
      const flap = new THREE.Group();
      flap.position.set(cx, doorY + 0.08, CAB_D / 2 + 0.012);
      g.add(flap);
      const fl = box(0.155, 0.15, 0.008, [trim, trim, trim, trim, new THREE.MeshStandardMaterial({ map: doorTexture(), roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.08 }), trim], 0, -0.075, 0, false, flap);
      fl.castShadow = false;
      this.flaps.push(flap);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.006, 8, 48), neonMat(col, 2.2));
      ring.position.set(cx, doorY, CAB_D / 2 + 0.006);
      g.add(ring);
    }
    // coin slots, one each side of the middle
    for (const x of [-0.04, 0.04]) {
      box(0.05, 0.08, 0.006, chrome, x, baseH - 0.2, CAB_D / 2 + 0.004, false);
      box(0.005, 0.035, 0.004, new THREE.MeshBasicMaterial({ color: 0xff5544 }), x, baseH - 0.19, CAB_D / 2 + 0.008, false);
    }

    // --- prize bed: one back strip, then felt between the four chute holes ----------------
    const bedT = 0.04, bedY = BED_Y - bedT / 2;
    const bedPiece = (x0: number, x1: number, z0: number, z1: number) => {
      if (x1 - x0 < 1e-4 || z1 - z0 < 1e-4) return;
      box(x1 - x0, bedT, z1 - z0, bedMat, (x0 + x1) / 2, bedY, (z0 + z1) / 2);
      solid({ x: (x0 + x1) / 2, y: bedY, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: bedT / 2, hz: (z1 - z0) / 2 });
    };
    const cz0 = HZ - CHUTE_W;
    bedPiece(-HX, HX, -HZ, cz0);
    let x = -HX;
    for (let i = 0; i < LANES; i++) {
      const c = chute(i);
      bedPiece(x, c.x0, cz0, HZ);
      x = c.x1;
    }
    bedPiece(x, HX, cz0, HZ);
    // chute walls: clear acrylic with a neon lip in the lane's colour, round three sides
    const cw = 0.006;
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0x0a0b18, roughness: 1, side: THREE.BackSide });
    const shaftH = BED_Y - 0.32;
    for (let i = 0; i < LANES; i++) {
      const c = chute(i);
      const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
      const lip = neonMat(PLAYER_COLOURS[i], 2.2);
      const walls = [
        { x: cx, z: c.z0, w: CHUTE_W, d: cw },
        { x: c.x0, z: cz, w: cw, d: CHUTE_W },
        { x: c.x1, z: cz, w: cw, d: CHUTE_W },
      ];
      for (const w of walls) {
        box(w.w, CHUTE_WALL_H, w.d, acrylic, w.x, BED_Y + CHUTE_WALL_H / 2, w.z, false);
        box(Math.max(w.w, 0.008), 0.006, Math.max(w.d, 0.008), lip, w.x, BED_Y + CHUTE_WALL_H, w.z, false);
        solid({ x: w.x, y: BED_Y + CHUTE_WALL_H / 2, z: w.z, hx: Math.max(w.w, 0.012) / 2, hy: CHUTE_WALL_H / 2, hz: Math.max(w.d, 0.012) / 2 });
      }
      // the dark shaft a prize drops down
      const sh = new THREE.Mesh(new THREE.BoxGeometry(CHUTE_W, shaftH, CHUTE_W), shaftMat);
      sh.position.set(cx, BED_Y - shaftH / 2, cz);
      g.add(sh);
      // the base's top runs under the hole: cover it so the chute reads as a deep, dark drop
      const pit = new THREE.Mesh(new THREE.PlaneGeometry(CHUTE_W, CHUTE_W), new THREE.MeshBasicMaterial({ color: 0x020205 }));
      pit.rotation.x = -Math.PI / 2;
      pit.position.set(cx, BED_Y - 0.028, cz);
      g.add(pit);
      const hy = shaftH / 2, ym = BED_Y - hy, h = CHUTE_W / 2;
      solid({ x: c.x0 - 0.01, y: ym, z: cz, hx: 0.01, hy, hz: h });
      solid({ x: c.x1 + 0.01, y: ym, z: cz, hx: 0.01, hy, hz: h });
      solid({ x: cx, y: ym, z: c.z0 - 0.01, hx: h, hy, hz: 0.01 });
      solid({ x: cx, y: ym, z: c.z1 + 0.01, hx: h, hy, hz: 0.01 });
      solid({ x: cx, y: 0.3, z: cz, hx: h, hy: 0.02, hz: h });
    }

    // --- glass box -------------------------------------------------------------------
    const glassH = GLASS_TOP - BED_Y;
    const gy = BED_Y + glassH / 2;
    const dots = dotWall(HX * 2, glassH);
    const backMat = new THREE.MeshStandardMaterial({ map: dots.map, emissive: 0xffffff, emissiveMap: dots.emissive, emissiveIntensity: 0.75, roughness: 0.55 });
    // attract mode: every dot cycles mint -> pink -> yellow -> lilac, each a little behind its neighbour,
    // so bands of colour sweep across the wall in a seamless loop (with a soft shimmer on top)
    const pal = [0x5ff3c8, 0xff6fb5, 0xffd76a, 0xb99aff].map((c) => new THREE.Color(c));
    backMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = Cabinet.time;
      sh.uniforms.uGrid = { value: dots.grid };
      sh.uniforms.uPal = { value: pal };
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec2 uGrid;\nuniform vec3 uPal[4];')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    vec2 cell = vec2(floor(vEmissiveMapUv.x * uGrid.x), floor((1.0 - vEmissiveMapUv.y) * uGrid.y));
    float m = max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b));
    float k = fract(uTime * 0.1 - cell.x * 0.03 - cell.y * 0.018) * 4.0;
    int i = int(k);
    float f = smoothstep(0.0, 1.0, fract(k));
    vec3 a = i == 0 ? uPal[0] : i == 1 ? uPal[1] : i == 2 ? uPal[2] : uPal[3];
    vec3 b = i == 0 ? uPal[1] : i == 1 ? uPal[2] : i == 2 ? uPal[3] : uPal[0];
    float shimmer = 0.75 + 0.35 * pow(0.5 + 0.5 * sin(uTime * 1.6 - (vEmissiveMapUv.x * 9.0 + vEmissiveMapUv.y * 3.0)), 3.0);
    totalEmissiveRadiance = mix(a, b, f) * m * shimmer;
  }`);
    };
    const back = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, glassH), backMat);
    back.position.set(0, gy, -HZ);
    back.receiveShadow = true;
    g.add(back);
    const sideMat = new THREE.MeshPhysicalMaterial({ color: 0x0c0a18, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.2 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(HZ * 2, glassH), sideMat);
      p.position.set(s * HX, gy, 0);
      p.rotation.y = -s * Math.PI / 2;
      p.receiveShadow = true;
      g.add(p);
    }
    const front = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, glassH), glass);
    front.position.set(0, gy, HZ + 0.004);
    front.renderOrder = 10;
    g.add(front);
    const t = 0.03;
    solid({ x: 0, y: gy, z: HZ + t, hx: HX + 2 * t, hy: glassH / 2, hz: t });
    solid({ x: 0, y: gy, z: -HZ - t, hx: HX + 2 * t, hy: glassH / 2, hz: t });
    solid({ x: HX + t, y: gy, z: 0, hx: t, hy: glassH / 2, hz: HZ + 2 * t });
    solid({ x: -HX - t, y: gy, z: 0, hx: t, hy: glassH / 2, hz: HZ + 2 * t });
    solid({ x: 0, y: GLASS_TOP + t, z: 0, hx: HX + 2 * t, hy: t, hz: HZ + 2 * t });
    // corner posts and neon strips facing the player
    const postW = 0.045;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const px = sx * (HX + postW / 2), pz = sz * (HZ + postW / 2);
      box(postW, glassH, postW, trim, px, gy, pz);
      // neon tubes up every corner: cyan on the left, magenta on the right
      const tube = sx < 0 ? cyanTube : pinkTube;
      const tm = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, glassH - 0.02, 10), tube);
      tm.position.set(px - sx * (postW / 2 + 0.006), gy, pz - sz * (postW / 2 + 0.006));
      g.add(tm);
    }
    for (const s of [-1, 1]) box(0.012, glassH, CAB_D - 0.02, paint, s * (CAB_W / 2 - 0.006), gy, 0);
    box(CAB_W, glassH, 0.012, paint, 0, gy, -CAB_D / 2 + 0.006);
    box(CAB_W, 0.03, CAB_D / 2 - HZ, trim, 0, BED_Y - 0.015, (CAB_D / 2 + HZ) / 2);

    // --- roof cap and light panel ----------------------------------------------------------
    const roofH = CAB_H - GLASS_TOP;
    box(CAB_W, roofH, CAB_D, paint, 0, GLASS_TOP + roofH / 2, 0, false);
    box(CAB_W + 0.004, 0.01, 0.004, neon, 0, GLASS_TOP + 0.005, CAB_D / 2 + 0.003, false);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(HX * 1.8, HZ * 1.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff2f6).multiplyScalar(1.1) }));
    panel.rotation.x = Math.PI / 2;
    panel.position.set(0, GLASS_TOP - 0.004, 0);
    g.add(panel);
    // gantry rails front and back, full width
    for (const s of [-1, 1]) box(HX * 2, 0.012, 0.016, chrome, 0, GANTRY_Y + 0.045, s * (HZ - 0.03), false);

    // --- light ---------------------------------------------------------------------------
  }
}
