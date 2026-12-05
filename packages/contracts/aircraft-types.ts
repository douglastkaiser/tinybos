// Individual designators and their display names, grouped by the miniature they share.
export const aircraftTypes = {
  BCS1: ['Airbus', 'A220-100', 'a220'], BCS3: ['Airbus', 'A220-300', 'a220'],
  A318: ['Airbus', 'A318', 'a320'], A319: ['Airbus', 'A319', 'a320'], A320: ['Airbus', 'A320', 'a320'],
  A20N: ['Airbus', 'A320neo', 'a320'], A19N: ['Airbus', 'A319neo', 'a320'],
  A321: ['Airbus', 'A321', 'a321'], A21N: ['Airbus', 'A321neo', 'a321'],
  A332: ['Airbus', 'A330-200', 'a330'], A333: ['Airbus', 'A330-300', 'a330'],
  A338: ['Airbus', 'A330-800', 'a330'], A339: ['Airbus', 'A330-900', 'a330'],
  A359: ['Airbus', 'A350-900', 'a350'], A35K: ['Airbus', 'A350-1000', 'a350'],
  B733: ['Boeing', '737-300', 'b737'], B734: ['Boeing', '737-400', 'b737'], B735: ['Boeing', '737-500', 'b737'],
  B736: ['Boeing', '737-600', 'b737'], B737: ['Boeing', '737-700', 'b737'], B738: ['Boeing', '737-800', 'b737'],
  B739: ['Boeing', '737-900', 'b737'], B37M: ['Boeing', '737 MAX 7', 'b737'], B38M: ['Boeing', '737 MAX 8', 'b737'],
  B39M: ['Boeing', '737 MAX 9', 'b737'], B3XM: ['Boeing', '737 MAX 10', 'b737'],
  B752: ['Boeing', '757-200', 'b757'], B753: ['Boeing', '757-300', 'b757'],
  B762: ['Boeing', '767-200', 'b767'], B763: ['Boeing', '767-300', 'b767'], B764: ['Boeing', '767-400ER', 'b767'],
  B772: ['Boeing', '777-200', 'b777'], B773: ['Boeing', '777-300', 'b777'],
  B77L: ['Boeing', '777-200LR/777F', 'b777'], B77W: ['Boeing', '777-300ER', 'b777'],
  B788: ['Boeing', '787-8', 'b787'], B789: ['Boeing', '787-9', 'b787'], B78X: ['Boeing', '787-10', 'b787'],
  E135: ['Embraer', 'ERJ 135', 'erj'], E145: ['Embraer', 'ERJ 145', 'erj'],
  E170: ['Embraer', 'E170', 'ejet'], E75L: ['Embraer', 'E175', 'ejet'], E75S: ['Embraer', 'E175', 'ejet'],
  E190: ['Embraer', 'E190', 'ejet'], E195: ['Embraer', 'E195', 'ejet'],
  E290: ['Embraer', 'E190-E2', 'ejet'], E295: ['Embraer', 'E195-E2', 'ejet'],
  AT45: ['ATR', '42-500/600', 'atr'], AT76: ['ATR', '72-600', 'atr'], AT75: ['ATR', '72-500', 'atr'],
  DH8D: ['De Havilland Canada', 'Dash 8-400', 'dash'], DH8C: ['De Havilland Canada', 'Dash 8-300', 'dash'],
  C402: ['Cessna', '402', 'twin'], BE20: ['Beechcraft', 'King Air 200', 'twin'],
  C208: ['Cessna', '208 Caravan', 'caravan'], C172: ['Cessna', '172 Skyhawk', 'skyhawk'],
} as const;

export type AircraftFamily = (typeof aircraftTypes)[keyof typeof aircraftTypes][2];

export function aircraftType(code?: string) {
  return code && Object.hasOwn(aircraftTypes, code) ? aircraftTypes[code as keyof typeof aircraftTypes] : undefined;
}

export const demoTypeCodes = [
  'A21N', 'BCS3', 'B738', 'B789', 'E75L', 'B752', 'A359', 'A339',
  'A320', 'B763', 'B77W', 'E145', 'AT76', 'DH8D', 'C402', 'C208', 'C172',
] as const;
