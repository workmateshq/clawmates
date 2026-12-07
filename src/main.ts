import { RAPIER } from './game/Physics';
import { World } from './game/World';
import { Game, type GameEvent } from './game/Game';
import { UI } from './ui/UI';
import { online } from './net/Online';
import { unlockAudio } from './audio/Sfx';
import { buildPlush, randomKind } from './game/Plush';

await RAPIER.init();

const world = new World(document.getElementById('app')!);
const game = new Game(world);
const ui = new UI(game, world);

// browsers only start audio after a gesture
const unlock = () => unlockAudio();
addEventListener('pointerdown', unlock);
addEventListener('keydown', unlock);

// --- online glue -----------------------------------------------------------------------------
// host: guests' joysticks in; snapshots, events and the plush roster out
online.onJoy = (from, x, z, drop) => game.setInput(from, x, z, drop);
online.onLeft = (id) => game.dropPlayer(id);
// (sent twice: the newcomer may still be setting up when the first one lands)
online.onNewcomer = () => { for (const ms of [400, 1500]) setTimeout(() => { if (game.sim && !game.solo && online.roundLive) online.sendRoster(game.roster()); }, ms); };
let evs: GameEvent[] = [];
game.onEvent = (ev) => { if (!game.solo && game.sim && online.inRoom) evs.push(ev); };
game.onRoster = (r) => { if (!game.solo && online.inRoom) online.sendRoster(r); };
// guest: draw the host's machine
online.onSnap = (s) => { if (!game.sim) game.applySnapshot(s); };
online.onEv = (list) => { if (!game.sim) for (const e of list) game.handle(e); };
online.onRoster = (r) => { if (!game.sim) game.applyRoster(r); };

let netT = 0;
function net(dt: number) {
  if (game.solo || !online.inRoom || game.phase === 'idle') return;
  if (game.sim && evs.length) { online.sendEv(evs); evs = []; }
  netT += dt;
  if (netT < 0.05) return;
  netT = 0;
  if (game.sim) online.sendSnap(game.snapshot());
  else {
    const me = game.me;
    if (!me) return;
    online.sendJoy(game.localInput.x, game.localInput.z, ui.dropPending);
    ui.dropPending = false;
  }
}

// --- loop --------------------------------------------------------------------------------------
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  ui.update();
  game.update(dt);
  net(dt);
  world.render(dt, now / 1000);
  requestAnimationFrame(frame);
  if (!booted) { booted = true; hideBoot(); }
}
/** the loading screen in index.html: gone once the first frame is drawn */
let booted = false;
function hideBoot() {
  const b = document.getElementById('boot');
  if (!b) return;
  b.classList.add('gone');
  setTimeout(() => b.remove(), 600);
}
addEventListener('resize', () => world.resize());
world.resize();
requestAnimationFrame(frame);

(window as any).__cm = { game, world, online, buildPlush, randomKind };
