import { demoTypeCodes } from '../../../packages/contracts/aircraft-types';
import { ProviderError } from './provider';

export const REPLAY_TRACKS = 120;

/** Original synthetic values in provider wire format, with a repeating 12-poll failure cycle. */
export function replayFrame(index: number, now: number, size = REPLAY_TRACKS) {
  const step = index % 12;
  if (step === 6) throw new ProviderError(4000);
  if (step === 7) return { now, ac: [] };
  if (step === 8) return { now, ac: [{ hex: 'invalid', lat: 999 }] };
  const ac = Array.from({ length: size }, (_, i) => {
    const airborne = i % 3 !== 0 || (i === 0 && step >= 5);
    const seen_pos = step === 9 ? 34 : step === 4 && i % 5 === 0 ? 14 : .4 + (i % 4) * .4;
    const offset = i === 1 && step >= 5 ? .025 : 0;
    return {
      hex: (0xf00000 + i).toString(16),
      flight: 'REPLAY' + String(i + 1).padStart(3, '0'),
      // Leave some records unidentified to exercise the neutral silhouette.
      ...(i % 19 === 18 ? {} : { t: demoTypeCodes[i % demoTypeCodes.length], r: 'SIM-' + (i + 1) }),
      lat: 42.332 + Math.floor(i / 12) * .006 + offset + index % 120 * .00006,
      lon: -71.062 + (i % 12) * .008 + (airborne ? index % 120 * .002 : index % 120 * .00035),
      alt_baro: airborne ? 450 + (i % 9) * 240 : 'ground',
      gs: airborne ? 116 : 20,
      track: i === 2 ? (step % 2 === 0 ? 358 : 2) : 88,
      seen_pos,
      type: 'adsb_icao',
    };
  }).filter((_, i) => (step !== 0 && index % 36 < 20) || i < size - 4);
  if (step === 3) ac.splice(2, 1);
  return { now, ac };
}
