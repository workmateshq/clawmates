/**
 * Little pictures of the fruit you won, for the results: each one rendered
 * once from its real 3D model (front on, studio lit) into an image, and kept.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildPlush, type PlushKind } from '../game/Plush';

const SIZE = 128;
const cache = new Map<string, string>();
let stage: { r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera } | null = null;

function setup() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(SIZE, SIZE, false);
  r.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.7;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7ab8, 0.8));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(0.6, 1, 1.2);
  scene.add(key);
  const cam = new THREE.PerspectiveCamera(26, 1, 0.01, 10);
  return { r, scene, cam };
}

/** an image (data URL) of this fruit, face on */
export function fruitThumb(k: PlushKind): string {
  const id = k.species + '|' + k.pet;
  const hit = cache.get(id);
  if (hit) return hit;
  stage ??= setup();
  const { r, scene, cam } = stage;
  const { mesh } = buildPlush(k);
  mesh.rotation.y = -0.18;   // a slight three-quarter turn, so it reads as round
  scene.add(mesh);
  // frame it: centre the fruit and stand back far enough to fit its biggest side
  const box = new THREE.Box3().setFromObject(mesh);
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const fit = Math.max(s.x, s.y) * 0.56 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  cam.position.set(c.x, c.y + s.y * 0.04, c.z + fit + s.z / 2);
  cam.lookAt(c);
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  scene.remove(mesh);
  mesh.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
  cache.set(id, url);
  return url;
}
