/**
 * Clawmates online: rooms, the ready-up, and what a round sends. The host's
 * Game simulates the machine; guests send their joystick and draw the host's
 * snapshots.
 *
 * A room's slots are its lobby order: slot 0 is the first lane, and so on.
 */
import { Net, normaliseRoomName } from './Net';
import { MAX_PLAYERS, type LobbyPayload, type RoomPlayer } from './Room';

/** Your Workmates name, when Workmates opened the game (`?name=`), or ''. */
export function linkName(): string {
  try { return (new URLSearchParams(location.search).get('name') || '').replace(/\s+/g, ' ').trim().slice(0, 14); } catch { return ''; }
}

/** who gets a claw next round: whoever pressed Start first (in join order), then the rest; four at most */
export function seating(players: RoomPlayer[]) {
  return [...players.filter((p) => p.ready), ...players.filter((p) => !p.ready)].slice(0, MAX_PLAYERS);
}

class Online {
  private net = new Net();
  lobby: LobbyPayload | null = null;
  myId = '';
  busy = false;
  status = '';
  error = '';
  /** a link room (/clawmates/mate): re-entered if its host leaves */
  linkRoom = '';
  lineup: RoomPlayer[] = [];
  name = '';
  /** set by the game while a round (countdown included) is running */
  roundLive = false;

  onChange: () => void = () => {};
  onRound: (lineup: RoomPlayer[]) => void = () => {};
  /** host: a guest's joystick */
  onJoy: (from: string, x: number, z: number, drop: boolean) => void = () => {};
  /** host: a guest left mid-round */
  onLeft: (id: string) => void = () => {};
  /** guest: the host's machine state, events and plush roster */
  onSnap: (s: any) => void = () => {};
  onEv: (evs: any[]) => void = () => {};
  onRoster: (r: any) => void = () => {};
  /** host: someone arrived mid-round (they need the plush roster to watch) */
  onNewcomer: () => void = () => {};

  constructor() {
    this.net.on('status', (s: string) => { this.status = s; this.onChange(); });
    this.net.on('lobbyUpdate', (l: LobbyPayload) => {
      const before = this.lobby?.players.length ?? 0;
      this.lobby = l;
      if (this.isHost && this.roundLive && l.players.length > before) this.onNewcomer();
      this.onChange();
      this.maybeStart();
    });
    this.net.on('go', (m: { lineup: RoomPlayer[] }) => this.startRound(m.lineup));
    this.net.on('joy', (m: { from: string; x: number; z: number; drop: boolean }) => this.onJoy(m.from, m.x, m.z, m.drop));
    this.net.on('left', (m: { id: string }) => this.onLeft(m.id));
    this.net.on('snap', (m: any) => this.onSnap(m.s));
    this.net.on('ev', (m: any) => this.onEv(m.evs));
    this.net.on('roster', (m: any) => this.onRoster(m.r));
    this.net.on('disconnect', (why: string) => this.closed(why));
  }

  get inRoom() { return !!this.lobby; }
  get isHost() { return !!this.lobby && this.lobby.hostId === this.myId; }
  get maxPlayers() { return MAX_PLAYERS; }
  get me(): RoomPlayer | undefined { return this.lobby?.players.find((p) => p.id === this.myId); }
  get ready() { return !!this.me?.ready; }
  /** in the room but not in the round under way */
  get watching() { return this.roundLive && !this.lineup.some((p) => p.id === this.myId); }
  get readyCount(): [number, number] {
    const ps = this.lobby?.players ?? [];
    return [ps.filter((p) => p.ready).length, ps.length];
  }

  inviteUrl(): string {
    const code = this.lobby?.roomCode ?? '';
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    return `${base}${code.toLowerCase()}`;
  }

  private async run(p: Promise<any>) {
    this.busy = true; this.error = ''; this.onChange();
    const res = await p;
    this.busy = false;
    if (res.ok) {
      this.myId = res.playerId;
      this.lobby = { roomCode: res.roomCode, hostId: res.hostId, phase: res.phase, players: res.players, lineup: res.lineup };
      this.name = this.lobby.players.find((p) => p.id === this.myId)?.name ?? this.name;
      this.status = '';
    } else if (res.error !== 'Cancelled.') {
      this.error = res.error;
      this.status = '';
    }
    this.onChange();
    // arrived during a round: watch it
    if (res.ok && res.phase === 'round' && res.lineup?.length) this.startRound(res.lineup);
    return res.ok;
  }

  create(name: string) { this.linkRoom = ''; return this.run(this.net.create(name || linkName())); }
  join(code: string, name: string) { this.linkRoom = ''; return this.run(this.net.join(code.toUpperCase(), name || linkName())); }
  enter(room: string, name: string) {
    const r = normaliseRoomName(room);
    if (!r) { this.error = 'Room names are 2-16 letters, numbers or dashes.'; this.onChange(); return Promise.resolve(false); }
    this.linkRoom = r;
    return this.run(this.net.enter(r, name || linkName()));
  }

  leave() {
    this.linkRoom = '';
    this.net.leave();
    this.lobby = null;
    this.lineup = [];
    this.status = ''; this.error = '';
    this.onChange();
  }

  toggleReady() {
    if (!this.lobby) return;
    this.net.send({ type: 'ready', on: !this.ready });
  }

  /** host: start the round once everyone is in */
  private maybeStart() {
    const l = this.lobby;
    if (!l || !this.isHost || this.roundLive) return;
    // four ready (or everyone, when there are fewer): they play, the rest watch
    const ready = l.players.filter((p) => p.ready).length;
    if (ready && ready >= Math.min(MAX_PLAYERS, l.players.length)) {
      const lineup = seating(l.players).map((p) => ({ id: p.id, name: p.name }));
      this.net.send({ type: 'go', lineup });
      this.startRound(lineup);
    }
  }

  private startRound(lineup: RoomPlayer[]) {
    this.lineup = lineup;
    this.onRound(lineup);
  }

  /** host: the round is over, the room can take new players again */
  roundOver() { if (this.isHost) this.net.send({ type: 'lobby' }); }

  sendJoy(x: number, z: number, drop: boolean) { this.net.send({ type: 'joy', x, z, drop }); }
  sendSnap(s: unknown) { this.net.send({ type: 'snap', s }); }
  sendEv(evs: unknown[]) { this.net.send({ type: 'ev', evs }); }
  sendRoster(r: unknown) { this.net.send({ type: 'roster', r }); }

  private closed(why: string) {
    const link = this.linkRoom;
    const order = this.lobby?.players.map((p) => p.id) ?? [];
    const idx = Math.max(0, order.indexOf(this.myId));
    this.lobby = null;
    this.lineup = [];
    this.roundLive = false;
    if (link) {
      this.status = 'The host left. Reopening the room...';
      this.onChange();
      setTimeout(() => { if (!this.lobby) void this.enter(link, this.name || 'Player'); }, 300 + idx * 1500);
      return;
    }
    this.error = why;
    this.onChange();
  }
}

export const online = new Online();
