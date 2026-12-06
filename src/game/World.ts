/**
 * Renderer, scene, camera and the arcade hall: your (mint) claw machine in the
 * middle, a neighbour either side, the same dark carpet and soft neon as the
 * rest of the Workmates arcade (Hoopmates is just down the row).
 *
 * Lighting: filmic tone mapping, an environment map for the glass, chrome and
 * the plushies' sheen, a little bloom for the neon. Inside your machine an
 * overhead LED panel shines straight down and casts soft shadows, so each
 * claw's shadow sits right under it: that's how you judge where it'll land.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ACCENTS, BED_Y, CAB_H, CAB_PITCH, CAB_W, CAMERA, GLASS_TOP, HX, HZ, PAINTS } from './consts';
import { Cabinet } from './Cabinet';
import { floorTexture, feltMaps } from './textures';

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(46, 1, 0.05, 60);
  readonly machine: Cabinet;
  readonly neighbours: Cabinet[] = [];
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  /** where the camera leans toward (your claw's x) */
  focusX = 0;
  private focus = 0;
  private shake = 0;

  constructor(host: HTMLElement) {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    r.outputColorSpace = THREE.SRGBColorSpace;
    // neutral keeps the candy colours and neon saturated (ACES greys them and blows the tubes to white)
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(r.domElement);
    this.renderer = r;

    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(arcadeEnvironment(), 0.02).texture;
    this.scene.environmentIntensity = 0.6;
    this.scene.background = new THREE.Color(0x05070f);
    this.scene.fog = new THREE.Fog(0x05070f, 3, 9);

    this.scene.add(this.camera); // so things can ride in front of it (your prize)
    // a soft light from where you stand: faces in the pile (and your prize) aren't lit only from the roof
    const eye = new THREE.DirectionalLight(0xfff0f6, 0.3);
    eye.position.set(0.3, 0.4, 0);
    eye.target.position.set(0, 0, -1);
    this.camera.add(eye, eye.target);

    // --- the hall ---------------------------------------------------------------------
    const ft = floorTexture();
    ft.repeat.set(30, 30);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshPhysicalMaterial({ map: ft, roughness: 0.3, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.15 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const fm = feltMaps();
    fm.map.repeat.set(10, 2); fm.bump.repeat.set(10, 2);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 4), new THREE.MeshStandardMaterial({ color: 0x2a3556, roughness: 1, map: fm.map, bumpMap: fm.bump, bumpScale: 2 }));
    wall.position.set(0, 2, -1.1);
    this.scene.add(wall);
    this.scene.add(new THREE.HemisphereLight(0x9aa0d8, 0x2a1830, 0.26));
    const key = new THREE.DirectionalLight(0xe6ecff, 0.3);
    key.position.set(1.5, 4, 5);
    this.scene.add(key);

    // --- the machines ---------------------------------------------------------------------
    this.machine = new Cabinet(0xff6fb5, true, PAINTS[0]);
    this.scene.add(this.machine.group);
    for (const s of [-1, 1]) {
      const i = s < 0 ? 1 : 2;
      const c = new Cabinet(ACCENTS[i], false, PAINTS[i]);
      c.group.position.x = s * CAB_PITCH;
      this.scene.add(c.group);
      this.neighbours.push(c);
    }

    // the LED panel in the roof of your machine: straight down, soft shadows
    // (it sits just under the roof: the roof itself mustn't shade the box)
    const panel = new THREE.DirectionalLight(0xfff0f4, 1.9);
    panel.position.set(0, GLASS_TOP - 0.02, 0.02);
    panel.target.position.set(0, BED_Y, 0);
    panel.castShadow = true;
    const sc = panel.shadow.camera;
    sc.left = -HX - 0.05; sc.right = HX + 0.05; sc.top = HZ + 0.05; sc.bottom = -HZ - 0.05;
    sc.near = 0.005; sc.far = GLASS_TOP - BED_Y + 0.08;
    panel.shadow.mapSize.set(2048, 1024);
    // small offsets: a big normal bias lifts the shadow off where a plush touches the bed (a light halo, not a solid shadow)
    panel.shadow.radius = 2.5;
    panel.shadow.bias = -0.0002;
    panel.shadow.normalBias = 0.0022;
    this.scene.add(panel, panel.target);


    // MSAA on the composer's buffers (post-processing otherwise loses the canvas's antialiasing)
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 1.6);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    addEventListener('resize', () => this.resize());
    this.resize();
  }

  bump(a: number) { this.shake = Math.min(1, this.shake + a); }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.setSize(Math.floor(w / 2), Math.floor(h / 2));
    this.camera.aspect = w / h;
    // portrait phones: widen the view so the whole machine fits
    this.camera.fov = w / h < 1.3 ? 40 + (1.3 - w / h) * 30 : 40;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number, t: number) {
    Cabinet.time.value = t;
    this.focus += (this.focusX - this.focus) * Math.min(1, dt * 2.5);
    const c = this.camera;
    const s = this.shake;
    // a little toward your claw
    // stand back far enough to see the whole glass box (Workmates' modal is about 2:1); a
    // narrower window can't, so it stays closer and follows your claw sideways instead
    const tanV = Math.tan(THREE.MathUtils.degToRad(c.fov / 2)), tanH = tanV * c.aspect;
    const fitW = (CAB_W + 0.1) / 2 / tanH + HZ, fitH = (CAB_H - BED_Y + 0.2) / 2 / tanV + HZ;
    const dist = Math.min(Math.max(fitW, fitH), CAMERA.z + 0.3);
    const seen = (dist - HZ) * tanH * 2;            // how wide a strip we can see at the glass
    const follow = THREE.MathUtils.clamp((CAB_W + 0.1 - seen) / (HX * 2), 0, 1);
    const fx = this.focus * follow;
    c.position.set(
      fx + Math.sin(t * 61) * s * 0.006,
      CAMERA.y + Math.sin(t * 53) * s * 0.006,
      dist,
    );
    c.lookAt(fx, CAMERA.lookY, CAMERA.lookZ);
    this.shake *= Math.exp(-dt * 9);
    this.composer.render(dt);
  }
}

/**
 * What the shiny surfaces reflect: a dark arcade with a long overhead light
 * bar, two tall soft panels either side of you, and the cyan and pink neon
 * tubes. Plastic and chrome pick these up as crisp highlights.
 */
function arcadeEnvironment() {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x07060f);
  const room = new THREE.Mesh(new THREE.BoxGeometry(12, 6, 12), new THREE.MeshBasicMaterial({ color: 0x0d0b1c, side: THREE.BackSide }));
  room.position.y = 2;
  s.add(room);
  const panel = (w: number, h: number, c: number, k: number, x: number, y: number, z: number, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0);
    s.add(m);
  };
  panel(4, 0.5, 0xfff4ec, 6, 0, 4.5, 0.5, Math.PI / 2);           // overhead bar
  panel(1.2, 2.6, 0xffffff, 3.2, -2.6, 2.2, 3, 0, Math.PI / 4);    // softbox front-left
  panel(1.2, 2.6, 0xffffff, 2.4, 2.6, 2.2, 3, 0, -Math.PI / 4);    // softbox front-right
  panel(0.12, 3.5, 0x3ff5e0, 8, -4, 2, -1, 0, Math.PI / 2);        // cyan tube
  panel(0.12, 3.5, 0xff3fae, 12, 4, 2, -1, 0, -Math.PI / 2);       // pink tube (brighter: pink reads dimmer than cyan)
  panel(6, 0.3, 0xff9fd0, 1.2, 0, 0.4, -5);                        // far-off machine glow
  panel(12, 12, 0x1a1428, 1, 0, -0.9, 0, -Math.PI / 2);            // floor bounce
  return s;
}
