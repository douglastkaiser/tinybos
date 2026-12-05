import type { AircraftIdentity } from '../../../../packages/contracts/aircraft';
import { aircraftType } from '../../../../packages/contracts/aircraft-types';

export interface AircraftEntry {
  id: string;
  callsign: string | null;
  identity?: AircraftIdentity;
}

export function aircraftName(typeCode?: string) {
  const type = aircraftType(typeCode);
  return type ? type[0] + ' ' + type[1] : undefined;
}

export function matchingAircraft(entries: readonly AircraftEntry[], search: string) {
  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const terms = search.trim().split(/\s+/).map(normalize).filter(Boolean);
  if (!terms.length) return entries;
  return entries.filter(({ id, callsign, identity }) => {
    const values = [callsign ?? id, identity?.typeCode, identity?.registration, identity?.operator,
      identity?.flightNumber, aircraftName(identity?.typeCode)].filter((value): value is string => Boolean(value)).map(normalize);
    return terms.every(term => values.some(value => value.includes(term)));
  });
}
