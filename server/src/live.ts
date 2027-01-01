import type { ServerResponse } from 'node:http';
import { nextChange, viewOf, type Presence } from './battles.ts';
import type { Store } from './db/store.ts';
import { ApiError } from './errors.ts';

const MAX_CONNECTIONS = 10;
/** Keeps connections from being cut for being quiet, and notices the ones that are gone. */
const HEARTBEAT = 20_000;

interface Connection {
  player: string;
  response: ServerResponse;
}

interface Room {
  connections: Set<Connection>;
  /** Players who have pressed Ready. Only counts while they have the page open. */
  ready: Set<string>;
  timer?: NodeJS.Timeout;
}

const NOBODY: Presence = { here: new Set(), ready: new Set() };

/**
 * Tells browsers about changes as they happen. Only who is here is kept in memory: everything
 * else is in the database, so browsers can just connect again after a restart.
 */
export class Live {
  private readonly rooms = new Map<string, Room>();
  private readonly store: Store;
  private readonly clock: () => number;
  private readonly heartbeat: NodeJS.Timeout;
  private closed = false;

  constructor(store: Store, clock: () => number) {
    this.store = store;
    this.clock = clock;
    this.heartbeat = setInterval(() => {
      for (const { connections } of this.rooms.values()) {
        for (const { response } of connections) response.write(':\n\n');
      }
    }, HEARTBEAT).unref();
  }

  presence(battle: string): Presence {
    const room = this.rooms.get(battle);
    if (!room) return NOBODY;
    return { here: new Set([...room.connections].map(({ player }) => player)), ready: room.ready };
  }

  checkRoom(battle: string, player: string): void {
    const mine = [...(this.rooms.get(battle)?.connections ?? [])].filter((c) => c.player === player);
    if (mine.length >= MAX_CONNECTIONS) throw new ApiError(429, 'too-many-requests');
  }

  connect(battle: string, player: string, response: ServerResponse): void {
    if (this.closed) {
      response.end();
      return;
    }
    const room: Room = this.rooms.get(battle) ?? { connections: new Set(), ready: new Set() };
    this.rooms.set(battle, room);
    const connection = { player, response };
    room.connections.add(connection);
    response.on('close', () => {
      room.connections.delete(connection);
      if (room.connections.size === 0) {
        clearTimeout(room.timer);
        this.rooms.delete(battle);
        return;
      }
      if (!this.presence(battle).here.has(player)) room.ready.delete(player);
      this.changed(battle);
    });
    this.changed(battle);
  }

  /** Whether everybody is ready now. */
  setReady(battle: string, player: string, ready: boolean): boolean {
    const room = this.rooms.get(battle);
    if (!room || !this.presence(battle).here.has(player)) throw new ApiError(409, 'not-connected');
    if (ready) room.ready.add(player);
    else room.ready.delete(player);
    return room.ready.size === 2;
  }

  /** Sends everyone the battle as they may see it, and does so again when time changes it. */
  changed(id: string): void {
    const room = this.rooms.get(id);
    if (!room) return;
    clearTimeout(room.timer);
    const battle = this.store.battle(id);
    if (!battle) {
      for (const { response } of room.connections) response.end();
      return;
    }
    const now = this.clock();
    const presence = this.presence(id);
    for (const { player, response } of room.connections) {
      response.write(`data: ${JSON.stringify(viewOf(battle, player, now, presence))}\n\n`);
    }
    const next = nextChange(battle, now);
    if (next !== undefined) room.timer = setTimeout(() => this.changed(id), next - now + 5).unref();
  }

  /** Open connections would keep the server from stopping. Doesn't use the database after this. */
  close(): void {
    this.closed = true;
    clearInterval(this.heartbeat);
    for (const { connections, timer } of this.rooms.values()) {
      clearTimeout(timer);
      for (const { response } of connections) response.end();
    }
    this.rooms.clear();
  }
}
