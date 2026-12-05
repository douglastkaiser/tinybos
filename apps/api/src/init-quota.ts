import { isAbsolute } from 'node:path';
import { initializeQuota } from './quota';

const path = process.env.AIRCRAFT_QUOTA_DB;
if (!path || !isAbsolute(path)) throw new Error('Set AIRCRAFT_QUOTA_DB to an absolute path on the quota volume');
initializeQuota(path);
console.log('Aircraft quota ledger initialized.');
