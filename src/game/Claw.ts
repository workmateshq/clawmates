/**
 * The claw: a trolley on the gantry, a cable, the claw head (hub) and three
 * prongs.
 *
 * - The trolley drives in x/z with real acceleration, like the two gear motors
 *   of a real machine.
 * - The head hangs on the cable as a damped pendulum, so it swings when the
 *   trolley starts and stops (more when it's carrying something). It's a
 *   kinematic body: it shoves plushies about, they don't shove it.
 * - The prongs are dynamic bodies on motorised hinges (revolute joints). The
 *   motor's torque limit is the claw strength, so whether a plush is held is
 *   decided by real contact and friction, not a dice roll: grab it centred and
 *   below its middle and it comes up; clip its side and it squirts out.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RAPIER, STEP } from './Physics';
import type { Physics } from './Physics';
import {
  BED_Y, CABLE_MIN, DROP_SPEED, G_CLAW, G_PLUSH, G_STATIC, GANTRY_Y, HUB_H, HUB_R, HZ, LIFT_SPEED,
  MOVE_ACCEL, MOVE_SPEED, PIVOT_R, PRONG_CLOSED, PRONG_LIMITS, PRONG_OPEN, groups, type Travel,
} from './consts';

/** the prong's shape, from its hinge: [out, down, radius] — a hooked finger with a rubber tip */
const CLAW_SCALE = 1.5;
const PRONG: [number, number, number][] = ([
  [0.004, -0.01, 0.0065], [0.011, -0.032, 0.0065], [0.017, -0.055, 0.007],
  [0.018, -0.078, 0.007], [0.011, -0.098, 0.0075], [0.0, -0.112, 0.0085], [-0.008, -0.117, 0.0085],
] as [number, number, number][]).map(([o, d, r]) => [o * CLAW_SCALE, d * CLAW_SCALE, r * CLAW_SCALE]);
/** lowest the hub goes: open prong tips just off the felt */
const HUB_LOWEST = BED_Y + 0.125 * CLAW_SCALE;
const CABLE_MAX = GANTRY_Y - HUB_LOWEST;
/** a short cable is stiff; swing comes from trolley acceleration */
const SWING_DAMP = 1.6;
const G = 9.81;

export interface ProngBody { body: RAPIER.RigidBody; joint: RAPIER.RevoluteImpulseJoint; colliders: RAPIER.Collider[]; mesh: THREE.Mesh }

export class Claw {
  readonly group = new THREE.Group();
  /** trolley position and velocity on the gantry */
  x: number;
  z: number;
  vx = 0;
  vz = 0;
  /** cable length, and how fast it's paying out (+) or winding in (-) */
  cable = CABLE_MIN;
  winch = 0;
  /** pendulum angles of the head (rad, x and z) and their rates */
  private sx = 0; private sz = 0; private wx = 0; private wz = 0;
  /** what drives the trolley: a joystick vector (-1..1), or a point to go to */
  drive = { x: 0, z: 0 };
  goal: { x: number; z: number } | null = null;
  /** the winch: 'stop', 'down' (until it hits something or the bottom) or 'up' */
  winchMode: 'stop' | 'down' | 'up' = 'stop';
  /** the head hit a plush on the way down */
  touched = false;

  readonly hub: RAPIER.RigidBody;
  readonly hubCollider: RAPIER.Collider;
  readonly prongs: ProngBody[] = [];
  private hubPos = new THREE.Vector3();
  private hubQuat = new THREE.Quaternion();
  private trolley: THREE.Group;
  private bridge: THREE.Mesh;
  private cableMesh: THREE.Mesh;
  private head = new THREE.Group();
  private shape: InstanceType<typeof RAPIER.Ball>;
  /** how much the trolley is carrying (makes the swing heavier) */
  load = 0;

  constructor(private ph: Physics, offset: THREE.Vector3, public travel: Travel, readonly home: { x: number; z: number }, readonly colour: number) {
    this.x = home.x;
    this.z = home.z;
    // light satin silver: mirror chrome only reflects the dark machine, a soft sheen catches the roof light
    const chrome = new THREE.MeshPhysicalMaterial({ color: 0xe4e8ef, emissive: 0x3a3e48, metalness: 0.55, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.08 });
    const dark = new THREE.MeshPhysicalMaterial({ color: 0x9095a2, emissive: 0x22242a, metalness: 0.4, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
    const pinkGlow = new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 2.4 });
    const rubber = new THREE.MeshPhysicalMaterial({ color: 0x1a1a20, roughness: 0.6, sheen: 0.3, sheenColor: new THREE.Color(0x555566) });
    this.group.position.copy(offset);

    // gantry bridge (spans z, rides along x) and the trolley on it
    this.bridge = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.022, HZ * 2 - 0.04, 2, 0.005), chrome);
    this.bridge.position.y = GANTRY_Y + 0.03;
    this.bridge.castShadow = true;
    this.group.add(this.bridge);
    this.trolley = new THREE.Group();
    const tb = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.045, 0.08, 3, 0.01), new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 }));
    tb.castShadow = true;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.05, 16), chrome);
    drum.rotation.z = Math.PI / 2; drum.position.y = -0.026;
    this.trolley.add(tb, drum);
    this.trolley.position.y = GANTRY_Y + 0.012;
    this.group.add(this.trolley);
    this.cableMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 1, 6), new THREE.MeshStandardMaterial({ color: 0xc8ccd6, metalness: 1, roughness: 0.3 }));
    this.cableMesh.castShadow = true;
    this.group.add(this.cableMesh);

    // the head: a light silver can with a glowing band; a faint self-glow keeps its sides from going dark (the roof light is straight down)
    const gunmetal = new THREE.MeshPhysicalMaterial({ color: 0xe2e5ec, emissive: 0x4a4e58, metalness: 0.4, roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.08 });
    const can = new THREE.Mesh(new THREE.CylinderGeometry(HUB_R, HUB_R * 0.92, HUB_H, 32), gunmetal);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(HUB_R * 1.01, HUB_R * 1.01, 0.008, 28), pinkGlow);
    band.position.y = -0.008;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(HUB_R * 0.55, HUB_R * 0.7, 0.02, 20), dark);
    cap.position.y = HUB_H / 2 + 0.01;
    const bot = new THREE.Mesh(new THREE.CylinderGeometry(HUB_R * 0.8, HUB_R * 0.5, 0.012, 20), dark);
    bot.position.y = -HUB_H / 2 - 0.004;
    for (const m of [can, cap, bot]) m.castShadow = true;
    this.head.add(can, band, cap, bot);
    this.group.add(this.head);

    // --- physics -----------------------------------------------------------------------
    const w = ph.world;
    const hp = this.hubWorld(new THREE.Vector3());
    this.hub = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(hp.x, hp.y, hp.z));
    this.hubCollider = w.createCollider(
      RAPIER.ColliderDesc.cylinder(HUB_H / 2, HUB_R).setFriction(0.5).setCollisionGroups(groups(G_CLAW, G_PLUSH)),
      this.hub,
    );
    this.shape = new RAPIER.Ball(HUB_R * 0.95);

    // prong mesh: a tube through the collider spheres, with a rubber tip
    const curve = new THREE.CatmullRomCurve3(PRONG.map(([o, d]) => new THREE.Vector3(o, d, 0)));
    const prongGeo = new THREE.TubeGeometry(curve, 32, 0.007 * CLAW_SCALE, 12, false);
    for (let i = 0; i < 3; i++) {
      const phi = (i / 3) * Math.PI * 2 + Math.PI / 2; // one prong faces the player
      const radial = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
      const tangent = new THREE.Vector3(-Math.sin(phi), 0, Math.cos(phi));
      const pivot = radial.clone().multiplyScalar(PIVOT_R).add(new THREE.Vector3(0, -HUB_H / 2, 0));
      const body = w.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(hp.x + pivot.x, hp.y + pivot.y, hp.z + pivot.z)
          .setAngularDamping(2)
          .setLinearDamping(0.5)
          .setCanSleep(false),
      );
      const colliders: RAPIER.Collider[] = [];
      PRONG.forEach(([o, d, r], k) => {
        const p = radial.clone().multiplyScalar(o).add(new THREE.Vector3(0, d, 0));
        colliders.push(w.createCollider(
          RAPIER.ColliderDesc.ball(r)
            .setTranslation(p.x, p.y, p.z)
            .setDensity(2600)
            // rubber tips grip; the chrome stem slides
            .setFriction(k >= PRONG.length - 3 ? 1.35 : 0.5)
            .setRestitution(0)
            .setCollisionGroups(groups(G_CLAW, G_PLUSH | G_STATIC)),
          body,
        ));
      });
      const joint = w.createImpulseJoint(
        RAPIER.JointData.revolute({ x: pivot.x, y: pivot.y, z: pivot.z }, { x: 0, y: 0, z: 0 }, { x: tangent.x, y: tangent.y, z: tangent.z }),
        this.hub, body, true,
      ) as RAPIER.RevoluteImpulseJoint;
      joint.setContactsEnabled(false);
      joint.setLimits(PRONG_LIMITS[0], PRONG_LIMITS[1]);
      joint.configureMotorModel(RAPIER.MotorModel.ForceBased);
      // visual: lives in the prong body's frame (same orientation as the hub at rest)
      const mesh = new THREE.Mesh(prongGeo, chrome);
      mesh.castShadow = true;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0085 * CLAW_SCALE, 16, 12), rubber);
      tip.position.set(-0.004 * CLAW_SCALE, -0.115 * CLAW_SCALE, 0);
      mesh.add(tip);
      const holder = new THREE.Group();
      holder.add(mesh);
      // orient the prong's profile along its radial direction
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), radial);
      this.group.add(holder);
      this.prongs.push({ body, joint, colliders, mesh: holder as unknown as THREE.Mesh });
    }
    this.setProngs(true, 0.25);
  }

  /** where the hub hangs right now, in the cabinet's (= world, minus offset) space */
  private hubWorld(out: THREE.Vector3) {
    const L = this.cable;
    out.set(
      this.group.position.x + this.x + Math.sin(this.sx) * L,
      GANTRY_Y - Math.cos(this.sx) * Math.cos(this.sz) * L,
      this.group.position.z + this.z + Math.sin(this.sz) * L,
    );
    return out;
  }

  /** open or close the prongs with at most `torque` N·m each */
  setProngs(open: boolean, torque: number) {
    for (const p of this.prongs) {
      p.joint.configureMotorPosition(open ? PRONG_OPEN : PRONG_CLOSED, 2.5, 0.06);
      p.joint.setMotorMaxForce(torque);
    }
  }

  setGrip(torque: number) { for (const p of this.prongs) p.joint.setMotorMaxForce(torque); }

  get atTop() { return this.cable <= CABLE_MIN + 1e-4; }
  get atBottom() { return this.cable >= CABLE_MAX - 1e-4; }
  get moving() { return Math.hypot(this.vx, this.vz) > 0.01; }

  /** one physics step, before the world steps */
  step(dt = STEP) {
    // --- trolley -----------------------------------------------------------------------
    let tx = this.drive.x * MOVE_SPEED, tz = this.drive.z * MOVE_SPEED;
    if (this.goal) {
      const dx = this.goal.x - this.x, dz = this.goal.z - this.z;
      const d = Math.hypot(dx, dz);
      // slow into the stop like a real machine's motor controller
      const sp = Math.min(MOVE_SPEED, Math.sqrt(2 * MOVE_ACCEL * 0.8 * d));
      tx = d > 1e-4 ? (dx / d) * sp : 0;
      tz = d > 1e-4 ? (dz / d) * sp : 0;
      if (d < 0.002) { this.x = this.goal.x; this.z = this.goal.z; tx = tz = 0; }
    }
    const ax = THREE.MathUtils.clamp(tx - this.vx, -MOVE_ACCEL * dt, MOVE_ACCEL * dt);
    const az = THREE.MathUtils.clamp(tz - this.vz, -MOVE_ACCEL * dt, MOVE_ACCEL * dt);
    this.vx += ax; this.vz += az;
    this.x += this.vx * dt; this.z += this.vz * dt;
    const T = this.travel;
    if (this.x < T.x0 || this.x > T.x1) { this.x = THREE.MathUtils.clamp(this.x, T.x0, T.x1); this.vx = 0; }
    if (this.z < T.z0 || this.z > T.z1) { this.z = THREE.MathUtils.clamp(this.z, T.z0, T.z1); this.vz = 0; }

    // --- winch ---------------------------------------------------------------------------
    this.touched = false;
    if (this.winchMode === 'down') {
      const p = this.hubWorld(new THREE.Vector3());
      const probe = { x: p.x, y: p.y - HUB_H / 2 - 0.006, z: p.z };
      let hit = false;
      this.ph.world.intersectionsWithShape(probe, { x: 0, y: 0, z: 0, w: 1 }, this.shape, () => { hit = true; return false; }, undefined, groups(G_CLAW, G_PLUSH));
      if (hit) { this.touched = true; this.winchMode = 'stop'; }
      else this.cable = Math.min(CABLE_MAX, this.cable + DROP_SPEED * dt);
      if (this.cable >= CABLE_MAX) this.winchMode = 'stop';
    } else if (this.winchMode === 'up') {
      this.cable = Math.max(CABLE_MIN, this.cable - LIFT_SPEED * dt);
      if (this.cable <= CABLE_MIN) this.winchMode = 'stop';
    }

    // --- pendulum: the head lags behind the trolley's acceleration ---------------------------
    const L = Math.max(0.04, this.cable);
    const heavy = 1 + this.load * 0.8;
    this.wx += (-(G / L) * Math.sin(this.sx) - (ax / dt) / L * Math.cos(this.sx) * 0.55 * heavy - this.wx * SWING_DAMP) * dt;
    this.wz += (-(G / L) * Math.sin(this.sz) - (az / dt) / L * Math.cos(this.sz) * 0.55 * heavy - this.wz * SWING_DAMP) * dt;
    this.sx += this.wx * dt; this.sz += this.wz * dt;
    this.sx = THREE.MathUtils.clamp(this.sx, -0.35, 0.35);
    this.sz = THREE.MathUtils.clamp(this.sz, -0.35, 0.35);

    const hp = this.hubWorld(this.hubPos);
    this.hub.setNextKinematicTranslation({ x: hp.x, y: hp.y, z: hp.z });
    // the head tilts with the cable
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.sz, 0, -this.sx));
    this.hubQuat.copy(tilt);
    this.hub.setNextKinematicRotation({ x: tilt.x, y: tilt.y, z: tilt.z, w: tilt.w });
  }

  /** move the meshes to where the bodies are */
  sync() {
    const o = this.group.position;
    this.bridge.position.x = this.x;
    this.trolley.position.set(this.x, GANTRY_Y + 0.012, this.z);
    const h = this.hub.translation();
    const top = new THREE.Vector3(this.x, GANTRY_Y - 0.02, this.z);
    const bot = new THREE.Vector3(h.x - o.x, h.y + HUB_H / 2 + 0.02, h.z - o.z);
    const mid = top.clone().add(bot).multiplyScalar(0.5);
    const len = top.distanceTo(bot);
    this.cableMesh.position.copy(mid);
    this.cableMesh.scale.set(1, Math.max(0.001, len), 1);
    this.cableMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bot).normalize());
    const r = this.hub.rotation();
    this.head.position.set(h.x - o.x, h.y, h.z - o.z);
    this.head.quaternion.set(r.x, r.y, r.z, r.w);
    for (const p of this.prongs) {
      const t = p.body.translation(), q = p.body.rotation();
      p.mesh.position.set(t.x - o.x, t.y, t.z - o.z);
      p.mesh.quaternion.set(q.x, q.y, q.z, q.w);
    }
  }

  /** is this collider one of the prongs? */
  isProng(handle: number) { return this.prongs.some((p) => p.colliders.some((c) => c.handle === handle)); }
}
