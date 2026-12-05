import { useEffect, useState, type RefObject } from 'react';
import type { FrameStats } from '../render/RenderFrame';

export function Diagnostics({ rows, frames, active, continuous, visible }: {
  rows: Record<string, string>; frames: RefObject<FrameStats | null>;
  active: boolean; continuous: boolean; visible: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [frame, setFrame] = useState<FrameStats | null>(null);
  useEffect(() => {
    if (!active || !open || !visible) return;
    const update = () => setFrame(frames.current);
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [active, frames, open, visible]);
  const current = active ? frame : null;
  return <details className="diagnostics" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Diagnostics</summary>
    <dl>
      {Object.entries(rows).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
      <div><dt>Frame cadence</dt><dd>{!active ? '—' : !visible ? 'Paused in background' : !continuous ? 'On demand'
        : current?.fps == null ? 'Sampling' : `${current.fps.toFixed(1)} FPS · p95 ${current.p95?.toFixed(1)} ms`}</dd></div>
      <div><dt>Frame render (CPU)</dt><dd>{current ? current.renderMs.toFixed(1) + ' ms' : '—'}</dd></div>
      <div><dt>Draw calls / triangles</dt><dd>{current ? current.calls + ' / ' + current.triangles.toLocaleString() : '—'}</dd></div>
      <div><dt>GPU geometry / texture counts</dt><dd>{current ? current.geometries + ' / ' + current.textures : '—'}</dd></div>
    </dl>
  </details>;
}
