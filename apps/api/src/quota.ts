import { closeSync, lstatSync, openSync, unlinkSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

export const DAY_MS = 86_400_000;

export interface RequestQuota {
  /** Return the earliest next attempt, or null if this attempt has been durably charged. */
  reserve(now: number): number | null;
  defer(until: number): void;
}

export interface QuotaOptions {
  source: string;
  daily: number;
  intervalMs: number;
  window?: { id: string; endsAtMs: number; attempts: number };
}

export class QuotaLedgerLost extends Error {
  constructor() { super('Aircraft quota ledger is missing or was replaced'); }
}

export function initializeQuota(path: string) {
  // An explicit first-time operation. Never truncate or replace a prior ledger.
  closeSync(openSync(path, 'wx', 0o600));
  try {
    const db = new DatabaseSync(path);
    try {
      db.exec(`
        PRAGMA synchronous=FULL;
        BEGIN;
        CREATE TABLE aircraft_attempt (source TEXT NOT NULL, at INTEGER NOT NULL);
        CREATE INDEX aircraft_attempt_time ON aircraft_attempt (source, at);
        CREATE TABLE aircraft_pilot (id TEXT PRIMARY KEY, attempts INTEGER NOT NULL);
        CREATE TABLE aircraft_retry (source TEXT PRIMARY KEY, until INTEGER NOT NULL);
        COMMIT;
      `);
    } finally {
      db.close();
    }
  } catch (error) {
    unlinkSync(path);
    throw error;
  }
}

function ledgerStat(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) throw new QuotaLedgerLost();
  return stat;
}

export function persistentQuota(path: string, options: QuotaOptions) {
  const identity = ledgerStat(path);
  const url = pathToFileURL(path);
  url.searchParams.set('mode', 'rw');
  const db = new DatabaseSync(url);
  db.exec('PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL;');
  function checkLedger() {
    const stat = ledgerStat(path);
    if (stat.ino !== identity.ino || stat.dev !== identity.dev) throw new QuotaLedgerLost();
  }
  const deleteOld = db.prepare('DELETE FROM aircraft_attempt WHERE source = ? AND at <= ?');
  const windowStats = db.prepare('SELECT count(*) AS count, max(at) AS latest FROM aircraft_attempt WHERE source = ?');
  const cutoff = db.prepare('SELECT at FROM aircraft_attempt WHERE source = ? ORDER BY at DESC LIMIT 1 OFFSET ?');
  const charge = db.prepare('INSERT INTO aircraft_attempt VALUES (?, ?)');
  const getPilot = db.prepare('SELECT attempts FROM aircraft_pilot WHERE id = ?');
  const chargePilot = db.prepare('INSERT INTO aircraft_pilot VALUES (?, 1) ON CONFLICT(id) DO UPDATE SET attempts = attempts + 1');
  const getRetry = db.prepare('SELECT until FROM aircraft_retry WHERE source = ?');
  const setRetry = db.prepare('INSERT INTO aircraft_retry VALUES (?, ?) ON CONFLICT(source) DO UPDATE SET until = max(until, excluded.until)');
  const { source, daily, intervalMs, window } = options;

  return {
    reserve(now: number): number | null {
      checkLedger();
      db.exec('BEGIN IMMEDIATE');
      try {
        const until = Number(getRetry.get(source)?.until ?? 0);
        if (now < until) return until;
        if (window && (now >= window.endsAtMs || Number(getPilot.get(window.id)?.attempts ?? 0) >= window.attempts)) {
          return Infinity;
        }
        deleteOld.run(source, now - DAY_MS);
        const stats = windowStats.get(source)!;
        if (Number(stats.count) >= daily) return Number(cutoff.get(source, daily - 1)!.at) + DAY_MS;
        const earliest = stats.latest === null ? now : Number(stats.latest) + intervalMs;
        if (now < earliest) return earliest;
        charge.run(source, now);
        if (window) chargePilot.run(window.id);
        db.exec('COMMIT');
        return null;
      } finally {
        if (db.isTransaction) db.exec('ROLLBACK');
      }
    },
    defer(until: number) {
      checkLedger();
      setRetry.run(source, Math.min(until, Number.MAX_SAFE_INTEGER));
    },
    close() { db.close(); },
  };
}
