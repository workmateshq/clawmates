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
 * Phases: 'lobby' (gathering; mates can join) and 'round' (nobody new joins).
 */

export const MAX_PLAYERS = 4;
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
  private players = new Map<string, RoomPlayer>();
  private order: string[] = [];
  private hooks: Hooks;

  constructor(code: string, hooks: Hooks) {
    this.code = code;
    this.hooks = hooks;
  }

  join(id: string, name: unknown): { ok: true; payload: LobbyPayload & { playerId: string } } | { ok: false; error: string } {
    if (this.players.has(id)) return { ok: false, error: 'Already in this room.' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, error: 'This machine is full (four players).' };
    if (this.phase === 'round') return { ok: false, error: 'A round is under way on this machine. Try again when it ends.' };
    const used = new Set([...this.players.values()].map((p) => p.name));
    const free = CLAW_NAMES.filter((x) => !used.has(x));
    const want = String(name ?? '').trim().toUpperCase();
    let n = free.includes(want) ? want : free[Math.floor(Math.random() * free.length)];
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
    };
  }

  broadcastLobby() { this.hooks.broadcast('lobbyUpdate', this.lobbyPayload()); }
}
