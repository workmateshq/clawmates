/**
 * The game: the plushies, the claws, and each player's turn through the
 * machine's real cycle.
 *
 *   aim (move with the joystick, up to AIM_TIME s)
 *   -> drop (the winch pays out until the head touches something or bottoms out)
 *   -> grab (the solenoid closes the prongs at full GRIP)
 *   -> lift (winch in; at the top the claw drops to HOLD of its grip)
 *   -> carry (back over your chute; the head swings)
 *   -> release (prongs open) -> next try, TRIES in all.
 *
 * Solo: one claw with the run of the whole machine. Online: up to four players
 * at once, a lane and a claw each. The host (or a solo player) simulates; a
 * guest just shows the host's snapshots and sends its joystick.
 */
import * as THREE from 'three';
import { RAPIER, Physics, STEP } from './Physics';
import { Claw } from './Claw';
import { aPlushie, buildPlush, PlushView, randomKind, type PlushKind } from './Plush';
import type { World } from './World';
import {
  AIM_TIME, BED_Y, CAB_D, GLASS_TOP, GRIP, HOLD, HX, HZ, LANES, PLAYER_COLOURS, PLUSH_COUNT, ROUND_TIME, TRIES,
  G_CLAW, G_PLUSH, G_STATIC, chute, groups, home, laneTravel, laneX,
} from './consts';
import { Motor, Sfx, startHum } from '../audio/Sfx';

export type ClawState = 'wait' | 'aim' | 'drop' | 'grab' | 'lift' | 'carry' | 'release' | 'done';

export interface Player {
  id: string;
  name: string;
  lane: number;
  colour: number;
  /** played on this device (you), as opposed to a mate's screen */
  local: boolean;
  tries: number;
  prizes: PlushKind[];
  state: ClawState;
  /** seconds left to aim */
  aim: number;
  /** time in the current state */
  t: number;
  input: { x: number; z: number; drop: boolean };
}

export interface Standing { id: string; name: string; colour: number; prizes: PlushKind[]; me: boolean }

interface Plush { id: number; kind: PlushKind; body: RAPIER.RigidBody | null; view: PlushView; held: number; lastVy: number;
  /** seconds left passing through the claws (a plush left hanging on an open claw is let go) */
  free?: number; tp?: THREE.Vector3; tq?: THREE.Quaternion }

interface Pop { obj: THREE.Object3D; t: number; lane: number; from: THREE.Vector3; mine: boolean; owner: string; scored?: boolean }

/** game events the UI and the sound react to (and the host sends to guests) */
export type GameEvent =
  | { e: 'close' | 'open' | 'top' | 'limit'; lane: number }
  | { e: 'prize'; lane: number; kind: PlushKind; id: number }
  | { e: 'slip'; lane: number }
  | { e: 'thump'; v: number; x: number };

/** when your prize, bouncing in the middle of the screen, starts flying off to the HUD (s) */
const POP_LEAVE = 2.7;
/** and how long it takes to get there */
const POP_FLY = 0.55;

/** the claw you play solo */
const SOLO_LANE = 1;

/** the blob under each plush: a soft dark disc (instance colour = how dark) */
function makeContacts() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  // instance colour scales the alpha (via a tiny shader tweak): 1 = full blob, 0 = none
  const mat = new THREE.MeshBasicMaterial({ color: 0x0a0418, transparent: true, opacity: 0.55, depthWrite: false, alphaMap: tex });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\n  #ifdef USE_INSTANCING_COLOR\n  diffuseColor.a *= vColor.r;\n  diffuseColor.rgb = vec3(0.04, 0.016, 0.094);\n  #endif');
  };
  const max = 160;
  const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, max);
  m.setColorAt(0, new THREE.Color(1, 1, 1));
  m.frustumCulled = false;
  m.renderOrder = 1;
  m.count = 0;
  return m;
}

export class Game {
  readonly ph = new Physics();
  players: Player[] = [];
  claws: Claw[] = [];
  plushies = new Map<number, Plush>();
  private nextId = 1;
  private acc = 0;
  private events = new RAPIER.EventQueue(true);
  private colliderToPlush = new Map<number, Plush>();
  private pops: Pop[] = [];
  /** studio lights for your prize as it pops up in front of you (always there, so no
   *  shader recompiles; they only reach a few tens of cm, and fade in only for a prize) */
  private prizeLights: { l: THREE.PointLight; on: number }[] = [];
  private prizeGlow = 0;
  private motors: { gantry: Motor; winch: Motor }[] = [];
  /** 'idle' on the menus, 'countdown', 'play', 'over' */
  phase: 'idle' | 'countdown' | 'play' | 'over' = 'idle';
  countdown = 0;
  /** multiplayer: seconds left in the race */
  clock = ROUND_TIME;
  /** where a player's score chip is on screen (px), for your prize to fly into (set by the UI) */
  prizeTarget: (playerId: string) => { x: number; y: number } | null = () => null;
  /** a prize has reached its winner's score: the chip counts it and glows */
  onScore: (playerId: string) => void = () => {};
  /** your prizes still on their way to your chip (not counted on it yet) */
  inFlight = 0;
  /** seconds since GO! (the controls tip shows for the first few) */
  played = 0;
  private overT = 0;
  /** this device runs the physics (solo, or the online host) */
  sim = true;
  solo = true;
  myId = 'me';
  /** what the keyboard / touch controls say */
  readonly localInput = { x: 0, z: 0, drop: false };
  onEnd: (s: Standing[]) => void = () => {};
  onToast: (text: string, big?: boolean) => void = () => {};
  onEvent: (ev: GameEvent) => void = () => {};
  /** host: the plush roster changed (new ones dropped in) */
  onRoster: (r: Record<number, PlushKind>) => void = () => {};
  private thumpGate = 0;
  private lastTick = -1;
  /** neighbour cabinets' scenery plushies */
  private scenery: THREE.Object3D[] = [];

  /** soft contact shadows: a dark blob on the felt under each plush that's on (or near) it */
  private contacts: THREE.InstancedMesh;

  constructor(private world: World) {
    // a warm key light front and above (on its face), a soft pink fill from low left,
    // and a rim behind that picks out its outline: cute, and never in shadow
    for (const [color, on, x, y, z, reach] of [
      [0xfff3e6, 0.55, 0.14, 0.16, -0.42, 0.6],
      [0xffd2ea, 0.22, -0.2, -0.1, -0.5, 0.5],
      [0xd8f2ff, 0.4, 0.05, 0.22, -0.92, 0.4],
    ] as const) {
      const l = new THREE.PointLight(color, 0, reach, 2);
      l.position.set(x, y, z);
      this.world.camera.add(l);
      this.prizeLights.push({ l, on });
    }
    this.contacts = makeContacts();
    world.scene.add(this.contacts);
    this.ph.addBoxes(world.machine.boxes);
    this.fill(PLUSH_COUNT, true);
    this.settle(5);
    this.dressNeighbours();
  }

  // --- plushies ---------------------------------------------------------------------------

  private addPlush(kind: PlushKind, pos: THREE.Vector3, rot: THREE.Quaternion, id = this.nextId++) {
    const built = buildPlush(kind);
    const view = new PlushView(kind, built);
    this.world.scene.add(view.root);
    const body = this.ph.addPlush(built.colliders, pos, rot);
    const p: Plush = { id, kind, body, view, held: 0, lastVy: 0 };
    for (let i = 0; i < body.numColliders(); i++) this.colliderToPlush.set(body.collider(i).handle, p);
    this.plushies.set(id, p);
    this.nextId = Math.max(this.nextId, id + 1);
    view.update(pos, rot, 0);
    return p;
  }

  private removePlush(p: Plush) {
    if (p.body) {
      for (let i = 0; i < p.body.numColliders(); i++) this.colliderToPlush.delete(p.body.collider(i).handle);
      this.ph.remove(p.body);
      p.body = null;
    }
    this.world.scene.remove(p.view.root);
    this.plushies.delete(p.id);
  }

  /** is (x, z) over a chute (or too close to one to spawn there)? */
  private nearChute(x: number, z: number, pad = 0.04) {
    for (let i = 0; i < LANES; i++) {
      const c = chute(i);
      if (x > c.x0 - pad && x < c.x1 + pad && z > c.z0 - pad) return true;
    }
    return false;
  }

  /** top the machine up to `n` plushies, dropped in from above (or stacked in, at load) */
  private fill(n: number, stacked = false) {
    const need = n - this.plushies.size;
    for (let k = 0; k < need; k++) {
      let x = 0, z = 0;
      for (let tries = 0; tries < 30; tries++) {
        x = (Math.random() * 2 - 1) * (HX - 0.08);
        z = (Math.random() * 2 - 1) * (HZ - 0.08);
        if (!this.nearChute(x, z)) break;
      }
      const y = stacked ? BED_Y + 0.12 + Math.floor(k / 24) * 0.17 + Math.random() * 0.04 : GLASS_TOP - 0.25 - Math.random() * 0.2;
      const rot = new THREE.Quaternion().setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.8, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.8));
      // most face the front, like a machine someone has arranged
      if (stacked && Math.random() < 0.6) rot.setFromEuler(new THREE.Euler(-0.15, (Math.random() - 0.5) * 1.2, 0));
      this.addPlush(randomKind(), new THREE.Vector3(x, y, z), rot);
    }
  }

  /** run the physics on its own for `secs` (at load), then drop anything that fell down a chute */
  private settle(secs: number) {
    for (let i = 0; i < secs / STEP; i++) this.ph.world.step();
    for (const p of [...this.plushies.values()]) if (p.body && p.body.translation().y < BED_Y - 0.05) this.removePlush(p);
    this.syncPlush(0);
  }

  /** the machines either side get a settled-looking pile of their own (scenery, no physics) */
  private dressNeighbours() {
    const list = [...this.plushies.values()];
    for (const cab of this.world.neighbours) {
      for (const p of list) {
        if (Math.random() < 0.35 || !p.body) continue;
        const t = p.body.translation(), r = p.body.rotation();
        const built = buildPlush(randomKind());
        built.mesh.position.set(t.x + (Math.random() - 0.5) * 0.02, t.y, t.z);
        built.mesh.quaternion.set(r.x, r.y, r.z, r.w);
        built.mesh.traverse((o) => { o.castShadow = false; });
        cab.group.add(built.mesh);
        this.scenery.push(built.mesh);
      }
    }
  }

  // --- rounds ------------------------------------------------------------------------------

  private clearClaws() {
    for (const c of this.claws) {
      this.world.scene.remove(c.group);
      for (const p of c.prongs) this.ph.world.removeRigidBody(p.body);
      this.ph.world.removeRigidBody(c.hub);
    }
    this.claws = [];
    for (const m of this.motors) { m.gantry.stop(); m.winch.stop(); }
  }

  private makeClaws(n: number) {
    this.clearClaws();
    for (let i = 0; i < n; i++) {
      const c = new Claw(this.ph, new THREE.Vector3(0, 0, 0), laneTravel(i), home(i), PLAYER_COLOURS[i]);
      this.world.scene.add(c.group);
      this.claws.push(c);
      if (!this.motors[i]) this.motors[i] = { gantry: new Motor(118, 7.4, 1), winch: new Motor(84, 9.6, 1, true) };
    }
  }

  private newPlayer(id: string, name: string, lane: number, local: boolean): Player {
    return { id, name, lane, colour: PLAYER_COLOURS[lane], local, tries: TRIES, prizes: [], state: 'wait', aim: AIM_TIME, t: 0, input: { x: 0, z: 0, drop: false } };
  }

  /** on your own: the second claw from the left (like Hoopmates' middle hoop), the others parked */
  setupSolo() {
    this.solo = true;
    this.sim = true;
    this.myId = 'me';
    this.makeClaws(LANES);
    this.players = [this.newPlayer('me', 'YOU', SOLO_LANE, true)];
  }

  /** up to four players, a lane each, in lobby order; the host simulates */
  setupOnline(lineup: { id: string; name: string }[], myId: string, host: boolean) {
    this.solo = false;
    this.sim = host;
    this.myId = myId;
    this.makeClaws(LANES);
    // on your own in a room: the second claw from the left, like solo
    const lanes = lineup.length === 1 ? [SOLO_LANE] : [0, 1, 2, 3];
    this.players = lineup.slice(0, LANES).map((p, i) => this.newPlayer(p.id, p.name, lanes[i], p.id === myId));
  }

  get me() { return this.players.find((p) => p.id === this.myId) ?? null; }

  start() {
    startHum();
    if (this.sim) { this.fill(PLUSH_COUNT); this.onRoster(this.roster()); }
    this.phase = 'countdown';
    this.countdown = 3;
    this.played = 0;
    this.inFlight = 0;
    this.clock = ROUND_TIME;
    this.overT = 0;
    Sfx.coin();
    this.world.focusX = this.myClaw?.home.x ?? 0;
  }

  get myClaw() { const me = this.me; return me ? this.claws[me.lane] : null; }

  /** back to the menus */
  stop() {
    this.phase = 'idle';
    for (const m of this.motors) { m.gantry.stop(); m.winch.stop(); }
  }

  // --- the frame -------------------------------------------------------------------------------

  update(dt: number) {
    if (this.phase === 'play') this.played += dt;
    // your joystick drives your claw (the host gets guests' through setInput)
    const me = this.me;
    if (me) { me.input.x = this.localInput.x; me.input.z = this.localInput.z; if (this.localInput.drop) { me.input.drop = true; this.localInput.drop = false; } }

    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'play';
        this.clock = ROUND_TIME;
        for (const p of this.players) { p.state = 'aim'; p.aim = AIM_TIME; p.t = 0; }
        Sfx.go();   // (the UI shows GO! in the middle)
      }
    }

    if (this.sim && this.phase === 'play' && !this.solo) {
      const before = this.clock;
      this.clock = Math.max(0, this.clock - dt);
      if (before > 0 && this.clock === 0) this.onToast('TIME!', true);
    }

    if (this.sim) {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= STEP && steps < 6) {
        this.stepSim();
        this.acc -= STEP; steps++;
      }
      if (steps === 6) this.acc = 0;
    }

    else this.smoothGuest(dt);

    this.syncPlush(dt);
    this.updateContacts();
    for (const c of this.claws) c.sync();
    this.animateCabinet(dt);
    this.updateSound(dt);
    this.updatePops(dt);

    // your last seconds to aim
    if (me && this.phase === 'play' && (this.solo ? me.state === 'aim' : this.clock > 0)) {
      const s = Math.ceil(this.solo ? me.aim : this.clock);
      if (s <= 5 && s !== this.lastTick && s > 0) { this.lastTick = s; Sfx.tick(s === 1); }
    }
    if (this.myClaw) { this.world.focusX = this.myClaw.x; }

    if (this.phase === 'play' && this.sim && this.players.every((p) => p.state === 'done')) {
      this.overT += dt;
      if (this.overT > 1.8) this.finish();
    }
  }

  /** one fixed physics step: the claws' cycles, the world, then what happened */
  private stepSim() {
    if (this.phase === 'play') for (const p of this.players) this.stepPlayer(p, STEP);
    for (const c of this.claws) c.step(STEP);
    this.ph.world.step(this.events);

    // impacts: squash the plush, and a soft thump
    this.events.drainContactForceEvents((ev) => {
      const f = ev.totalForceMagnitude();
      for (const h of [ev.collider1(), ev.collider2()]) {
        const p = this.colliderToPlush.get(h);
        if (p) p.view.kick(Math.min(0.15, f / 120));
      }
      if (f > 3 && this.thumpGate <= 0) {
        const p = this.colliderToPlush.get(ev.collider1()) ?? this.colliderToPlush.get(ev.collider2());
        const x = p?.body?.translation().x ?? 0;
        this.emit({ e: 'thump', v: Math.min(1, f / 40), x });
        this.thumpGate = 0.08;
      }
    });
    this.thumpGate -= STEP;

    // who's being squeezed by which claw
    for (const p of this.plushies.values()) p.held = 0;
    this.claws.forEach((c, i) => {
      const counts = new Map<Plush, number>();
      for (const pr of c.prongs) {
        const seen = new Set<Plush>();
        for (const col of pr.colliders) {
          this.ph.world.contactPairsWith(col, (other) => {
            const p = this.colliderToPlush.get(other.handle);
            if (p && !seen.has(p)) { seen.add(p); counts.set(p, (counts.get(p) ?? 0) + 1); }
          });
        }
      }
      let load = 0;
      for (const [p, n] of counts) if (n >= 2) { p.held = Math.max(p.held, n); load++; }
      c.load = Math.min(1, load);
      // the claw is open over the chute but something is still hanging on it (wedged between the
      // prongs or snagged on one): let it slip through the claw so it drops, and counts
      const pl = this.players.find((q) => q.lane === i);
      if (pl?.state === 'release' && pl.t > 0.6) {
        this.ph.world.contactPairsWith(c.hubCollider, (other) => {
          const p = this.colliderToPlush.get(other.handle);
          if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
        });
        for (const p of counts.keys()) if (p.body && !p.free && p.body.translation().y > BED_Y + 0.15) this.letGo(p);
      }
    });
    for (const p of this.plushies.values()) {
      if (p.free && (p.free -= STEP) <= 0) { p.free = 0; this.setClawCollide(p, true); }
    }

    // prizes: anything that has dropped down a chute
    for (const p of [...this.plushies.values()]) {
      if (!p.body) continue;
      const t = p.body.translation();
      if (t.y > BED_Y - 0.12) continue;
      let lane = 0, best = Infinity;
      for (let i = 0; i < LANES; i++) { const d = Math.abs(t.x - laneX(i)); if (d < best) { best = d; lane = i; } }
      this.removePlush(p);
      // the restock settling in during the countdown doesn't count
      if (this.phase === 'play') this.awardPrize(lane, p.kind, p.id);
    }
  }

  private awardPrize(lane: number, kind: PlushKind, id: number) {
    // solo: every chute is yours; online: the chute's lane owner (an empty lane's prize goes to nobody)
    const owner = this.solo ? this.players[0] : this.players.find((p) => p.lane === lane);
    if (owner) owner.prizes.push(kind);
    this.emit({ e: 'prize', lane: owner ? (this.solo ? lane : owner.lane) : lane, kind, id });
  }

  private stepPlayer(p: Player, dt: number) {
    const c = this.claws[p.lane];
    if (!c) return;
    p.t += dt;
    const go = (s: ClawState) => { p.state = s; p.t = 0; };
    switch (p.state) {
      case 'aim': {
        if (!this.solo && this.clock <= 0) { c.drive.x = c.drive.z = 0; go('done'); break; }
        if (this.solo) p.aim -= dt;
        c.goal = null;
        c.drive.x = THREE.MathUtils.clamp(p.input.x, -1, 1);
        c.drive.z = THREE.MathUtils.clamp(p.input.z, -1, 1);
        if (p.input.drop || p.aim <= 0) {
          p.input.drop = false;
          c.drive.x = c.drive.z = 0;
          go('drop');
        }
        break;
      }
      case 'drop':
        // let the trolley coast to a stop, then pay out the cable
        c.drive.x = c.drive.z = 0;
        if (c.winchMode === 'stop' && !c.moving && p.t > 0.25 && c.atTop) c.winchMode = 'down';
        else if (c.winchMode === 'stop' && !c.atTop && p.t > 0.3) {
          go('grab');
          c.setProngs(false, GRIP);
          this.emit({ e: 'close', lane: p.lane });
        }
        break;
      case 'grab':
        if (p.t > 0.9) { c.winchMode = 'up'; go('lift'); }
        break;
      case 'lift':
        if (c.atTop && c.winchMode === 'stop') {
          // the real-machine trick: the claw weakens once it's up
          c.setGrip(GRIP * HOLD);
          this.emit({ e: 'top', lane: p.lane });
          c.goal = { ...c.home };
          go('carry');
        }
        break;
      case 'carry': {
        const there = Math.hypot(c.x - c.home.x, c.z - c.home.z) < 0.003 && !c.moving;
        if (there && p.t > 0.4) {
          c.setProngs(true, 0.25);
          this.emit({ e: 'open', lane: p.lane });
          go('release');
        }
        break;
      }
      case 'release':
        if (p.t > 1.4) {
          c.goal = null;
          p.input.drop = false;
          if (this.solo) {
            p.tries--;
            if (p.tries > 0) { go('aim'); p.aim = AIM_TIME; } else go('done');
          } else if (this.clock > 0) go('aim');
          else go('done');
        }
        break;
    }
  }

  private letGo(p: Plush) {
    p.free = 1.2;
    this.setClawCollide(p, false);
    p.body!.wakeUp();
  }

  private setClawCollide(p: Plush, on: boolean) {
    if (!p.body) return;
    const g = groups(G_PLUSH, G_STATIC | G_PLUSH | (on ? G_CLAW : 0));
    for (let k = 0; k < p.body.numColliders(); k++) p.body.collider(k).setCollisionGroups(g);
  }

  private finish() {
    this.phase = 'over';
    Sfx.end();
    const me = this.me;
    if (me) saveShelf(me.prizes);
    this.onEnd(this.standings());
  }

  standings(): Standing[] {
    return [...this.players]
      .sort((a, b) => b.prizes.length - a.prizes.length || a.lane - b.lane)
      .map((p) => ({ id: p.id, name: p.name, colour: p.colour, prizes: p.prizes, me: p.id === this.myId }));
  }

  // --- events, sound and the cabinet's moving bits ---------------------------------------------

  emit(ev: GameEvent) {
    this.handle(ev);
    this.onEvent(ev);
  }

  /** react to an event (here, or one the host sent) */
  handle(ev: GameEvent) {
    const mine = 'lane' in ev && this.me?.lane === ev.lane;
    const vol = mine || this.solo ? 1 : 0.45;
    const panOf = (lane: number) => (this.claws[lane]?.x ?? laneX(lane)) / HX * 0.8;
    switch (ev.e) {
      case 'close': Sfx.close(panOf(ev.lane), vol); break;
      case 'open': Sfx.open(panOf(ev.lane), vol); break;
      case 'top': Sfx.topStop(panOf(ev.lane), vol); break;
      case 'limit': Sfx.limit(panOf(ev.lane), vol); break;
      case 'thump': Sfx.thump(ev.v, ev.x / HX * 0.8); break;
      case 'slip': if (mine) Sfx.aww(); break;
      case 'prize': {
        const owner = this.solo ? this.players[0] : this.players.find((p) => p.lane === ev.lane);
        if (!this.sim && owner) owner.prizes.push(ev.kind);
        const yours = owner?.id === this.myId;
        // two of yours in one grab: the second waits its turn in the middle of the screen
        const wait = this.popPrize(ev.lane, ev.kind, yours, owner?.id ?? '');
        const announce = () => {
          if (yours) { Sfx.prize(panOf(ev.lane)); this.onToast(`You won ${aPlushie(ev.kind)}!`); this.world.bump(0.4); }
          else Sfx.prizeOther(panOf(ev.lane));   // what someone else won is theirs: no message, just their chip's glow
        };
        if (wait > 0) setTimeout(announce, wait * 1000); else announce();
        break;
      }
    }
  }

  /**
   * A prize: yours bounces up in the middle of your screen (held in front of
   * the camera), then flies into your score chip. Someone else's isn't shown.
   */
  private popPrize(lane: number, kind: PlushKind, mine: boolean, owner: string): number {
    // yours show one at a time: wait until the one before starts flying off to the HUD
    const prev = mine ? this.pops.filter((p) => p.mine).pop() : undefined;
    const wait = prev ? Math.max(0, POP_LEAVE - prev.t) : 0;
    // someone else's prize isn't shown (what they won is theirs): their door's flap still swings
    // and their chip glows, but there's no fruit
    const obj = new THREE.Group();
    const from = new THREE.Vector3(laneX(lane), 0.4, CAB_D / 2 - 0.04);
    if (mine) {
      const m = buildPlush(kind).mesh;
      m.traverse((o) => { o.receiveShadow = false; });   // (lit by its own lights, never in the pile's shadows)
      obj.add(m);
      obj.position.set(0, -0.02, -0.7);
      obj.scale.setScalar(0.001);
      this.world.camera.add(obj);
    }
    if (mine) this.inFlight++;
    this.pops.push({ obj, t: -wait, lane, from, mine, owner });
    return wait;
  }

  /** a player's score chip, as a point in front of the camera at the prize's depth */
  private chipInCamera(id: string) {
    const at = this.prizeTarget(id);
    if (!at) return { x: -0.34, y: 0.26 };
    const r = this.world.renderer.domElement.getBoundingClientRect(), cam = this.world.camera;
    const nx = ((at.x - r.left) / r.width) * 2 - 1, ny = 1 - ((at.y - r.top) / r.height) * 2;
    const h = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * 0.7;
    return { x: nx * h * cam.aspect, y: ny * h };
  }

  private updatePops(dt: number) {
    const showing = this.pops.some((p) => p.mine && p.t >= 0 && p.t < POP_LEAVE + POP_FLY * 0.6);
    this.prizeGlow += ((showing ? 1 : 0) - this.prizeGlow) * Math.min(1, dt * 8);
    for (const { l, on } of this.prizeLights) l.intensity = on * this.prizeGlow;
    for (const p of [...this.pops]) {
      p.t += dt;
      if (p.t < 0) continue;   // still waiting its turn (hidden)
      const flap = this.world.machine.flaps[p.lane];
      if (flap) flap.rotation.x = -Math.sin(Math.min(1, p.t / 0.9) * Math.PI) * 1.1;
      if (p.mine) {
        const t = p.t, o = p.obj;
        // pop in with an overshoot, three bounces that die away, a happy sway; then off to the HUD
        const pop = t < 0.45 ? 1 + Math.sin((t / 0.45) * Math.PI * 1.5) * Math.exp(-t * 4) * 0.25 - Math.pow(1 - t / 0.45, 3) : 1;
        const bt = Math.max(0, t - 0.3);
        const hop = Math.abs(Math.sin(bt * Math.PI * 2.2)) * 0.09 * Math.exp(-bt * 1.1);
        const ground = 1 - Math.min(1, hop / 0.02); // squash on each landing
        // then it flies into your score chip, shrinking as it goes
        const leave = THREE.MathUtils.smoothstep(t, POP_LEAVE, POP_LEAVE + POP_FLY);
        const to = this.chipInCamera(p.owner);
        o.position.set(THREE.MathUtils.lerp(0, to.x, leave), THREE.MathUtils.lerp(-0.07 + hop, to.y, leave) + Math.sin(leave * Math.PI) * 0.06, -0.7);
        const s = Math.max(0.001, pop * (1 - leave * 0.88));
        o.scale.set(s * (1 + ground * 0.04 * Math.exp(-bt)), s * (1 - ground * 0.05 * Math.exp(-bt)), s);
        o.rotation.set(0.15, Math.sin(t * 2.4) * 0.45, Math.sin(t * 3.1) * 0.08);
        if (t > POP_LEAVE + POP_FLY) {
          this.world.camera.remove(o); this.pops.splice(this.pops.indexOf(p), 1);
          this.inFlight = Math.max(0, this.inFlight - 1);
          this.onScore(p.owner);
        }
        continue;
      }
      if (!p.scored && p.t > 0.9) { p.scored = true; if (p.owner) this.onScore(p.owner); }   // someone else's: their chip glows as their flap swings
      if (p.t > 1.2) this.pops.splice(this.pops.indexOf(p), 1);   // (just their flap and their chip's glow)
    }
  }

  private animateCabinet(dt: number) {
    const cab = this.world.machine;
    this.claws.forEach((c, i) => {
      const js = cab.joysticks[i];
      if (js) {
        const k = Math.min(1, dt * 14);
        js.rotation.x += (c.drive.z * 0.35 - js.rotation.x) * k;
        js.rotation.z += (-c.drive.x * 0.35 - js.rotation.z) * k;
      }
      const p = this.players.find((pl) => pl.lane === i);
      const btn = cab.buttons[i];
      if (btn) btn.position.y += ((p && (p.state === 'drop' && p.t < 0.25) ? 0.032 : 0.04) - btn.position.y) * Math.min(1, dt * 20);
    });
  }

  private updateSound(dt: number) {
    this.claws.forEach((c, i) => {
      const m = this.motors[i];
      if (!m) return;
      const mine = this.solo || this.me?.lane === i;
      const vol = mine ? 1 : 0.45;
      const pan = c.x / HX * 0.8;
      const sp = Math.hypot(c.vx, c.vz) / 0.24;
      m.gantry.set(this.phase === 'idle' ? 0 : Math.min(1, sp) * vol, 0, pan, dt);
      const w = c.winchMode === 'down' ? 0.9 : c.winchMode === 'up' ? 0.75 : 0;
      m.winch.set(this.phase === 'idle' ? 0 : w * vol, c.winchMode === 'up' ? c.load : 0, pan, dt);
    });
  }

  /**
   * The roof light's shadows sit on a bed that's also lit by the room's fill
   * (which casts none), so on their own they read a little hollow. Ground
   * each plush with a soft blob right under it, fading out as it lifts off.
   */
  private updateContacts() {
    const m = this.contacts, M = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const pos = new THREE.Vector3(), sc = new THREE.Vector3();
    let n = 0;
    for (const p of this.plushies.values()) {
      if (n >= m.instanceMatrix.count) break;
      const t = p.view.root.position;
      const lift = t.y - BED_Y;                                      // a resting plush's centre is ~6 cm up
      const k = THREE.MathUtils.clamp(1 - (lift - 0.07) / 0.12, 0, 1);
      if (k <= 0.02) continue;
      // not over a chute's hole
      let overHole = false;
      for (let i = 0; i < LANES; i++) { const h = chute(i); if (t.x > h.x0 - 0.02 && t.x < h.x1 + 0.02 && t.z > h.z0 - 0.02) overHole = true; }
      if (overHole) continue;
      const d = 0.15 * (0.75 + 0.25 * k);
      M.compose(pos.set(t.x, BED_Y + 0.0015, t.z), q, sc.set(d, d, d));
      m.setMatrixAt(n, M);
      m.setColorAt(n, new THREE.Color().setScalar(k));
      n++;
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  private syncPlush(dt: number) {
    for (const p of this.plushies.values()) {
      if (!p.body) continue;
      const t = p.body.translation(), r = p.body.rotation();
      p.view.target = p.held >= 2 ? -0.04 : 0;
      p.view.update(t, r, dt);
    }
  }

  /** your claw's state, for the HUD */
  hud() {
    const me = this.me;
    return { me, phase: this.phase, countdown: this.countdown, players: this.players };
  }

  // --- online: the host's snapshots, and a guest showing them ------------------------------

  roster(): Record<number, PlushKind> {
    const r: Record<number, PlushKind> = {};
    for (const p of this.plushies.values()) r[p.id] = p.kind;
    return r;
  }

  private kinds = new Map<number, PlushKind>();
  applyRoster(r: Record<number, PlushKind>) {
    for (const [id, k] of Object.entries(r)) {
      this.kinds.set(Number(id), k);
      // a guest's own pile from load: swap any plush the host has as something else
      const p = this.plushies.get(Number(id));
      if (p && JSON.stringify(p.kind) !== JSON.stringify(k)) this.removePlush(p);
    }
  }

  /** the whole machine, compactly: phase, players, claws, plushies */
  snapshot() {
    const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
    const r3 = (v: number) => Math.round(v * 1e3) / 1e3;
    const pose = (b: RAPIER.RigidBody) => { const t = b.translation(), q = b.rotation(); return [r4(t.x), r4(t.y), r4(t.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)]; };
    return {
      ph: ['idle', 'countdown', 'play', 'over'].indexOf(this.phase),
      cd: r3(this.countdown),
      ck: r3(this.clock),
      P: this.players.map((p) => [STATES.indexOf(p.state), p.tries, r3(p.aim)]),
      C: this.claws.map((c) => [r4(c.x), r4(c.z), r3(c.vx), r3(c.vz), c.winchMode === 'down' ? 1 : c.winchMode === 'up' ? 2 : 0, r3(c.load), r3(c.drive.x), r3(c.drive.z),
        ...pose(c.hub), ...c.prongs.flatMap((pr) => pose(pr.body))]),
      L: [...this.plushies.values()].filter((p) => p.body).map((p) => [p.id, ...pose(p.body!), p.held]),
    };
  }

  /** a guest: take the host's snapshot */
  applySnapshot(s: any) {
    const was = this.phase;
    this.phase = (['idle', 'countdown', 'play', 'over'] as const)[s.ph] ?? 'idle';
    this.countdown = s.cd;
    if (s.ck != null) { if (this.clock > 0 && s.ck === 0) this.onToast('TIME!', true); this.clock = s.ck; }
    s.P.forEach((a: number[], i: number) => {
      const p = this.players[i];
      if (!p) return;
      p.state = STATES[a[0]] ?? 'wait'; p.tries = a[1]; p.aim = a[2];
    });
    s.C.forEach((a: number[], i: number) => {
      const c = this.claws[i];
      if (!c) return;
      c.vx = a[2]; c.vz = a[3];
      c.winchMode = a[4] === 1 ? 'down' : a[4] === 2 ? 'up' : 'stop';
      c.load = a[5]; c.drive.x = a[6]; c.drive.z = a[7];
      (c as any).target = a;
    });
    const seen = new Set<number>();
    for (const a of s.L as number[][]) {
      const id = a[0];
      seen.add(id);
      let p = this.plushies.get(id);
      const pos = new THREE.Vector3(a[1], a[2], a[3]);
      const q = new THREE.Quaternion(a[4], a[5], a[6], a[7]);
      if (!p) {
        const k = this.kinds.get(id);
        if (!k) continue;
        p = this.addPlush(k, pos, q, id);
      }
      p.tp = pos; p.tq = q; p.held = a[8];
    }
    for (const p of [...this.plushies.values()]) if (!seen.has(p.id)) this.removePlush(p);
    if (was !== 'over' && this.phase === 'over') this.finish();
  }

  /** a guest eases everything toward the latest snapshot, so 20 updates a second look smooth */
  private smoothGuest(dt: number) {
    const k = Math.min(1, dt * 16);
    const tmpQ = new THREE.Quaternion();
    for (const p of this.plushies.values()) {
      if (!p.body || !p.tp || !p.tq) continue;
      const t = p.body.translation(), r = p.body.rotation();
      const v = new THREE.Vector3(t.x, t.y, t.z).lerp(p.tp, k);
      tmpQ.set(r.x, r.y, r.z, r.w).slerp(p.tq, k);
      // a big jump (a respawn) snaps
      if (v.distanceTo(p.tp) > 0.2) v.copy(p.tp);
      const dy = v.y - t.y;
      if (p.lastVy - dy / Math.max(dt, 1e-3) > 1.2) p.view.kick(0.06);
      p.lastVy = dy / Math.max(dt, 1e-3);
      p.body.setTranslation(v, false);
      p.body.setRotation(tmpQ, false);
    }
    for (const c of this.claws) {
      const a = (c as any).target as number[] | undefined;
      if (!a) continue;
      c.x += (a[0] - c.x) * k; c.z += (a[1] - c.z) * k;
      const set = (b: RAPIER.RigidBody, o: number) => {
        const t = b.translation(), r = b.rotation();
        const v = new THREE.Vector3(t.x, t.y, t.z).lerp(new THREE.Vector3(a[o], a[o + 1], a[o + 2]), k);
        tmpQ.set(r.x, r.y, r.z, r.w).slerp(new THREE.Quaternion(a[o + 3], a[o + 4], a[o + 5], a[o + 6]), k);
        b.setTranslation(v, false); b.setRotation(tmpQ, false);
      };
      set(c.hub, 8);
      c.prongs.forEach((pr, i) => set(pr.body, 15 + i * 7));
    }
  }

  /** host: a guest's joystick */
  setInput(id: string, x: number, z: number, drop: boolean) {
    const p = this.players.find((pl) => pl.id === id);
    if (!p) return;
    p.input.x = x; p.input.z = z;
    if (drop) p.input.drop = true;
  }

  /** host: a guest left mid-round; their claw finishes up empty */
  dropPlayer(id: string) {
    const p = this.players.find((pl) => pl.id === id);
    if (p) { p.tries = 0; p.input.x = p.input.z = 0; if (p.state === 'aim' || p.state === 'wait') p.state = 'done'; }
  }
}

const STATES: ClawState[] = ['wait', 'aim', 'drop', 'grab', 'lift', 'carry', 'release', 'done'];

// --- your shelf: everything you've ever won, on this device ------------------------------------

const SHELF_KEY = 'clawmates-shelf';
export function loadShelf(): PlushKind[] {
  try { return JSON.parse(localStorage.getItem(SHELF_KEY) || '[]'); } catch { return []; }
}
function saveShelf(won: PlushKind[]) {
  if (!won.length) return;
  try { localStorage.setItem(SHELF_KEY, JSON.stringify([...loadShelf(), ...won].slice(-60))); } catch { /* private mode */ }
}
