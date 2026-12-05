import { ProviderError, normalizeAdsbLol } from '../../apps/api/src/provider';
import { replayFrame } from '../../apps/api/src/replay';
import { EXPIRE_MS, type AircraftSnapshot } from '../../packages/contracts/aircraft';

interface Cursor<T> { one(): T; readonly rowsWritten: number }
interface Storage {
  sql: { exec<T>(query: string, ...args: Array<string | number>): Cursor<T> };
  transactionSync<T>(callback: () => T): T;
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
}

interface Env {
  AIRCRAFT: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  ATTEMPT_LIMIT: string;
}

type Feed = {
  lease: number;
  next_poll: number;
  attempt: number;
  used: number;
  snapshot: string;
};

const POLL_MS = 5_000;
const LEASE_MS = 15_000;
const DAY_MS = 86_400_000;

export class AircraftObject {
  private readonly storage: Storage;
  private readonly limit: number;

  constructor(state: { storage: Storage }, env: Env) {
    this.storage = state.storage;
    this.limit = Number(env.ATTEMPT_LIMIT);
    if (!Number.isSafeInteger(this.limit) || this.limit < 1 || this.limit > 17_280) {
      throw new Error('Fixture attempt limit must be between 1 and 17280');
    }
    const { sql } = this.storage;
    sql.exec(`CREATE TABLE IF NOT EXISTS feed (
      id INTEGER PRIMARY KEY CHECK (id = 1), lease INTEGER NOT NULL,
      next_poll INTEGER NOT NULL, attempt INTEGER NOT NULL, used INTEGER NOT NULL, snapshot TEXT NOT NULL
    )`);
    sql.exec('CREATE TABLE IF NOT EXISTS attempts (at INTEGER PRIMARY KEY)');
    const empty: AircraftSnapshot = {
      v: 1, epoch: crypto.randomUUID(), sequence: 0, mode: 'fixture', health: 'unavailable',
      lastSuccessAtMs: null, lastValidPositionAtMs: null, tracks: [],
    };
    sql.exec('INSERT OR IGNORE INTO feed VALUES (1, 0, 0, 0, 0, ?)', JSON.stringify(empty));
  }

  private feed() {
    return this.storage.sql.exec<Feed>('SELECT lease, next_poll, attempt, used, snapshot FROM feed WHERE id=1').one();
  }

  private async wakeAt(at: number) {
    const alarm = await this.storage.getAlarm();
    if (alarm === null || alarm > at) await this.storage.setAlarm(at);
  }

  async fetch(request: Request) {
    const now = Date.now();
    const feed = this.feed();
    if (new URL(request.url).pathname === '/fixture/metrics') {
      return Response.json({ attempts: feed.attempt, leaseThrough: feed.lease, nextPoll: feed.next_poll });
    }
    // Coalesce renewals across all viewers. A visit cannot create its own poller.
    let lease = feed.lease;
    if (lease <= now + LEASE_MS - POLL_MS) {
      lease = now + LEASE_MS;
      this.storage.sql.exec('UPDATE feed SET lease=? WHERE id=1', lease);
    }
    const next = Math.max(now, feed.next_poll);
    if (next < lease) await this.wakeAt(next);
    const snapshot: AircraftSnapshot = JSON.parse(feed.snapshot);
    const fresh = snapshot.lastSuccessAtMs !== null && now - snapshot.lastSuccessAtMs < EXPIRE_MS;
    if (!fresh) {
      snapshot.health = 'unavailable';
      snapshot.tracks = [];
    } else {
      snapshot.tracks = snapshot.tracks.filter(track => now - track.positionAtMs < EXPIRE_MS);
    }
    const etag = `"${snapshot.epoch}-${snapshot.sequence}-${snapshot.health}-${snapshot.tracks.length}"`;
    const headers = { etag, 'cache-control': 'no-store' };
    return request.headers.get('if-none-match') === etag
      ? new Response(null, { status: 304, headers })
      : Response.json(snapshot, { headers });
  }

  async alarm() {
    const now = Date.now();
    const feed = this.feed();
    if (feed.lease <= now) return;
    if (feed.next_poll > now) {
      if (feed.next_poll < feed.lease) await this.wakeAt(feed.next_poll);
      return;
    }
    // Reserve and persist the next allowed instant before running the fixture.
    const reservation = this.storage.transactionSync(() => {
      const { sql } = this.storage;
      const used = feed.used - sql.exec('DELETE FROM attempts WHERE at <= ?', now - DAY_MS).rowsWritten;
      if (used >= this.limit) {
        const { at } = sql.exec<{ at: number }>('SELECT at FROM attempts ORDER BY at LIMIT 1').one();
        const next = at + DAY_MS;
        sql.exec('UPDATE feed SET next_poll=?, used=? WHERE id=1', next, used);
        return { next, allowed: false };
      }
      sql.exec('INSERT INTO attempts VALUES (?)', now);
      const next = now + POLL_MS;
      sql.exec('UPDATE feed SET next_poll=?, attempt=attempt+1, used=? WHERE id=1', next, used + 1);
      return { next, allowed: true };
    });
    if (reservation.next < feed.lease) await this.wakeAt(reservation.next);
    if (!reservation.allowed) return;

    const snapshot: AircraftSnapshot = JSON.parse(feed.snapshot);
    snapshot.sequence = feed.attempt + 1;
    snapshot.tracks = snapshot.tracks.filter(track => now - track.positionAtMs < EXPIRE_MS);
    try {
      const { tracks } = normalizeAdsbLol(replayFrame(feed.attempt, now), now, true);
      const merged = new Map(snapshot.tracks.map(track => [track.id, track]));
      for (const track of tracks) {
        if (track.positionAtMs > (merged.get(track.id)?.positionAtMs ?? 0)) merged.set(track.id, track);
      }
      snapshot.tracks = [...merged.values()];
      snapshot.health = 'ready';
      snapshot.lastSuccessAtMs = now;
      if (tracks.length) {
        snapshot.lastValidPositionAtMs = Math.max(...tracks.map(track => track.positionAtMs));
      }
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      // The synthetic fixture's 4 s retry advice is below our 5 s minimum.
      snapshot.health = snapshot.tracks.length ? 'delayed' : 'unavailable';
    }
    this.storage.sql.exec('UPDATE feed SET snapshot=? WHERE id=1', JSON.stringify(snapshot));
  }
}

export default {
  fetch(request: Request, env: Env) {
    const path = new URL(request.url).pathname;
    if (request.method !== 'GET' || (path !== '/fixture/state' && path !== '/fixture/metrics')) {
      return new Response(null, { status: 404 });
    }
    return env.AIRCRAFT.getByName('synthetic-boston').fetch(request);
  },
};
