export function simulationTime(elapsed: number, reducedMotion: boolean) {
  return reducedMotion ? 21 : elapsed + 21;
}
