import { bearerAccess } from './access';
import { ProviderError, normalizeAdsbLol } from '../../apps/api/src/provider';
import { replayFrame } from '../../apps/api/src/replay';
import { EXPIRE_MS, isSnapshot, type AircraftSnapshot } from '../../packages/contracts/aircraft';
import { approvalExpiry, boundedInteger, FeedLedger, wakeAt, type FeedStorage } from './ledger';

const POLL_MS = 5000;
const LEASE_MS = 15_000;
const MAX_FRAME_BYTES = 64 * 1024;
const FIXTURE_NAME = 'synthetic-boston';
const STREAM_PATH = '/fixture/aircraft';
const METRICS_PATH = '/fixture/metrics';
const noStore = { 'cache-control': 'no-store' };

interface FixtureSocket extends WebSocket {
  serializeAttachment(value: Subscription): void;
  deserializeAttachment(): Subscription;
}

declare const WebSocketPair: new () => { 0: FixtureSocket; 1: FixtureSocket };

interface State {
  storage: FeedStorage;
  acceptWebSocket(socket: FixtureSocket): void;
  getWebSockets(): FixtureSocket[];
}

interface Env {
  AIRCRAFT: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  AIRCRAFT_FIXTURE?: string;
  FIXTURE_APPROVAL_REF?: string;
  FIXTURE_APPROVAL_EXPIRES?: string;
  FIXTURE_TOKEN?: string;
  FIXTURE_ATTEMPTS_PER_DAY?: string;
  FIXTURE_MAX_VIEWERS?: string;
}

interface Subscription {
  expires: number;
  outstanding: number | null;
}

function policy(env: Env, now: number) {
  const expiry = approvalExpiry(env.FIXTURE_APPROVAL_REF, env.FIXTURE_APPROVAL_EXPIRES, now);
  const attempts = boundedInteger(env.FIXTURE_ATTEMPTS_PER_DAY, 1, 17_280);
  const viewers = boundedInteger(env.FIXTURE_MAX_VIEWERS, 1, 1000);
  return env.AIRCRAFT_FIXTURE === 'on' && expiry && attempts && viewers ? { expiry, attempts, viewers } : null;
}

function fresh(snapshot: AircraftSnapshot, now: number): AircraftSnapshot {
  if (snapshot.lastSuccessAtMs === null || now - snapshot.lastSuccessAtMs >= EXPIRE_MS) {
    return { ...snapshot, health: 'unavailable', tracks: [] };
  }
  return { ...snapshot, tracks: snapshot.tracks.filter(track => now - track.positionAtMs < EXPIRE_MS) };
}

/** Replay and restart behavior adapted from Work's AircraftObject in PR #10. */
export class AircraftFixture {
  private readonly ledger: FeedLedger;
  private snapshot: AircraftSnapshot;

  constructor(private readonly state: State, private readonly env: Env) {
    const { storage } = state;
    this.ledger = new FeedLedger(storage);
    const { sql } = storage;
    sql.exec('CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), body TEXT NOT NULL)');
    const empty: AircraftSnapshot = {
      v: 1, epoch: crypto.randomUUID(), sequence: 0, mode: 'fixture', health: 'unavailable',
      lastSuccessAtMs: null, lastValidPositionAtMs: null, tracks: [],
    };
    sql.exec('INSERT OR IGNORE INTO snapshot VALUES (1, ?)', JSON.stringify(empty));
    const { body } = sql.exec<{ body: string }>('SELECT body FROM snapshot WHERE id=1').one();
    const snapshot: unknown = JSON.parse(body);
    if (!isSnapshot(snapshot) || snapshot.mode !== 'fixture' || snapshot.tracks.some(track => track.method !== 'synthetic')) {
      throw new Error('Invalid fixture snapshot');
    }
    this.snapshot = snapshot;
  }

  private close(socket: FixtureSocket, code: number, reason: string) {
    try { socket.close(code, reason); } catch { /* The client may have disconnected. */ }
  }

  private send(socket: FixtureSocket, subscription: Subscription, frame: string) {
    try {
      socket.serializeAttachment({ ...subscription, outstanding: this.snapshot.sequence });
      socket.send(frame);
    } catch {
      this.close(socket, 1011, 'Delivery failed');
    }
  }

  async fetch(request: Request) {
    const now = Date.now();
    const settings = policy(this.env, now);
    if (!settings) return new Response(null, { status: 404, headers: noStore });
    const path = new URL(request.url).pathname;
    const sockets = this.state.getWebSockets().filter(socket => socket.readyState === 1);
    if (path === METRICS_PATH) {
      const ledger = this.ledger.read();
      return Response.json({ attempts: ledger.sequence, nextPoll: ledger.due, viewers: sockets.length,
        sequence: this.snapshot.sequence }, { headers: noStore });
    }
    if (path !== STREAM_PATH || request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 404, headers: noStore });
    }
    if (sockets.length >= settings.viewers) return new Response(null, { status: 503, headers: { ...noStore, 'retry-after': '15' } });
    const pair = new WebSocketPair();
    const socket = pair[1];
    this.state.acceptWebSocket(socket);
    this.send(socket, { expires: Math.min(now + LEASE_MS, settings.expiry), outstanding: null },
      JSON.stringify(fresh(this.snapshot, now)));
    try {
      await wakeAt(this.state.storage, Math.min(Math.max(now, this.ledger.read().due), now + LEASE_MS, settings.expiry));
    } catch {
      this.close(socket, 1011, 'Acquisition unavailable');
    }
    const init = { status: 101, webSocket: pair[0] };
    return new Response(null, init);
  }

  webSocketMessage(socket: FixtureSocket, message: string | ArrayBuffer) {
    const now = Date.now();
    const settings = policy(this.env, now);
    const subscription = socket.deserializeAttachment();
    if (!settings || !subscription || subscription.expires <= now) {
      this.close(socket, 1008, 'Subscription expired');
      return;
    }
    if (message === 'pause') {
      this.close(socket, 1000, 'Viewer paused');
      return;
    }
    if (subscription.outstanding === null || message !== 'ack:' + subscription.outstanding) {
      this.close(socket, 1008, 'Invalid acknowledgement');
      return;
    }
    const renewed = { expires: Math.min(now + LEASE_MS, settings.expiry), outstanding: null };
    if (subscription.outstanding < this.snapshot.sequence) {
      this.send(socket, renewed, JSON.stringify(fresh(this.snapshot, now)));
    } else {
      socket.serializeAttachment(renewed);
    }
  }

  webSocketClose(socket: FixtureSocket, code: number, reason: string) {
    if (socket.readyState === 3) return;
    if (code === 1005 || code === 1006 || code === 1015) return;
    this.close(socket, code, reason);
  }

  webSocketError(socket: FixtureSocket) {
    this.close(socket, 1011, 'Connection error');
  }

  async alarm() {
    const now = Date.now();
    const settings = policy(this.env, now);
    const sockets = this.state.getWebSockets();
    const active: Array<[FixtureSocket, Subscription]> = [];
    for (const socket of sockets) {
      if (socket.readyState !== 1) continue;
      const subscription = socket.deserializeAttachment();
      if (settings && subscription?.expires > now) active.push([socket, subscription]);
      else this.close(socket, 1008, 'Subscription expired');
    }
    if (!settings || !active.length) return;

    const reservation = await this.ledger.reserve(now, POLL_MS, settings.attempts);
    if (reservation.due >= now + LEASE_MS) {
      for (const [socket] of active) this.close(socket, 1013, 'Fixture budget exhausted');
      return;
    }
    await wakeAt(this.state.storage, Math.min(reservation.due, ...active.map(([, subscription]) => subscription.expires)));
    if (reservation.sequence === null || !policy(this.env, Date.now())) return;

    const snapshot = fresh(this.snapshot, now);
    snapshot.sequence = reservation.sequence;
    try {
      const { tracks } = normalizeAdsbLol(replayFrame(reservation.sequence - 1, now), now, true);
      const merged = new Map(snapshot.tracks.map(track => [track.id, track]));
      for (const track of tracks) {
        if (track.positionAtMs > (merged.get(track.id)?.positionAtMs ?? 0)) merged.set(track.id, track);
      }
      snapshot.tracks = [...merged.values()];
      snapshot.health = 'ready';
      snapshot.lastSuccessAtMs = now;
      if (tracks.length) snapshot.lastValidPositionAtMs = Math.max(...tracks.map(track => track.positionAtMs));
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      snapshot.health = snapshot.tracks.length ? 'delayed' : 'unavailable';
    }
    const payload = JSON.stringify(snapshot);
    if (new TextEncoder().encode(payload).byteLength > MAX_FRAME_BYTES) throw new Error('Fixture snapshot exceeds the configured frame bound');
    this.state.storage.sql.exec('UPDATE snapshot SET body=? WHERE id=1', payload);
    await this.state.storage.sync();
    this.snapshot = snapshot;
    if (!policy(this.env, Date.now())) return;
    for (const [socket] of active) {
      // An ACK can arrive during storage I/O. Read the current attachment before sending.
      const subscription = socket.deserializeAttachment();
      if (socket.readyState === 1 && subscription.outstanding === null && subscription.expires > Date.now()) {
        this.send(socket, subscription, payload);
      }
    }
  }
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.search || (url.pathname !== STREAM_PATH && url.pathname !== METRICS_PATH)
      || !policy(env, Date.now()) || !await bearerAccess(request, env.FIXTURE_TOKEN)) {
      return new Response(null, { status: 404, headers: noStore });
    }
    return env.AIRCRAFT.getByName(FIXTURE_NAME).fetch(request);
  },
};
