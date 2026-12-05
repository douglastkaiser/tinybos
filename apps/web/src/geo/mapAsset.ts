import { useEffect, useState } from 'react';
import { loadAirportMesh } from './previewData';
import type { AirportMesh } from './meshFormat';

type Asset = { phase: 'idle' | 'downloading' | 'decoding' } |
  { phase: 'ready'; mesh: AirportMesh } | { phase: 'failed'; reason: string };

function dispose(model: AirportMesh) {
  model.geometry.forEach(batch => batch.geometry.dispose());
  Object.values(model.lights).forEach(geometry => geometry.dispose());
}

export function useMapAsset(low: boolean, requested: boolean) {
  const [asset, setAsset] = useState<Asset>({ phase: 'idle' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!requested) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const deadline = setTimeout(() => controller.abort(new Error('Download timed out')), 30_000);
    let loaded: AirportMesh | undefined;
    let mounted = true;
    setAsset({ phase: 'downloading' });
    loadAirportMesh(low, signal, () => {
      clearTimeout(deadline);
      if (mounted) setAsset({ phase: 'decoding' });
    }).then(model => {
      if (!mounted) { dispose(model); return; }
      loaded = model;
      setAsset({ phase: 'ready', mesh: model });
    }).catch(error => {
      if (mounted) setAsset({ phase: 'failed', reason: error instanceof Error ? error.message : 'Mesh could not be loaded' });
    }).finally(() => clearTimeout(deadline));
    return () => {
      mounted = false;
      clearTimeout(deadline);
      controller.abort();
      if (loaded) dispose(loaded);
    };
  }, [low, requested, attempt]);
  function retry() {
    setAsset({ phase: 'downloading' });
    setAttempt(previous => previous + 1);
  }
  return { asset, retry };
}
