/**
 * Menus and HUD: title (solo, create, join), the room lobby, the
 * live chips, timer and toasts during a game, the on-screen joystick and drop
 * button, and the results.
 */
import './ui.css';
import { PLAYER_COLOURS, TRIES } from '../game/consts';
import type { Game, Standing } from '../game/Game';
import { plushName, type PlushKind } from '../game/Plush';
import { fruitThumb } from './thumbs';
import type { World } from '../game/World';
import { online, seating } from '../net/Online';
import { setSfxOn, Sfx } from '../audio/Sfx';
import { Music } from '../audio/Music';

type Screen = 'title' | 'lobby' | 'results' | 'none';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

const css = (n: number) => '#' + n.toString(16).padStart(6, '0');

/** one won fruit, as a picture of its 3D model */
function fruit(parent: HTMLElement, k: PlushKind) {
  const f = el('div', 'cm-fruit', parent);
  f.title = plushName(k);
  const img = el('img', '', f) as HTMLImageElement;
  img.alt = plushName(k);
  img.draggable = false;
  img.src = fruitThumb(k);
  return f;
}

/** the Clawmates logo (public/logo.svg) if there is one, else the lettering */
function mark(parent: HTMLElement, small = false) {
  const box = el('div', 'cm-markbox' + (small ? ' sm' : ''), parent);
  const word = el('div', 'cm-mark' + (small ? ' sm' : ''), box);
  el('span', 'a', word, 'CLAW');
  el('span', 'b', word, 'MATES');
  const img = el('img', 'cm-logo' + (small ? ' sm' : ''), box) as HTMLImageElement;
  img.alt = 'Clawmates';
  img.draggable = false;
  img.style.display = 'none';
  img.onload = () => { img.style.display = ''; word.style.display = 'none'; };
  img.src = `${import.meta.env.BASE_URL}logo.svg`;
}

/**
 * An embedding app's ?group=<id> as a 4-letter room code: the same hash and
 * letters as the other Mates games, so a Workmates space maps to the same code.
 */
const GROUP_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function groupRoom(id: string | null): string | null {
  if (!id) return null;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < id.length; i++) {
    const ch = id.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  let hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += GROUP_LETTERS[hash % GROUP_LETTERS.length];
    hash = Math.floor(hash / GROUP_LETTERS.length);
  }
  return code;
}

export class UI {
  private root = document.getElementById('ui')!;
  private screens: Record<Exclude<Screen, 'none'>, HTMLDivElement>;
  private screen: Screen = 'title';
  private codeInput!: HTMLInputElement;
  private status!: HTMLDivElement;
  private titleBtns: HTMLElement[] = [];
  private linkBtn!: HTMLDivElement;
  private lobbyCode!: HTMLDivElement;
  private copyBtn!: HTMLDivElement;
  private slots!: HTMLDivElement;
  private lobbyNote!: HTMLDivElement;
  private startBtn!: HTMLDivElement;
  private resTitle!: HTMLDivElement;
  private resList!: HTMLDivElement;
  private resNote!: HTMLDivElement;
  private againBtn!: HTMLDivElement;
  private exitBtn!: HTMLDivElement;
  private hud!: HTMLDivElement;
  private chips!: HTMLDivElement;
  private timerEl!: HTMLDivElement;
  private toastEl!: HTMLDivElement;
  /** the big 3, 2, 1, GO! in the middle of the screen */
  private countEl!: HTMLDivElement;
  private countText!: HTMLDivElement;
  private lastCount = 0;
  private lastPhase = '';
  private tipEl!: HTMLDivElement;
  private chipKey = '';
  private standings: Standing[] = [];
  private linkRoom = '';
  private keys = new Set<string>();
  private stick = { x: 0, z: 0 };

  constructor(private game: Game, private world: World) {
    this.screens = { title: this.buildTitle(), lobby: this.buildLobby(), results: this.buildResults() };
    this.buildHud();
    this.buildControls();
    this.buildSoundToggles();
    online.onChange = () => this.syncOnline();
    online.onRound = (lineup) => {
      this.game.setupOnline(lineup, online.myId, online.isHost);
      online.roundLive = true;
      this.game.start();
      Music.start();
      this.show('none');
    };
    game.onEnd = (s) => {
      this.standings = s;
      online.roundLive = false;
      online.roundOver();
      this.fillResults();
      this.show('results');
    };
    game.onToast = (t, big) => this.toast(t, big);
    // your prize flies into your score chip; a chip glows as it takes a new point
    game.prizeTarget = (id) => {
      const c = this.chips.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { x: r.left + r.width * 0.75, y: r.top + r.height / 2 };
    };
    game.onScore = (id) => { this.glowId = id; };

    // a /clawmates/<room> link (404.html turns it into ?room=), or an embedding
    // app's ?group=<id> (how Workmates opens the arcade machine, one room per space)
    const params = new URLSearchParams(location.search);
    const q = params.get('room') || groupRoom(params.get('group'));
    if (q) {
      this.linkRoom = q;
      this.linkBtn.textContent = `Join room ${q.toUpperCase()}`;
      this.linkBtn.style.display = '';
      void online.enter(q, '');
    }
    this.show('title');
  }

  private show(s: Screen) {
    this.screen = s;
    for (const [k, e] of Object.entries(this.screens)) e.classList.toggle('on', k === s);
    this.hud.classList.toggle('on', s === 'none');
  }

  // ---------------------------------------------------------------- sound toggles

  private buildSoundToggles() {
    const read = (k: string) => { try { return localStorage.getItem(`clawmates-${k}`) !== 'off'; } catch { return true; } };
    const prefs = { music: read('music'), sfx: read('sfx') };
    const box = el('div', 'cm-sound', this.root);
    const ICONS = {
      music: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l11-2v12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.5" fill="currentColor"/><circle cx="17.5" cy="16" r="2.5" fill="currentColor"/><path class="off-slash" d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
      sfx: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path class="on-waves" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="off-slash" d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    };
    const LABELS = { music: 'Music', sfx: 'Sound effects' };
    const btns = {} as Record<'music' | 'sfx', HTMLButtonElement>;
    const apply = () => {
      Music.setMuted(!prefs.music);
      setSfxOn(prefs.sfx);
      for (const k of ['music', 'sfx'] as const) {
        const on = prefs[k];
        btns[k].setAttribute('aria-pressed', String(on));
        btns[k].classList.toggle('off', !on);
        btns[k].title = `${LABELS[k]} ${on ? 'on' : 'off'}`;
      }
    };
    for (const k of ['music', 'sfx'] as const) {
      const b = el('button', 'cm-sound-btn', box) as HTMLButtonElement;
      b.type = 'button';
      b.setAttribute('aria-label', LABELS[k]);
      b.innerHTML = ICONS[k];
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        prefs[k] = !prefs[k];
        try { localStorage.setItem(`clawmates-${k}`, prefs[k] ? 'on' : 'off'); } catch { /* private mode */ }
        apply();
        if (e.detail) b.blur();
      });
      btns[k] = b;
    }
    apply();
  }

  // ---------------------------------------------------------------- title

  private buildTitle() {
    const s = el('div', 'cm-screen', this.root);
    const p = el('div', 'cm-panel', s);
    mark(p);
    el('div', 'cm-tag', p, 'Test your skills on the claw machine. Solo or compete with up to 4 players.');
    this.linkBtn = el('div', 'cm-btn primary', p, 'Join room');
    this.linkBtn.style.display = 'none';
    this.linkBtn.onclick = () => void online.enter(this.linkRoom, '');
    const row = el('div', 'cm-row', p);
    const solo = el('div', 'cm-btn primary', row, 'Play solo');
    solo.onclick = () => {
      Sfx.ui();
      this.game.setupSolo();
      this.game.start();
      Music.start();
      this.show('none');
    };
    const create = el('div', 'cm-btn', row, 'Create room');
    create.onclick = () => void online.create('');
    const join = el('div', 'cm-join', p);
    this.codeInput = el('input', 'cm-input', join) as HTMLInputElement;
    this.codeInput.placeholder = 'CODE';
    this.codeInput.maxLength = 4;
    this.codeInput.addEventListener('input', () => { this.codeInput.value = this.codeInput.value.toUpperCase().replace(/[^A-Z]/g, ''); });
    const jb = el('div', 'cm-btn', join, 'Join room');
    jb.onclick = () => {
      if (this.codeInput.value.length !== 4) { this.codeInput.classList.add('bad'); setTimeout(() => this.codeInput.classList.remove('bad'), 400); return; }
      void online.join(this.codeInput.value, '');
    };
    this.status = el('div', 'cm-status', p);
    this.titleBtns = [solo, create, jb, this.linkBtn];
    return s;
  }

  // ---------------------------------------------------------------- lobby

  private buildLobby() {
    const s = el('div', 'cm-screen', this.root);
    const p = el('div', 'cm-panel', s);
    mark(p, true);
    const head = el('div', 'cm-head', p);
    el('span', 'lbl', head, 'Room code');
    this.lobbyCode = el('div', 'code', head, '----');
    this.copyBtn = el('div', 'cm-btn', head, 'Copy invite link');
    this.copyBtn.onclick = () => {
      void navigator.clipboard?.writeText(online.inviteUrl()).then(() => {
        this.copyBtn.textContent = 'Link copied';
        setTimeout(() => { this.copyBtn.textContent = 'Copy invite link'; }, 1600);
      });
    };
    this.slots = el('div', 'cm-slots', p);
    this.lobbyNote = el('div', 'cm-note', p);
    const row = el('div', 'cm-row', p);
    this.startBtn = el('div', 'cm-btn primary', row, 'Start game');
    this.startBtn.onclick = () => { Sfx.ui(); online.toggleReady(); };
    const leave = el('div', 'cm-btn', row, 'Leave room');
    leave.onclick = () => this.leaveRoom();
    return s;
  }

  private leaveRoom() {
    online.leave();
    this.game.stop();
    Music.stop();
    this.show('title');
  }

  private syncOnline() {
    this.status.textContent = online.error || online.status;
    this.status.classList.toggle('err', !!online.error);
    for (const b of this.titleBtns) b.classList.toggle('off', online.busy);
    const l = online.lobby;
    if (!l) {
      if (this.screen === 'lobby' || (this.screen !== 'title' && !this.game.solo)) {
        this.game.stop();
        Music.stop();
        this.show('title');
      }
      return;
    }
    if (this.screen === 'title') this.show('lobby');
    this.lobbyCode.textContent = l.roomCode;
    const [nr, na] = online.readyCount;
    this.startBtn.textContent = online.ready ? `Waiting ${nr}/${na}` : 'Start game';
    this.startBtn.classList.toggle('waiting', online.ready);
    const seats = seating(l.players);
    const watchers = l.players.filter((p) => !seats.includes(p));
    const need = Math.min(online.maxPlayers, na);
    this.lobbyNote.textContent = na === 1
      ? 'Share the code or link so up to 3 mates can grab a claw, or start now on your own.'
      : na <= online.maxPlayers
        ? `${na} players. It starts when everyone presses Start (${nr}/${na} ready).`
        : `${na} here. The first ${need} to press Start play, the rest watch (${Math.min(nr, need)}/${need} ready).`;
    if (l.phase === 'round' && !this.game.solo && this.screen !== 'none') this.lobbyNote.textContent = 'A round is under way. Press Start to play the next one.';
    this.slots.textContent = '';
    for (let i = 0; i < online.maxPlayers; i++) {
      const pl = seats[i];
      const slot = el('div', 'cm-slot' + (pl ? ' filled' : '') + (pl && pl.id === online.myId ? ' you' : ''), this.slots);
      slot.style.setProperty('--c', css(PLAYER_COLOURS[i]));
      const av = el('div', 'cm-av' + (pl ? '' : ' empty'), slot);
      if (pl) {
        av.textContent = pl.name[0];
        el('div', 'n', slot, pl.name);
        const tags = [pl.id === online.myId ? 'You' : '', pl.id === l.hostId ? 'Host' : '', pl.ready ? 'Ready' : ''].filter(Boolean).join(' · ');
        el('div', 't' + (pl.ready ? ' ready' : ''), slot, tags || ' ');
      } else {
        el('div', 'n', slot, 'Open');
        el('div', 't', slot, 'Claw free');
      }
    }
    if (watchers.length) el('div', 'cm-watchers', this.slots, `Watching: ${watchers.map((p) => p.name + (p.id === online.myId ? ' (you)' : '')).join(', ')}`);
    if (this.screen === 'results') this.fillResults();
  }

  // ---------------------------------------------------------------- results

  private buildResults() {
    const s = el('div', 'cm-screen', this.root);
    const p = el('div', 'cm-panel', s);
    this.resTitle = el('div', 'cm-title', p, 'Results');
    this.resList = el('div', 'cm-list', p);
    this.resNote = el('div', 'cm-note', p);
    const row = el('div', 'cm-row', p);
    this.againBtn = el('div', 'cm-btn primary', row, 'Play again');
    this.againBtn.onclick = () => {
      Sfx.ui();
      if (online.inRoom) { online.toggleReady(); return; }
      this.game.setupSolo();
      this.game.start();
      Music.start();
      this.show('none');
    };
    this.exitBtn = el('div', 'cm-btn', row, 'Home');
    this.exitBtn.onclick = () => {
      if (online.inRoom) { this.leaveRoom(); return; }
      this.game.stop();
      Music.stop();
      this.show('title');
    };
    return s;
  }

  private fillResults() {
    this.resList.textContent = '';
    const solo = this.game.solo;
    const me = this.standings.find((s) => s.me);
    if (solo) {
      const n = me?.prizes.length ?? 0;
      this.resTitle.textContent = n ? (n === 1 ? 'You got one!' : `You got ${n}!`) : 'So close!';
      if (n) {
        const shelf = el('div', 'cm-fruits', this.resList);
        for (const k of me!.prizes) { const f = fruit(shelf, k); el('small', '', f, plushName(k)); }
      }
      if (!n) el('div', 'cm-note', this.resList, 'Centre the claw right over a plush and drop. Its shadow shows where it will land.');
    } else {
      this.resTitle.textContent = this.standings[0]?.prizes.length ? `${this.standings[0].me ? 'You' : this.standings[0].name} won!` : 'Nobody got one!';
      this.standings.forEach((r, i) => {
        const row = el('div', 'cm-res' + (r.me ? ' me' : ''), this.resList);
        el('div', 'rk', row, String(i + 1));
        const av = el('div', 'cm-av', row, r.name[0]);
        av.style.setProperty('--c', css(r.colour));
        const n = el('div', 'n', row, r.name);
        if (r.me) el('small', '', n, 'YOU');
        // their fruit, lined up on the right next to the count
        const won = el('div', 'cm-fruits sm', row);
        for (const k of r.prizes) fruit(won, k);
        el('div', 's', row, String(r.prizes.length));
      });
    }
    const inRoom = online.inRoom;
    this.exitBtn.textContent = inRoom ? 'Leave room' : 'Home';
    if (inRoom) {
      const [nr, na] = online.readyCount;
      this.againBtn.textContent = online.ready ? `Waiting ${nr}/${na}` : 'Play again';
      this.againBtn.classList.toggle('waiting', online.ready);
      const need = Math.min(online.maxPlayers, na);
      this.resNote.textContent = na <= online.maxPlayers
        ? `${nr} of ${na} ready. The next game starts when everyone presses Play again.`
        : `${Math.min(nr, need)} of ${need} ready. The first ${need} to press Play again play next, the rest watch.`;
    } else {
      this.againBtn.textContent = 'Play again';
      this.againBtn.classList.remove('waiting');
      this.resNote.textContent = '';
    }
  }

  // ---------------------------------------------------------------- HUD

  private buildHud() {
    this.hud = el('div', 'cm-hud', this.root);
    this.chips = el('div', 'cm-board', this.hud);
    this.timerEl = el('div', 'cm-timer', this.hud);
    el('div', 'cm-watching', this.hud, 'Watching · you can play next round');
    this.toastEl = el('div', 'cm-toast', this.hud);
    this.countEl = el('div', 'cm-count', this.hud);
    this.countText = el('div', 'n', this.countEl);
    this.tipEl = el('div', 'cm-tip', this.hud, 'Move: arrows / WASD or the stick · Drop: Space or DROP');
    const quit = el('div', 'cm-btn cm-quit', this.hud, 'Quit');
    quit.onclick = () => {
      if (online.inRoom) { this.leaveRoom(); return; }
      this.game.stop();
      Music.stop();
      this.show('title');
    };
  }

  private popCount(text: string, go = false) {
    const c = this.countText;
    c.textContent = text;
    c.classList.toggle('go', go);
    c.classList.remove('show');
    void c.offsetWidth;
    c.classList.add('show');
  }

  toast(text: string, big = false) {
    const t = this.toastEl;
    t.textContent = text;
    t.classList.toggle('big', big);
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
  }

  // ---------------------------------------------------------------- controls

  /** keyboard, plus an on-screen joystick and DROP button (touch or mouse) */
  private buildControls() {
    const playing = () => this.screen === 'none';
    addEventListener('keydown', (e) => {
      if (!playing() || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); this.drop(); }
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    const pad = el('div', 'cm-stick', this.hud);
    const knob = el('div', 'knob', pad);
    let pid = -1;
    const move = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, R = r.width / 2;
      let dx = (e.clientX - cx) / R, dy = (e.clientY - cy) / R;
      const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; }
      this.stick.x = Math.abs(dx) < 0.15 ? 0 : dx;
      this.stick.z = Math.abs(dy) < 0.15 ? 0 : dy;
      knob.style.transform = `translate(${dx * R * 0.6}px, ${dy * R * 0.6}px)`;
    };
    pad.addEventListener('pointerdown', (e) => { pid = e.pointerId; pad.setPointerCapture(pid); move(e); });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === pid) move(e); });
    const end = (e: PointerEvent) => { if (e.pointerId !== pid) return; pid = -1; this.stick.x = this.stick.z = 0; knob.style.transform = ''; };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);

    const dropBtn = el('div', 'cm-drop', this.hud);
    el('span', 'cm-drop-cap', el('span', 'cm-drop-well', dropBtn), 'DROP');
    dropBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); this.drop(); });
  }

  private drop() {
    const me = this.game.me;
    if (!me || me.state !== 'aim' || this.game.phase !== 'play') return;
    this.game.localInput.drop = true;
    this.dropPending = true;
  }

  /** a guest's drop press, waiting to be sent to the host */
  dropPending = false;

  // ---------------------------------------------------------------- per frame

  update() {
    const g = this.game;
    // joystick: keys and the on-screen stick (screen up = into the machine)
    const k = this.keys;
    let x = this.stick.x, z = this.stick.z;
    if (k.has('ArrowLeft') || k.has('KeyA')) x -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) x += 1;
    if (k.has('ArrowUp') || k.has('KeyW')) z -= 1;
    if (k.has('ArrowDown') || k.has('KeyS')) z += 1;
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    const live = this.screen === 'none' && g.phase === 'play' && g.me?.state === 'aim';
    g.localInput.x = live ? x : 0;
    g.localInput.z = live ? z : 0;

    if (this.screen !== 'none') return;
    const me = g.me;
    // in the room but not in this round: watch (no controls)
    this.hud.classList.toggle('watch', !g.solo && !me);
    // the controls tip: through the countdown and the first 10 seconds, then it's gone (like Hoopmates)
    this.tipEl.classList.toggle('on', !!me && (g.phase === 'countdown' || (g.phase === 'play' && g.played < 10)));

    // the countdown: 3, 2, 1 big in the middle of the screen with a tick
    // each, then GO! (like Candymates)
    const n = g.phase === 'countdown' ? Math.max(1, Math.ceil(g.countdown)) : 0;
    if (n && n !== this.lastCount) { this.popCount(String(n)); Sfx.tick(); }
    if (this.lastPhase === 'countdown' && g.phase === 'play') this.popCount('GO!', true);
    this.countEl.classList.toggle('dim', g.phase === 'countdown');
    this.lastCount = n;
    this.lastPhase = g.phase;

    // the big timer: solo = this go's aim time and tries left; online = the race clock
    let timer = '';
    if (g.phase === 'play') {
      if (g.solo && me) timer = me.state === 'aim' ? `${Math.ceil(me.aim)}` : me.state === 'done' ? '' : '·';
      else if (!g.solo) timer = g.clock > 0 ? `${Math.ceil(g.clock)}` : '0';
    }
    if (this.timerEl.textContent !== timer) this.timerEl.textContent = timer;
    this.timerEl.classList.toggle('hot', g.phase === 'play' && ((g.solo && !!me && me.state === 'aim' && me.aim <= 5) || (!g.solo && g.clock <= 10)));

    // (your prizes still flying in aren't on your chip yet)
    const count = (p: (typeof g.players)[number]) => Math.max(0, p.prizes.length - (p.local ? g.inFlight : 0));
    const key = g.players.map((p) => `${p.id}:${count(p)}:${p.tries}:${p.state === 'done'}`).join('|') + g.solo;
    if (key !== this.chipKey) this.buildChips(key, count);
    if (this.glowId) {
      const c = this.chips.querySelector<HTMLElement>(`[data-id="${CSS.escape(this.glowId)}"]`);
      this.glowId = '';
      if (c) { c.classList.remove('glow'); void c.offsetWidth; c.classList.add('glow'); }
    }
  }

  /** a chip being lit up as it takes a point (set by the game, applied next frame) */
  private glowId = '';

  private buildChips(key: string, count: (p: Game['players'][number]) => number) {
    const g = this.game;
    this.chipKey = key;
    this.chips.textContent = '';
    for (const p of g.players) {
      const c = el('div', 'cm-chip' + (p.local ? ' me' : ''), this.chips);
      c.dataset.id = p.id;
      c.style.setProperty('--c', css(p.colour));
      el('span', 'sw', c);
      el('span', '', c, g.solo ? 'TRIES' : p.name);
      if (g.solo) {
        const t = el('span', 'tries', c);
        for (let i = 0; i < TRIES; i++) el('i', i < p.tries ? 'on' : '', t);
      }
      el('span', 's', c, String(count(p)));
    }
  }
}
