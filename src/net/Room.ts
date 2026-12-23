/**
 * Clawmates' online room. It runs in the HOST's browser; `Net.ts` does the
 * networking. Same shape as Hoopmates' GameRoom.
 *
 * One machine, one simulation: the host runs the physics for every claw, so
 * the room relays
 *   a guest's joystick (and drop button) -> the host,
 *   the host's snapshots, events and plush roster -> every guest,
 *   the host's 'go' (start a round, with the lineup) -> everyone.
 *
 * Phases: 'lobby' (gathering) and 'round'. Anyone can join at any time: four
 * play each round (the first four to press Start), everyone else watches.
 */

export const MAX_PLAYERS = 4;
/** people in a room at once, players and watchers */
export const MAX_PEOPLE = 16;
/** no I or O, so a code read aloud cannot be misheard */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  return code;
}

/** everyone gets a sweet name when they join (nobody types one); max 14 characters */
export const CLAW_NAMES = [
  'SPRINKLES', 'TOFFEE', 'PIXIE', 'MAPLE', 'JUNIPER', 'NOODLE', 'BISCUIT', 'PEACHES', 'GUMDROP', 'MOCHI',
  'SNICKERDOODLE', 'BUTTONS', 'PUDDING', 'CLOVER', 'POPCORN', 'SUNNY', 'TWINKLE', 'WAFFLES', 'CUPCAKE', 'PEBBLES',
];

/** `ready`: pressed Start (in the lobby) or Play again (on the results) */
export interface RoomPlayer { id: string; name: string; ready?: boolean }
export interface LobbyPayload {
  roomCode: string;
  hostId: string;
  phase: 'lobby' | 'round';
  players: RoomPlayer[];
  /** during a round: who's playing (a late arrival watches it) */
  lineup?: RoomPlayer[];
}
export type Msg = { type: string; [k: string]: unknown };

interface Hooks {
  broadcast(ev: string, data: unknown): void;
  send(id: string, ev: string, data: unknown): void;
}

export class GameRoom {
  readonly code: string;
  hostId = '';
  phase: 'lobby' | 'round' = 'lobby';
  private lineup: RoomPlayer[] = [];
  private players = new Map<string, RoomPlayer>();
  private order: string[] = [];
  private hooks: Hooks;

  constructor(code: string, hooks: Hooks) {
    this.code = code;
    this.hooks = hooks;
  }

  join(id: string, name: unknown): { ok: true; payload: LobbyPayload & { playerId: string } } | { ok: false; error: string } {
    if (this.players.has(id)) return { ok: false, error: 'Already in this room.' };
    if (this.players.size >= MAX_PEOPLE) return { ok: false, error: 'This room is full.' };
    const used = new Set([...this.players.values()].map((p) => p.name));
    const free = CLAW_NAMES.filter((x) => !used.has(x));
    // Any name asked for (your Workmates name, say), in the game's capitals —
    // with a number if someone here has it already. Else one from the list.
    const want = String(name ?? '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 14);
    let n = '';
    if (want) { n = want; for (let i = 2; used.has(n); i++) n = `${want.slice(0, 12)} ${i}`; }
    else n = free[Math.floor(Math.random() * free.length)];
    if (!n) { let i = 1; while (used.has(`PLAYER ${i}`)) i++; n = `PLAYER ${i}`; }
    this.players.set(id, { id, name: n, ready: false });
    this.order.push(id);
    if (!this.hostId) this.hostId = id;
    return { ok: true, payload: { playerId: id, ...this.lobbyPayload() } };
  }

  leave(id: string) {
    if (!this.players.delete(id)) return;
    this.order = this.order.filter((p) => p !== id);
    if (!this.players.size) return;
    this.hooks.send(this.hostId, 'left', { id });
    this.broadcastLobby();
  }

  /** Every message in or out of a round goes through here. */
  input(id: string, msg: Msg) {
    const me = this.players.get(id);
    if (!me || !msg || typeof msg !== 'object') return;
    const others = (fn: (pid: string) => void) => this.order.forEach((pid) => { if (pid !== id) fn(pid); });
    switch (msg.type) {
      case 'joy': // a guest's joystick and drop button: only the host needs it
        if (id !== this.hostId) this.hooks.send(this.hostId, 'joy', { from: id, x: Number(msg.x) || 0, z: Number(msg.z) || 0, drop: !!msg.drop });
        return;
      case 'snap':
      case 'ev':
      case 'roster':
        if (id !== this.hostId) return;
        others((pid) => this.hooks.send(pid, msg.type, msg));
        return;
      case 'ready':
        me.ready = !!msg.on;
        this.broadcastLobby();
        return;
      case 'go':
      case 'lobby':
        if (id !== this.hostId) return;
        this.phase = msg.type === 'go' ? 'round' : 'lobby';
        if (msg.type === 'go' && Array.isArray(msg.lineup)) {
          this.lineup = (msg.lineup as RoomPlayer[]).slice(0, MAX_PLAYERS).map((p) => ({ id: String(p.id), name: String(p.name) }));
        }
        this.players.forEach((p) => { p.ready = false; });
        others((pid) => this.hooks.send(pid, msg.type, msg));
        this.broadcastLobby();
        return;
    }
  }

  lobbyPayload(): LobbyPayload {
    return {
      roomCode: this.code,
      hostId: this.hostId,
      phase: this.phase,
      players: this.order.map((id) => ({ ...this.players.get(id)! })),
      ...(this.phase === 'round' ? { lineup: this.lineup } : {}),
    };
  }

  broadcastLobby() { this.hooks.broadcast('lobbyUpdate', this.lobbyPayload()); }
}
