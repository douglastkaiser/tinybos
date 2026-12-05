import { useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { RendererError } from './lifecycle';

export type FrameStats = { fps: number | null; p95: number | null; renderMs: number;
  calls: number; triangles: number; geometries: number; textures: number; measuredAt: number };

export function RenderFrame({ limit, continuous, lost, stats, onPaint, onError }: {
  limit: boolean; continuous: boolean; lost: RefObject<boolean>; stats?: RefObject<FrameStats | null>;
  onPaint: () => void; onError: (error: unknown) => void;
}) {
  const nextFrame = useRef(0);
  const sample = useRef({ previous: 0, intervals: [] as number[] });
  const failed = useRef(false);
  useFrame(({ gl, scene, camera }) => {
    if (lost.current || failed.current) return;
    const now = performance.now();
    if (limit && continuous && now < nextFrame.current) return;
    nextFrame.current = now + 1000 / 30 - 2;

    try {
      gl.render(scene, camera);
    } catch (error) {
      if (gl.getContext().isContextLost()) return;
      failed.current = true;
      onError(error instanceof RendererError ? error : new RendererError('scene-error'));
      return;
    }
    if (gl.getContext().isContextLost()) return;

    const { triangles, calls } = gl.info.render;
    if (triangles) {
      const { dataset } = gl.domElement;
      const firstPaint = !dataset.rendered;
      if (firstPaint) {
        dataset.rendered = 'true';
        onPaint();
      }
      if (dataset.triangles !== String(triangles)) dataset.triangles = String(triangles);
      if (dataset.drawCalls !== String(calls)) dataset.drawCalls = String(calls);

      if (stats) {
        const elapsed = performance.now() - now;
        const { intervals, previous } = sample.current;
        if (firstPaint || !continuous || now - previous > 2500) intervals.length = 0;
        else intervals.push(now - previous);
        sample.current.previous = now;
        if (!stats.current || firstPaint || now - stats.current.measuredAt >= 1000 || !continuous) {
          const sorted = intervals.slice().sort((a, b) => a - b);
          stats.current = {
            fps: sorted.length ? 1000 * sorted.length / sorted.reduce((sum, value) => sum + value, 0) : null,
            p95: sorted[Math.ceil(sorted.length * .95) - 1] ?? null,
            renderMs: elapsed, calls, triangles, ...gl.info.memory, measuredAt: now,
          };
          intervals.length = 0;
        }
      }
    }
  }, 1);
  return null;
}
