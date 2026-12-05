/** A single row per feed. Hourly buckets expire only when the whole bucket is outside 24 hours. */
export interface Cursor<T> {
  one(): T;
}
export interface FeedStorage {
  sql: { exec<T>(query: string, ...args: Array<string | number | null>): Cursor<T> };
  transactionSync<T>(callback: () => T): T;
  sync(): Promise<void>;
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
}

const HOUR_MS = 3_600_000;
type Bucket = [hour: number, count: number];
interface ReservationState { due: number; sequence: number; buckets: Bucket[] }

export class FeedLedger {
  constructor(private readonly storage: FeedStorage) {
    storage.sql.exec('CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL)');
    storage.sql.exec('INSERT OR IGNORE INTO ledger VALUES (1, ?)', JSON.stringify({ due: 0, sequence: 0, buckets: [] }));
  }

  read(): ReservationState {
    const { state } = this.storage.sql.exec<{ state: string }>('SELECT state FROM ledger WHERE id=1').one();
    const parsed = JSON.parse(state) as ReservationState;
    if (!Number.isSafeInteger(parsed.due) || parsed.due < 0 || !Number.isSafeInteger(parsed.sequence) || parsed.sequence < 0
      || !Array.isArray(parsed.buckets) || parsed.buckets.length > 25 || parsed.buckets.some(([hour, count], index) =>
        !Number.isSafeInteger(hour) || hour < 0 || !Number.isSafeInteger(count) || count < 1
        || (index > 0 && hour <= parsed.buckets[index - 1][0]))) throw new Error('Invalid feed ledger');
    return parsed;
  }

  private write(state: ReservationState) {
    this.storage.sql.exec('UPDATE ledger SET state=? WHERE id=1', JSON.stringify(state));
  }

  async reserve(now: number, interval: number, limit: number) {
    const reservation = this.storage.transactionSync(() => {
      const state = this.read();
      if (now < state.due) return { due: state.due, sequence: null };
      const hour = Math.floor(now / HOUR_MS);
      state.buckets = state.buckets.filter(([start]) => start + 25 > hour);
      if (state.buckets.reduce((total, [, count]) => total + count, 0) >= limit) {
        state.due = (state.buckets[0][0] + 25) * HOUR_MS;
        this.write(state);
        return { due: state.due, sequence: null };
      }
      const bucket = state.buckets.at(-1);
      if (bucket?.[0] === hour) bucket[1]++;
      else state.buckets.push([hour, 1]);
      state.due = now + interval;
      state.sequence++;
      this.write(state);
      return { due: state.due, sequence: state.sequence };
    });
    await this.storage.sync();
    return reservation;
  }

  async postpone(until: number) {
    this.storage.transactionSync(() => {
      const state = this.read();
      if (until > state.due) {
        state.due = until;
        this.write(state);
      }
    });
    await this.storage.sync();
  }
}

export async function wakeAt(storage: FeedStorage, at: number) {
  const pending = await storage.getAlarm();
  if (pending === null || pending > at) await storage.setAlarm(at);
}

/** Wrangler bindings are strings. Invalid configuration leaves its feed off. */
export function boundedInteger(value: string | undefined, min: number, max: number) {
  if (!value || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

export function approvalExpiry(reference: string | undefined, expires: string | undefined, now: number) {
  if (!reference?.trim() || !expires || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(expires)) return null;
  const until = Date.parse(expires);
  return until > now ? until : null;
}
